import { describe, expect, it } from 'vitest'
import {
  MAX_SCRIBE_KEYTERM_CHARS,
  MAX_SCRIBE_KEYTERMS,
  SCRIBE_SOCKET_URL,
  clipKeyterms,
  pcm16Base64,
  readScribeMessage,
  scribeSocketUrl,
} from './scribeSpeechRecognizer'

function decode(base64: string): Int16Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return new Int16Array(bytes.buffer)
}

describe('scribeSocketUrl', () => {
  it('asks for VAD-committed English 16-bit PCM from the chosen model, with the token', () => {
    const url = new URL(
      scribeSocketUrl({
        token: 'sutkn_abc',
        modelId: 'scribe_v2_realtime',
        sampleRate: 16000,
        keyterms: [],
      }),
    )

    expect(`${url.origin}${url.pathname}`.replace('https:', 'wss:')).toBe(SCRIBE_SOCKET_URL)
    expect(url.protocol).toBe('wss:')
    expect(url.searchParams.get('model_id')).toBe('scribe_v2_realtime')
    expect(url.searchParams.get('token')).toBe('sutkn_abc')
    expect(url.searchParams.get('audio_format')).toBe('pcm_16000')
    expect(url.searchParams.get('language_code')).toBe('en')
    expect(url.searchParams.get('commit_strategy')).toBe('vad')
    expect(url.searchParams.has('keyterms')).toBe(false)
  })

  it('sends each keyterm as its own parameter, encoded', () => {
    const url = new URL(
      scribeSocketUrl({
        token: 't',
        modelId: 'scribe_v2_realtime',
        sampleRate: 48000,
        keyterms: ['Terry v. Ohio', 'Okafor & Sons'],
      }),
    )

    expect(url.searchParams.get('audio_format')).toBe('pcm_48000')
    expect(url.searchParams.getAll('keyterms')).toEqual(['Terry v. Ohio', 'Okafor & Sons'])
  })
})

describe('clipKeyterms', () => {
  it('keeps order, trims, and drops blanks and repeats', () => {
    expect(clipKeyterms(['  Okafor ', '', 'okafor', 'Terry   v. Ohio'])).toEqual([
      'Okafor',
      'Terry v. Ohio',
    ])
  })

  it('stays within 100 terms, keeping the first ones', () => {
    const terms = Array.from({ length: 150 }, (_, i) => `t${i}`)
    const clipped = clipKeyterms(terms)
    expect(clipped).toHaveLength(MAX_SCRIBE_KEYTERMS)
    expect(clipped[0]).toBe('t0')
  })

  it('stays within 1000 characters in all, skipping a term that would overflow', () => {
    const long = 'x'.repeat(600)
    const clipped = clipKeyterms([long, 'y'.repeat(500), 'short'])
    expect(clipped).toEqual([long, 'short'])
    expect(clipped.join('').length).toBeLessThanOrEqual(MAX_SCRIBE_KEYTERM_CHARS)
  })
})

describe('pcm16Base64', () => {
  it('encodes samples as little-endian 16-bit PCM, clamped to range', () => {
    const decoded = decode(pcm16Base64(new Float32Array([0, 1, -1, 0.5, 2, -2])))

    expect(Array.from(decoded)).toEqual([0, 32767, -32768, 16383, 32767, -32768])
  })

  it('handles a chunk longer than one String.fromCharCode batch', () => {
    const samples = new Float32Array(48000).fill(0.25)
    expect(decode(pcm16Base64(samples))).toHaveLength(48000)
  })
})

describe('readScribeMessage', () => {
  it('reads the events the recognizer acts on', () => {
    expect(readScribeMessage('{"message_type":"session_started","session_id":"s"}')).toEqual({
      kind: 'started',
    })
    expect(readScribeMessage('{"message_type":"partial_transcript","text":"may it"}')).toEqual({
      kind: 'partial',
      text: 'may it',
    })
    expect(
      readScribeMessage('{"message_type":"committed_transcript","text":"May it please"}'),
    ).toEqual({ kind: 'committed', text: 'May it please' })
    expect(
      readScribeMessage(
        '{"message_type":"committed_transcript_with_timestamps","text":"the court","words":[]}',
      ),
    ).toEqual({ kind: 'committed', text: 'the court' })
    expect(readScribeMessage('{"message_type":"auth_error","error":"bad token"}')).toEqual({
      kind: 'error',
      type: 'auth_error',
    })
  })

  it('ignores what it does not know, and what is not JSON', () => {
    expect(readScribeMessage('{"message_type":"warning","warning":"x"}')).toEqual({ kind: 'other' })
    expect(readScribeMessage('not json')).toEqual({ kind: 'other' })
    expect(readScribeMessage(new ArrayBuffer(4))).toEqual({ kind: 'other' })
  })
})
