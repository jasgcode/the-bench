import { test, expect, type Page } from '@playwright/test'
import { installE2eApiMocks } from './helpers'

/**
 * Counsel opted in to ElevenLabs Scribe. Chromium's fake microphone feeds the
 * real capture path (getUserMedia, the AudioWorklet, PCM encoding), and
 * ElevenLabs' realtime socket is stood in for, so this checks what the browser
 * sends ElevenLabs and what it does with the answers. It does not reach
 * ElevenLabs.
 */
test.use({
  launchOptions: {
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  },
  permissions: ['microphone'],
})

const NEW_OPENING = 'The Bench is now in session. Counsel may proceed.'
const PARTIAL = 'May it please the'
const COMMITTED = 'May it please the Court, the stop in Okafor was unlawful.'

const SETUP = {
  title: 'State v. Okafor',
  plaintiff: {
    filename: 'appellant.pdf',
    pages: 12,
    model: 'prebuilt-read',
    extractedText: 'I. THE STOP WAS UNLAWFUL.',
    suggestedTitle: 'State v. Okafor',
    modelOutput: 'An analysis of the brief.',
    structuredBrief: null,
  },
  userRole: 'appellant' as const,
  sessionLength: '15min',
  speechTerms: ['Okafor', 'Terry v. Ohio'],
  transcriber: 'elevenlabs',
  predictedTopicSets: {
    case_summary: 'Whether the stop was lawful.',
    key_legal_issues: ['Reasonable suspicion'],
    predictions: [],
  },
}

interface Frame {
  type: string
  data: Record<string, unknown>
}

interface ScribeChunk {
  message_type: string
  audio_base_64: string
  commit: boolean
  sample_rate: number
}

async function mockBench(page: Page): Promise<Frame[]> {
  const frames: Frame[] = []
  await page.route('http://localhost:8000/api/auth/ws-ticket', (route) =>
    route.fulfill({ json: { ticket: 'e2e-ticket' } }),
  )
  await page.routeWebSocket(/\/ws\/multi-agent\//, (ws) => {
    ws.onMessage((message) => {
      const frame = JSON.parse(String(message)) as Frame
      frames.push(frame)
      if (frame.type === 'config') {
        ws.send(JSON.stringify({ type: 'config_ack', data: { status: 'ready' } }))
      }
      if (frame.type === 'set_agenda') {
        ws.send(JSON.stringify({ type: 'agenda_set_ack', data: { tracker_ready: true } }))
        ws.send(
          JSON.stringify({
            type: 'hearing_opening',
            data: { speaker: 'judge', role: 'Presiding judge', text: NEW_OPENING },
          }),
        )
      }
    })
  })
  return frames
}

async function seedHearing(page: Page, id: string, overrides: Record<string, unknown>) {
  const historyLoaded = page.waitForResponse(
    (response) =>
      response.url() === 'http://localhost:8000/api/sessions' &&
      response.request().method() === 'GET',
  )
  await page.goto(`/hearing/${id}`)
  await historyLoaded
  await page.waitForFunction(() => window.__benchTest !== undefined)
  await page.evaluate(
    ([hearingId, sessionOverrides]) => {
      window.__benchTest!.seedActiveHearing(hearingId, sessionOverrides)
    },
    [id, overrides] as const,
  )
}

test.beforeEach(async ({ page }) => {
  await installE2eApiMocks(page)
})

test('an opted-in hearing streams the microphone to ElevenLabs and argues with its text', async ({
  page,
}) => {
  const benchFrames = await mockBench(page)
  let tokensMinted = 0
  await page.route('http://localhost:8000/api/hearing/scribe-token', (route) => {
    tokensMinted += 1
    return route.fulfill({
      json: { token: 'sutkn_e2e_token', model_id: 'scribe_v2_realtime', expires_in_seconds: 900 },
    })
  })

  const scribe = { url: '', chunks: [] as ScribeChunk[], closed: false }
  let sendToPage: (message: Record<string, unknown>) => void = () => undefined
  await page.routeWebSocket(/api\.elevenlabs\.io\/v1\/speech-to-text\/realtime/, (ws) => {
    scribe.url = ws.url()
    sendToPage = (message) => ws.send(JSON.stringify(message))
    ws.onClose(() => {
      scribe.closed = true
    })
    ws.onMessage((message) => {
      scribe.chunks.push(JSON.parse(String(message)) as ScribeChunk)
    })
    ws.send(JSON.stringify({ message_type: 'session_started', session_id: 's1', config: {} }))
  })

  await seedHearing(page, 'e2e-scribe', SETUP)
  await expect(page.getByText(NEW_OPENING, { exact: true })).toBeVisible({ timeout: 15_000 })

  await page.getByRole('button', { name: 'Start listening' }).click()
  // Generous: headless Chromium renders the courtroom in software, which slows
  // everything here, the audio thread included.
  await expect(page.getByRole('button', { name: 'Stop listening' })).toBeVisible({
    timeout: 20_000,
  })
  await expect(page.getByText('Listening', { exact: true }).first()).toBeVisible()
  expect(tokensMinted).toBe(1)

  // The socket was dialed with the single-use token and the hearing's terms.
  const url = new URL(scribe.url)
  expect(url.searchParams.get('token')).toBe('sutkn_e2e_token')
  expect(url.searchParams.get('model_id')).toBe('scribe_v2_realtime')
  expect(url.searchParams.get('commit_strategy')).toBe('vad')
  expect(url.searchParams.getAll('keyterms')).toEqual(
    expect.arrayContaining(['Okafor', 'Terry v. Ohio']),
  )

  // Microphone audio arrives as ~100 ms chunks of 16-bit PCM at the stated rate.
  await expect.poll(() => scribe.chunks.length, { timeout: 30_000 }).toBeGreaterThan(5)
  const chunk = scribe.chunks[2]!
  expect(chunk.message_type).toBe('input_audio_chunk')
  expect(chunk.commit).toBe(false)
  expect(url.searchParams.get('audio_format')).toBe(`pcm_${chunk.sample_rate}`)
  const bytes = Buffer.from(chunk.audio_base_64, 'base64').length
  expect(bytes).toBeGreaterThanOrEqual(chunk.sample_rate * 0.1 * 2)
  expect(bytes).toBeLessThan(chunk.sample_rate * 0.2 * 2)

  // A partial is shown as counsel speaks; a committed segment goes to the bench.
  sendToPage({ message_type: 'partial_transcript', text: PARTIAL })
  await expect(page.getByText(PARTIAL, { exact: true }).first()).toBeVisible()
  sendToPage({ message_type: 'committed_transcript', text: COMMITTED })
  await expect
    .poll(() =>
      benchFrames.some(
        (frame) => frame.type === 'browser_transcript' && frame.data.text === COMMITTED,
      ),
    )
    .toBe(true)

  // Stopping commits what is left, then closes the socket.
  await page.getByRole('button', { name: 'Stop listening' }).click()
  await expect.poll(() => scribe.chunks.some((sent) => sent.commit), { timeout: 10_000 }).toBe(true)
  await expect.poll(() => scribe.closed, { timeout: 5_000 }).toBe(true)
})
