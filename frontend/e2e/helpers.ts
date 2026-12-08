import type { Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// The demo engine's `GET /api/judge-instructions`. Regenerate with:
//   cd backend && uv run python -c "import json; from engine.demo.catalog import judge_instructions; print(json.dumps(judge_instructions().model_dump(), indent=2))" > ../frontend/e2e/fixtures/judge-instructions.json
const MOCK_JUDGE_INSTRUCTIONS: unknown = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('./fixtures/judge-instructions.json', import.meta.url)),
    'utf8',
  ),
)

const MOCK_AGENTS = {
  agents: [
    {
      id: 'demo_presiding',
      name: 'Clarification',
      color: '#F97316',
      description: 'Clarifies counsel positions.',
      triggers: ['ambiguous term'],
      example_questions: ['Counsel, define that term?'],
      extra_prompt: '',
      version: 1,
      is_custom: false,
      voice_id: '',
    },
    {
      id: 'demo_textualist',
      name: 'Hypothetical',
      color: '#2563EB',
      description: 'Tests edge cases.',
      triggers: ['unsupported rule'],
      example_questions: ['What if the facts were different?'],
      extra_prompt: '',
      version: 1,
      is_custom: false,
      voice_id: '',
    },
  ],
  default_panel_ids: ['demo_presiding', 'demo_textualist'],
}

const MOCK_USER_STATE = {
  user: {
    id: 'e2e-user',
    email: 'e2e@bench.test',
    displayName: 'E2E Counsel',
    initials: 'EC',
    plan: 'bench-pro',
    planLabel: 'Bench Pro',
    roleLabel: 'Alpha Tester',
    joinedAt: '2026-01-01T00:00:00.000Z',
    approved: true,
  },
  cloud: {
    configured: true,
    detail: 'E2E cloud state',
  },
}

export async function installE2eApiMocks(page: Page) {
  await page.route('http://localhost:8000/api/auth/config', async (route) => {
    await route.fulfill({ json: { clientId: 'client_test_alpha' } })
  })

  await page.route('http://localhost:8000/api/user-state/me', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: MOCK_USER_STATE })
      return
    }
    await route.fulfill({ json: MOCK_USER_STATE })
  })

  await page.route('http://localhost:8000/api/sessions', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: [] })
      return
    }
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as { id?: string; mode?: string; title?: string }
      await route.fulfill({
        json: {
          id: body.id ?? 'draft-hearing',
          mode: body.mode ?? 'hearing',
          title: body.title ?? 'Untitled hearing',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
          pinned: false,
          started: false,
        },
      })
      return
    }
    await route.fallback()
  })

  await page.route('http://localhost:8000/api/sessions/*', async (route) => {
    await route.fulfill({ json: { id: 'ignored', mode: 'hearing', title: 'Untitled hearing' } })
  })

  await page.route('http://localhost:8000/api/agents', async (route) => {
    await route.fulfill({ json: MOCK_AGENTS })
  })

  await page.route('http://localhost:8000/api/judge-instructions', async (route) => {
    await route.fulfill({ json: MOCK_JUDGE_INSTRUCTIONS })
  })

  // No optional bench voices by default, as on a server without an ElevenLabs
  // key. A spec that needs the picker registers its own route after this one.
  await page.route('http://localhost:8000/api/bench-voices', async (route) => {
    await route.fulfill({ json: { provider: 'elevenlabs', voices: [] } })
  })

  await page.route('http://localhost:8000/api/features', async (route) => {
    await route.fulfill({
      json: {
        show_performance_score: false,
        debug_ui: false,
      },
    })
  })
}

export { MOCK_AGENTS }
