import { test, expect, type Page } from '@playwright/test'
import { evaluationFrame } from '../src/features/hearing/data/evaluationFixture'
import { parseHearingEvaluation } from '../src/features/hearing/evaluation'
import { installE2eApiMocks } from './helpers'

const APPELLANT_BRIEF = 'I. THE STOP WAS UNLAWFUL. The officer had no reasonable suspicion.'
const APPELLEE_BRIEF = 'I. THE STOP WAS LAWFUL. The officer saw a traffic violation.'
const JUDGE_SETTINGS = { question_frequency: ['silent'] }
const TOPIC_SETS = {
  case_summary: 'Whether the stop was lawful.',
  key_legal_issues: ['Reasonable suspicion'],
  predictions: [],
}
const EARLIER_ARGUMENT = 'The stop lacked reasonable suspicion from the start.'
const EARLIER_QUESTION = 'What is your limiting principle, counsel?'
const NEW_OPENING = 'The Bench is now in session. Counsel may proceed.'

function brief(filename: string, extractedText: string) {
  return {
    filename,
    pages: 12,
    model: 'prebuilt-read',
    extractedText,
    suggestedTitle: 'State v. Okafor',
    modelOutput: 'An analysis of the brief.',
    structuredBrief: null,
  }
}

/** What counsel chose at setup. A retry has to carry every one of these. */
const SETUP = {
  title: 'State v. Okafor',
  plaintiff: brief('appellant.pdf', APPELLANT_BRIEF),
  defense: brief('appellee.pdf', APPELLEE_BRIEF),
  userRole: 'appellee' as const,
  sessionLength: '15min',
  openingBlockSec: 90,
  judgeSettings: JUDGE_SETTINGS,
  benchVoice: 'measured',
  judgeNote: 'Press counsel on the standard of review.',
  predictedTopicSets: TOPIC_SETS,
}

/** What one argument produced. A retry must start without any of it. */
const EARLIER_ATTEMPT = {
  transcript: [
    {
      id: 't1',
      speaker: 'plaintiff' as const,
      role: 'Counsel (you)',
      time: '10:01',
      text: EARLIER_ARGUMENT,
    },
    {
      id: 't2',
      speaker: 'judge' as const,
      role: 'Hypothetical',
      time: '10:02',
      text: EARLIER_QUESTION,
    },
  ],
  scores: [{ id: 'clarity', label: 'Clarity', value: 70, delta: 5, hint: 'Clear opening.' }],
}

interface Frame {
  type: string
  data: Record<string, unknown>
}

interface BenchSocket {
  url: string
  frames: Frame[]
  closed: boolean
}

/**
 * Stand in for the hearing socket: record what each connection is sent, and
 * answer the way the bench does when a hearing opens.
 */
async function mockBench(page: Page, { refuseFirstDial = false } = {}): Promise<BenchSocket[]> {
  const sockets: BenchSocket[] = []
  await page.route('http://localhost:8000/api/auth/ws-ticket', async (route) => {
    await route.fulfill({ json: { ticket: 'e2e-ticket' } })
  })
  await page.routeWebSocket(/\/ws\/multi-agent\//, (ws) => {
    const socket: BenchSocket = { url: ws.url(), frames: [], closed: false }
    sockets.push(socket)
    if (refuseFirstDial && sockets.length === 1) {
      // The server's answer while an earlier connection still holds the
      // user's one live hearing: accept, then close with the reason.
      // After the page has seen the socket open, as it does with the real server.
      ws.onMessage(() => {
        if (socket.closed) return
        socket.closed = true
        void ws.close({ code: 4008, reason: 'An active hearing already exists' })
      })
      return
    }
    ws.onClose(() => {
      socket.closed = true
    })
    ws.onMessage((message) => {
      const frame = JSON.parse(String(message)) as Frame
      socket.frames.push(frame)
      if (frame.type === 'config') {
        ws.send(JSON.stringify({ type: 'config_ack', data: { status: 'ready' } }))
      }
      if (frame.type === 'set_agenda') {
        ws.send(JSON.stringify({ type: 'agenda_set_ack', data: { tracker_ready: true } }))
        if (frame.data.opening_delivered !== true) {
          ws.send(
            JSON.stringify({
              type: 'hearing_opening',
              data: { speaker: 'judge', role: 'Presiding judge', text: NEW_OPENING },
            }),
          )
        }
      }
    })
  })
  return sockets
}

async function seedHearing(page: Page, id: string, overrides: Record<string, unknown>) {
  // Sign-in clears the hearing history and then loads it. Seeding before that
  // load has finished gets wiped on a slow machine, and the hearing under test
  // turns into an empty setup form.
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

function frameOf(socket: BenchSocket | undefined, type: string): Frame | undefined {
  return socket?.frames.find((frame) => frame.type === type)
}

const evaluationRegion = (page: Page) =>
  page.getByRole('region', { name: 'Oral argument evaluation' })

test.beforeEach(async ({ page }) => {
  await installE2eApiMocks(page)
})

test('an ended hearing is retried with the same setup and an empty record', async ({ page }) => {
  const sockets = await mockBench(page)
  await seedHearing(page, 'e2e-retry', {
    ...SETUP,
    ...EARLIER_ATTEMPT,
    ended: true,
    evaluation: parseHearingEvaluation(evaluationFrame),
  })

  await expect(page.getByText(EARLIER_ARGUMENT, { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(evaluationRegion(page)).toBeVisible()
  // An ended hearing never reconnects, so nothing has dialed the bench yet.
  expect(sockets).toHaveLength(0)

  await page.getByRole('button', { name: 'Retry this hearing' }).click()

  await expect(page).not.toHaveURL(/\/hearing\/e2e-retry$/)
  await expect(page).toHaveURL(/\/hearing\/[\w-]+$/)
  await expect(
    page.getByRole('heading', { level: 1, name: 'State v. Okafor (attempt 2)', exact: true }),
  ).toBeVisible()

  // The new attempt opens the way a first one does: the presiding judge speaks.
  await expect(page.getByText(NEW_OPENING, { exact: true })).toBeVisible()
  // Nothing of the earlier attempt came with it.
  await expect(page.getByText(EARLIER_ARGUMENT, { exact: true })).toHaveCount(0)
  await expect(page.getByText(EARLIER_QUESTION, { exact: true })).toHaveCount(0)
  await expect(evaluationRegion(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'End hearing', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry this hearing' })).toHaveCount(0)

  // What the bench was told: the same briefs and settings, under a new id, and
  // an opening that has not been delivered.
  expect(sockets).toHaveLength(1)
  expect(sockets[0]!.url).not.toContain('e2e-retry')
  const config = frameOf(sockets[0], 'config')?.data
  expect(config).toMatchObject({
    judge_settings: JUDGE_SETTINGS,
    bench_voice: 'measured',
    user_role: 'appellee',
    argument_seconds: 15 * 60,
    appellant_block_seconds: 90,
    panel_instructions: 'Press counsel on the standard of review.',
    briefs: {
      appellant: { text: APPELLANT_BRIEF, ai_generated: false },
      appellee: { text: APPELLEE_BRIEF, ai_generated: false },
    },
  })
  expect(frameOf(sockets[0], 'set_agenda')?.data).toMatchObject({
    opening_delivered: false,
    predicted_topic_sets: TOPIC_SETS,
  })

  // The earlier attempt is still in the sidebar, with its record and its score.
  await page.getByRole('link', { name: 'State v. Okafor', exact: true }).click()
  await expect(page.getByText(EARLIER_ARGUMENT, { exact: true })).toBeVisible()
  await expect(evaluationRegion(page)).toBeVisible()
})

test('starting over mid-hearing asks first, then leaves the live attempt behind', async ({
  page,
}) => {
  const sockets = await mockBench(page)
  await seedHearing(page, 'e2e-start-over', SETUP)

  // Live: the bench opened, so there is now something to start over from.
  await expect(page.getByText(NEW_OPENING, { exact: true })).toBeVisible({ timeout: 15_000 })
  expect(sockets).toHaveLength(1)

  await page.getByRole('button', { name: 'Start over', exact: true }).click()
  await expect(page.getByText(/it will not be scored/i)).toBeVisible()
  // Still the same hearing until the student confirms.
  await expect(page).toHaveURL(/\/hearing\/e2e-start-over$/)

  await page.getByRole('button', { name: 'Start over from the beginning' }).click()

  await expect(page).not.toHaveURL(/\/hearing\/e2e-start-over$/)
  await expect(
    page.getByRole('heading', { level: 1, name: 'State v. Okafor (attempt 2)', exact: true }),
  ).toBeVisible()
  // The first connection is closed and a second one, for the copy, is opened.
  await expect.poll(() => sockets.length).toBe(2)
  await expect.poll(() => sockets[0]!.closed).toBe(true)
  expect(sockets[1]!.url).not.toContain('e2e-start-over')
  await expect
    .poll(() => frameOf(sockets[1], 'config')?.data.judge_settings)
    .toEqual(JUDGE_SETTINGS)
  // One opening in the new record, not the old one carried over plus a new one.
  await expect(page.getByText(NEW_OPENING, { exact: true })).toHaveCount(1)
})

test('a retry dials again when the earlier connection is still letting go', async ({ page }) => {
  const sockets = await mockBench(page, { refuseFirstDial: true })
  await seedHearing(page, 'e2e-retry-race', { ...SETUP, ...EARLIER_ATTEMPT, ended: true })
  await expect(page.getByText(EARLIER_ARGUMENT, { exact: true })).toBeVisible({ timeout: 15_000 })

  await page.getByRole('button', { name: 'Retry this hearing' }).click()

  // Refused once, then heard: the student never sees the refusal.
  await expect(page.getByText(NEW_OPENING, { exact: true })).toBeVisible({ timeout: 15_000 })
  expect(sockets).toHaveLength(2)
  // Connected and ready for counsel, not stuck on the refusal.
  await expect(page.getByRole('button', { name: 'Start listening' })).toBeEnabled()
})

/** A hearing as the session API returns it after a reload. */
async function mockSavedHearing(page: Page, id: string, content: Record<string, unknown>) {
  const record = {
    id,
    mode: 'hearing',
    title: 'State v. Okafor',
    createdAt: '2026-11-19T10:00:00.000Z',
    pinned: false,
    started: true,
    query: null,
  }
  await page.route('http://localhost:8000/api/sessions', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: [record] })
      return
    }
    await route.fallback()
  })
  await page.route(`http://localhost:8000/api/sessions/${id}`, async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: { ...record, content } })
      return
    }
    await route.fallback()
  })
}

const SAVED_CONTENT = {
  version: 4,
  status: 'ready',
  agenda: [],
  caseSummary: 'Whether the stop was lawful.',
  legalIssues: [],
  azureServices: null,
  questioningMode: 'full_accuracy',
  showDeliberation: false,
  courtMode: 'appellate_oral',
  interruptionDelaySec: 0,
  includeBriefAnalysis: false,
  kernelBackend: false,
  ...SETUP,
  ...EARLIER_ATTEMPT,
}

test('a hearing reopened after a reload can still be retried', async ({ page }) => {
  const sockets = await mockBench(page)
  await mockSavedHearing(page, 'e2e-reopened', SAVED_CONTENT)

  await page.goto('/hearing/e2e-reopened')

  await expect(page.getByText(EARLIER_ARGUMENT, { exact: true })).toBeVisible({ timeout: 15_000 })
  // A saved attempt is for reading: it does not reconnect to the bench.
  await expect(
    page.getByText('This is a saved attempt. You can read it, but not continue it.'),
  ).toBeVisible()
  expect(sockets).toHaveLength(0)

  const saved = page.waitForRequest(
    (request) =>
      request.method() === 'PATCH' &&
      !request.url().endsWith('/e2e-reopened') &&
      (request.postData() ?? '').includes('"content"'),
  )
  await page.getByRole('button', { name: 'Retry this hearing' }).click()

  await expect(page.getByText(NEW_OPENING, { exact: true })).toBeVisible()
  await expect(page.getByText(EARLIER_ARGUMENT, { exact: true })).toHaveCount(0)
  expect(frameOf(sockets[0], 'config')?.data).toMatchObject({
    judge_settings: JUDGE_SETTINGS,
    briefs: { appellant: { text: APPELLANT_BRIEF }, appellee: { text: APPELLEE_BRIEF } },
  })
  // The copy is saved straight away, with its setup and none of the earlier
  // record. (Its own opening line may already be in it by then.)
  const body = (await saved).postDataJSON() as { content: Record<string, unknown> }
  expect(JSON.stringify(body.content.transcript)).not.toContain(EARLIER_ARGUMENT)
  expect(body.content).not.toHaveProperty('ended')
  expect(body.content.judgeSettings).toEqual(JUDGE_SETTINGS)
})

test('a hearing saved without its briefs says why it cannot be retried', async ({ page }) => {
  await mockBench(page)
  // How hearings were saved before retries: no brief text, no agenda results.
  await mockSavedHearing(page, 'e2e-older', {
    ...SAVED_CONTENT,
    version: 3,
    plaintiff: brief('appellant.pdf', ''),
    defense: brief('appellee.pdf', ''),
    predictedTopicSets: null,
  })

  await page.goto('/hearing/e2e-older')

  await expect(page.getByText(EARLIER_ARGUMENT, { exact: true })).toBeVisible({ timeout: 15_000 })
  const retry = page.getByRole('button', { name: 'Retry this hearing' })
  await expect(retry).toBeDisabled()
  await expect(retry).toHaveAccessibleDescription(/no longer on file.*Start a new hearing/)
})
