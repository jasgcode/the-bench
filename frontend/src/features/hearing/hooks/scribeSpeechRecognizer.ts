import { apiClient } from '../../../api/client'
import type { BrowserSpeechRecognizer } from './useAzureSpeechRecognizer'

/**
 * Counsel's speech to text through ElevenLabs Scribe, the opt-in alternative
 * to Azure Speech. Same shape as `createBrowserSpeechRecognizer`, so the live
 * loop can hold either.
 *
 * The browser streams the microphone straight to ElevenLabs' realtime socket
 * with a single-use token from `/api/hearing/scribe-token`; the key stays on
 * the server. Audio goes up as 16-bit mono PCM in ~100 ms chunks, and
 * ElevenLabs decides where an utterance ends (voice activity detection).
 *
 * Protocol per ElevenLabs' realtime reference, read 2026-12-01:
 * https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime
 */

export const SCRIBE_SOCKET_URL = 'wss://api.elevenlabs.io/v1/speech-to-text/realtime'
/** PCM rates the socket accepts, most preferred first. */
export const SCRIBE_SAMPLE_RATES = [16000, 24000, 22050, 44100, 48000] as const
/** Realtime keyterm limits: 100 terms and 1000 characters in all. */
export const MAX_SCRIBE_KEYTERMS = 100
export const MAX_SCRIBE_KEYTERM_CHARS = 1000
/** Silence that ends an utterance. ElevenLabs accepts 0.192 to 3.0 seconds. */
export const SCRIBE_VAD_SILENCE_SECS = 1.0
/** Seconds of audio per chunk. ElevenLabs recommends 0.1 to 1. */
const CHUNK_SECONDS = 0.1
/** How long the first message may take after the socket is dialed. */
const START_TIMEOUT_MS = 10_000
/** How long stop() waits for the last words to come back. */
const FINAL_TRANSCRIPT_WAIT_MS = 2_000

interface ScribeRecognizerOptions {
  onRecognizing: (text: string) => void
  onRecognized: (text: string) => void
  onError: (message: string) => void
  phrases?: string[]
}

export type ScribeEvent =
  | { kind: 'started' }
  | { kind: 'partial'; text: string }
  | { kind: 'committed'; text: string }
  | { kind: 'error'; type: string }
  | { kind: 'other' }

/**
 * The terms to bias recognition toward, within ElevenLabs' realtime limits.
 * Order is kept (counsel's own terms come first in the phrase list), so the
 * terms that are cut are the least important.
 */
export function clipKeyterms(phrases: readonly string[]): string[] {
  const kept: string[] = []
  const seen = new Set<string>()
  let total = 0
  for (const raw of phrases) {
    const term = raw.replace(/\s+/g, ' ').trim()
    const key = term.toLowerCase()
    if (!term || seen.has(key)) continue
    if (total + term.length > MAX_SCRIBE_KEYTERM_CHARS) continue
    seen.add(key)
    kept.push(term)
    total += term.length
    if (kept.length >= MAX_SCRIBE_KEYTERMS) break
  }
  return kept
}

export function scribeSocketUrl(input: {
  token: string
  modelId: string
  sampleRate: number
  keyterms: readonly string[]
}): string {
  const params = new URLSearchParams({
    model_id: input.modelId,
    token: input.token,
    audio_format: `pcm_${input.sampleRate}`,
    language_code: 'en',
    commit_strategy: 'vad',
    vad_silence_threshold_secs: String(SCRIBE_VAD_SILENCE_SECS),
  })
  // Repeated, one per term, as ElevenLabs' keyterm example shows.
  for (const term of input.keyterms) params.append('keyterms', term)
  return `${SCRIBE_SOCKET_URL}?${params.toString()}`
}

/** Float samples in [-1, 1] as little-endian 16-bit PCM, base64-encoded. */
export function pcm16Base64(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 2)
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0))
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true)
  }
  let binary = ''
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step))
  }
  return btoa(binary)
}

const ERROR_TYPES = new Set([
  'error',
  'auth_error',
  'quota_exceeded',
  'commit_throttled',
  'unaccepted_terms',
  'rate_limited',
  'queue_overflow',
  'resource_exhausted',
  'session_time_limit_exceeded',
  'input_error',
  'invalid_request',
  'chunk_size_exceeded',
  'insufficient_audio_activity',
  'transcriber_error',
])

export function readScribeMessage(raw: unknown): ScribeEvent {
  if (typeof raw !== 'string') return { kind: 'other' }
  let message: unknown
  try {
    message = JSON.parse(raw)
  } catch {
    return { kind: 'other' }
  }
  if (!message || typeof message !== 'object') return { kind: 'other' }
  const record = message as Record<string, unknown>
  const type = typeof record.message_type === 'string' ? record.message_type : ''
  const text = typeof record.text === 'string' ? record.text : ''
  if (type === 'session_started') return { kind: 'started' }
  if (type === 'partial_transcript') return { kind: 'partial', text }
  // With timestamps on, the same words arrive under the longer name instead.
  if (type === 'committed_transcript' || type === 'committed_transcript_with_timestamps') {
    return { kind: 'committed', text }
  }
  if (ERROR_TYPES.has(type)) return { kind: 'error', type }
  return { kind: 'other' }
}

/** What counsel is told. The provider's own error text is not shown. */
export function describeScribeError(type: string): string {
  switch (type) {
    case 'auth_error':
      return 'ElevenLabs refused the transcription sign-in.'
    case 'quota_exceeded':
    case 'rate_limited':
    case 'resource_exhausted':
    case 'queue_overflow':
      return 'ElevenLabs transcription is over its limit right now.'
    case 'session_time_limit_exceeded':
      return 'The ElevenLabs transcription session reached its time limit.'
    default:
      return 'ElevenLabs transcription stopped unexpectedly.'
  }
}

// Posts each render quantum of the first input channel to the main thread.
const CAPTURE_WORKLET = `
class ScribeCapture extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0]
    if (channel && channel.length) this.port.postMessage(channel.slice(0))
    return true
  }
}
registerProcessor('scribe-capture', ScribeCapture)
`

function openAudioContext(): AudioContext {
  try {
    const context = new AudioContext({ sampleRate: 16000 })
    if (context.sampleRate === 16000) return context
    void context.close()
  } catch {
    // Some browsers refuse a chosen rate; take the device's own below.
  }
  const context = new AudioContext()
  if (!(SCRIBE_SAMPLE_RATES as readonly number[]).includes(context.sampleRate)) {
    void context.close()
    throw new Error(
      `This microphone runs at ${context.sampleRate} Hz, which ElevenLabs does not take`,
    )
  }
  return context
}

async function fetchScribeToken(): Promise<{ token: string; modelId: string }> {
  const { data, error } = await apiClient.GET('/api/hearing/scribe-token')
  if (error || !data) throw new Error('ElevenLabs transcription is not available')
  return { token: data.token, modelId: data.model_id }
}

export async function createScribeSpeechRecognizer({
  onRecognizing,
  onRecognized,
  onError,
  phrases = [],
}: ScribeRecognizerOptions): Promise<BrowserSpeechRecognizer> {
  // Minted before start() so that a missing key or a refusal is known before
  // the microphone is opened, and the caller can fall back cleanly.
  const { token, modelId } = await fetchScribeToken()

  let stream: MediaStream | null = null
  let context: AudioContext | null = null
  let workletUrl: string | null = null
  let socket: WebSocket | null = null
  let stopping = false
  let pending: Float32Array[] = []
  let pendingLength = 0
  let sampleRate = 16000
  let onFinal: (() => void) | null = null

  function releaseAudio() {
    stream?.getTracks().forEach((track) => track.stop())
    stream = null
    void context?.close().catch(() => undefined)
    context = null
    if (workletUrl) URL.revokeObjectURL(workletUrl)
    workletUrl = null
  }

  function takePending(): Float32Array {
    const joined = new Float32Array(pendingLength)
    let offset = 0
    for (const part of pending) {
      joined.set(part, offset)
      offset += part.length
    }
    pending = []
    pendingLength = 0
    return joined
  }

  function sendChunk(samples: Float32Array, commit: boolean) {
    if (socket?.readyState !== WebSocket.OPEN) return
    socket.send(
      JSON.stringify({
        message_type: 'input_audio_chunk',
        audio_base_64: pcm16Base64(samples),
        commit,
        sample_rate: sampleRate,
      }),
    )
  }

  function fail(message: string) {
    if (stopping) return
    stopping = true
    onRecognizing('')
    try {
      socket?.close()
    } catch {
      // Already closing.
    }
    releaseAudio()
    onError(message)
  }

  async function start(): Promise<void> {
    // The microphone first: ElevenLabs closes a socket that hears nothing for
    // 15 seconds, and the permission prompt can take longer than that.
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })
    context = openAudioContext()
    sampleRate = context.sampleRate
    workletUrl = URL.createObjectURL(new Blob([CAPTURE_WORKLET], { type: 'text/javascript' }))
    await context.audioWorklet.addModule(workletUrl)

    const ws = new WebSocket(
      scribeSocketUrl({ token, modelId, sampleRate, keyterms: clipKeyterms(phrases) }),
    )
    socket = ws

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('ElevenLabs transcription did not answer')),
        START_TIMEOUT_MS,
      )
      ws.onmessage = (event) => {
        const parsed = readScribeMessage(event.data)
        if (parsed.kind === 'started') {
          clearTimeout(timer)
          resolve()
        } else if (parsed.kind === 'error') {
          clearTimeout(timer)
          reject(new Error(describeScribeError(parsed.type)))
        }
      }
      ws.onerror = () => {
        clearTimeout(timer)
        reject(new Error('Could not reach ElevenLabs transcription'))
      }
      ws.onclose = () => {
        clearTimeout(timer)
        reject(new Error('ElevenLabs transcription closed before it started'))
      }
    }).catch((error: unknown) => {
      stopping = true
      try {
        ws.close()
      } catch {
        // Already closed.
      }
      releaseAudio()
      throw error
    })

    ws.onmessage = (event) => {
      const parsed = readScribeMessage(event.data)
      if (parsed.kind === 'partial') {
        if (!stopping) onRecognizing(parsed.text)
      } else if (parsed.kind === 'committed') {
        onRecognizing('')
        if (parsed.text.trim()) onRecognized(parsed.text.trim())
        onFinal?.()
      } else if (parsed.kind === 'error') {
        fail(describeScribeError(parsed.type))
      }
    }
    ws.onerror = null
    ws.onclose = () => {
      onFinal?.()
      fail('ElevenLabs transcription disconnected.')
    }

    const chunkLength = Math.round(sampleRate * CHUNK_SECONDS)
    const node = new AudioWorkletNode(context, 'scribe-capture')
    node.port.onmessage = (event: MessageEvent<Float32Array>) => {
      if (stopping) return
      pending.push(event.data)
      pendingLength += event.data.length
      if (pendingLength >= chunkLength) sendChunk(takePending(), false)
    }
    // A silent path to the output keeps the graph pulling audio through the node.
    const mute = context.createGain()
    mute.gain.value = 0
    context.createMediaStreamSource(stream).connect(node)
    node.connect(mute)
    mute.connect(context.destination)
  }

  async function stop(): Promise<void> {
    if (stopping) return
    stopping = true
    const ws = socket
    if (ws?.readyState === WebSocket.OPEN) {
      // Commit what is left so the last words are transcribed, then wait a
      // moment for them before closing.
      const rest =
        pendingLength > 0 ? takePending() : new Float32Array(Math.round(sampleRate * CHUNK_SECONDS))
      const finalWords = new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, FINAL_TRANSCRIPT_WAIT_MS)
        onFinal = () => {
          clearTimeout(timer)
          resolve()
        }
      })
      sendChunk(rest, true)
      releaseAudio()
      await finalWords
      onFinal = null
      ws.onclose = null
      ws.close()
    } else {
      releaseAudio()
    }
    onRecognizing('')
  }

  return { start, stop }
}
