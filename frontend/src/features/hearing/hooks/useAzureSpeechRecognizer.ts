import * as SpeechSDK from 'microsoft-cognitiveservices-speech-sdk'
import { apiBaseUrl } from '../../../api/client'
import { waitForAccessToken } from '../../../lib/auth-token'

export interface SpeechTokenResponse {
  token: string
  region: string
  language: string
  expires_in_seconds: number
}

export interface BrowserSpeechRecognizer {
  start: () => Promise<void>
  stop: () => Promise<void>
}

interface BrowserSpeechRecognizerOptions {
  onRecognizing: (text: string) => void
  onRecognized: (text: string) => void
  onError: (message: string) => void
  /** Names and terms to bias recognition toward. Applied before recognition starts. */
  phrases?: string[]
}

export async function createBrowserSpeechRecognizer({
  onRecognizing,
  onRecognized,
  onError,
  phrases = [],
}: BrowserSpeechRecognizerOptions): Promise<BrowserSpeechRecognizer> {
  const token = await fetchSpeechToken()
  const speechConfig = SpeechSDK.SpeechConfig.fromAuthorizationToken(token.token, token.region)
  speechConfig.speechRecognitionLanguage = token.language

  const audioConfig = SpeechSDK.AudioConfig.fromDefaultMicrophoneInput()
  const recognizer = new SpeechSDK.SpeechRecognizer(speechConfig, audioConfig)
  // Azure reads the phrase list when recognition starts, so it must be set
  // here rather than after start().
  if (phrases.length > 0) {
    SpeechSDK.PhraseListGrammar.fromRecognizer(recognizer).addPhrases(phrases)
  }

  recognizer.recognizing = (_sender, event) => {
    if (event.result.text) onRecognizing(event.result.text)
  }
  recognizer.recognized = (_sender, event) => {
    if (event.result.reason === SpeechSDK.ResultReason.RecognizedSpeech && event.result.text) {
      onRecognizing('')
      onRecognized(event.result.text)
    }
  }
  recognizer.canceled = (_sender, event) => {
    onRecognizing('')
    onError(event.errorDetails || 'Azure Speech recognition was canceled')
  }
  recognizer.sessionStopped = () => {
    onRecognizing('')
  }

  return {
    start: () =>
      new Promise<void>((resolve, reject) => {
        recognizer.startContinuousRecognitionAsync(resolve, reject)
      }),
    stop: () =>
      new Promise<void>((resolve, reject) => {
        recognizer.stopContinuousRecognitionAsync(
          () => {
            recognizer.close()
            resolve()
          },
          (error) => {
            recognizer.close()
            reject(error)
          },
        )
      }),
  }
}

async function fetchSpeechToken(): Promise<SpeechTokenResponse> {
  // Awaited: read synchronously this raced the first token refresh, and the
  // 401 surfaced to the user as "Azure Speech is not configured" — a dead
  // microphone blamed on configuration that was in fact correct.
  const token = await waitForAccessToken()
  const response = await fetch(`${apiBaseUrl}/api/hearing/speech-token`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  })
  if (!response.ok) {
    throw new Error('Azure Speech is not configured')
  }
  const data: unknown = await response.json()
  if (!isSpeechTokenResponse(data)) {
    throw new Error('Azure Speech token response was invalid')
  }
  return data
}

function isSpeechTokenResponse(value: unknown): value is SpeechTokenResponse {
  if (!value || typeof value !== 'object') return false
  const token = value as Record<string, unknown>
  return (
    typeof token.token === 'string' &&
    typeof token.region === 'string' &&
    typeof token.language === 'string' &&
    typeof token.expires_in_seconds === 'number'
  )
}
