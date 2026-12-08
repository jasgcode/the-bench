import { test, expect } from '@playwright/test'
import { installE2eApiMocks } from './helpers'

const PDF = Buffer.from('%PDF-1.4 brief')

test('the setup folds while the session is being created', async ({ page }) => {
  await installE2eApiMocks(page)
  // Hold the analysis open so the preparing state is observable.
  let release: (() => void) | null = null
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('http://localhost:8000/api/documents/analyze', async (route) => {
    await held
    await route.fulfill({
      json: {
        filename: 'b.pdf',
        content_type: 'application/pdf',
        extracted_text: 'x',
        suggested_title: 'A Matter',
        model_output: 'm',
        model: 'gpt-test',
        pages: 2,
        structured_brief: { summary: 's', parties: [], claims: [], argument_bullets: [] },
      },
    })
  })
  await page.route('http://localhost:8000/api/hearing/azure-services', async (route) => {
    await route.fulfill({
      json: {
        document_intelligence: { configured: true, detail: '' },
        llm: { configured: true, detail: '' },
        stt: { configured: true, detail: '' },
        tts: { configured: true, detail: '' },
      },
    })
  })

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/hearing/fold-check')
  await expect(page.getByRole('button', { name: /read the record/i })).toBeVisible({
    timeout: 15_000,
  })

  const fileInputs = page.locator('input[type="file"]')
  await fileInputs.nth(0).setInputFiles({ name: 'p.pdf', mimeType: 'application/pdf', buffer: PDF })
  await fileInputs.nth(1).setInputFiles({ name: 'd.pdf', mimeType: 'application/pdf', buffer: PDF })
  await page.getByPlaceholder(/temperament, doctrinal focus/i).fill('Press on jurisdiction.')
  await page.getByRole('checkbox', { name: /I will use only public/i }).check()

  // Expanded before the click.
  await expect(page.getByText('Add the briefs')).toBeVisible()

  await page.getByRole('button', { name: /read the record/i }).click()

  // Folded while creating: leaving four expanded steps on screen invites edits
  // the run has already taken.
  await expect(page.getByRole('heading', { name: 'Reading the record' })).toBeVisible()
  await expect(page.getByText('Add the briefs')).toBeHidden()

  release!()
  await expect(page.getByText('Record analysis before you argue')).toBeVisible({ timeout: 15_000 })
})
