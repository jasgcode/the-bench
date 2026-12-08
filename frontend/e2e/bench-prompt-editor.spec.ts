import { test, expect } from '@playwright/test'
import { installE2eApiMocks } from './helpers'

test.beforeEach(async ({ page }) => {
  await installE2eApiMocks(page)
})

test('bench prompt editor loads panel agents and accepts instructions', async ({ page }) => {
  await page.goto('/hearing/e2e-prompt-editor')
  await expect(page.getByText('Seat the bench')).toBeVisible({ timeout: 15_000 })

  const instructions = page.getByPlaceholder(/temperament, doctrinal focus/i)
  await instructions.fill('Press counsel on standard of review throughout.')

  // Per-judge prompts are an advanced surface, closed until asked for. The
  // indicator points down when closed and flips 180 degrees on open -- the
  // disclosure convention in FRONTEND.md. Tailwind v4 sets the standalone
  // `rotate` property, so `transform` reads `none` either way and is the wrong
  // thing to assert against.
  const advanced = page.getByRole('button', { name: /Advanced · per-judge prompts/i })
  const indicator = advanced.locator('span[data-open]')
  // Exact, because the judge instructions card above also says "hypotheticals".
  const hypotheticalJudge = page.getByText('Hypothetical', { exact: true })
  await expect(hypotheticalJudge).toBeHidden()
  await expect(indicator).toHaveCSS('rotate', 'none')

  await advanced.click()
  await expect(indicator).toHaveCSS('rotate', '180deg')
  await expect(page.getByText('Clarification')).toBeVisible()
  await expect(hypotheticalJudge).toBeVisible()

  await page.getByRole('button', { name: /Hypothetical/i }).click()
  // The judge's own prompt fields are editable, not a separate override note.
  await page.getByLabel('Personality').fill('Impatient with unpreserved arguments.')
  await page
    .getByLabel('Additional instructions')
    .fill('Ask only about the record and governing authority.')

  await expect(page.getByText(/Press counsel on standard of review/i)).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Additional instructions' })).toHaveValue(
    'Ask only about the record and governing authority.',
  )
  await expect(page.getByRole('textbox', { name: 'Personality' })).toHaveValue(
    'Impatient with unpreserved arguments.',
  )
})

test('the start control stays blocked until the briefs and policy are set', async ({ page }) => {
  await page.goto('/hearing/e2e-prompt-gate')
  // The control reads the record first and only offers to begin argument once
  // the briefs are analyzed, so an untouched form shows the first phase.
  const begin = page.getByRole('button', { name: /read the record/i })

  await expect(begin).toBeVisible({ timeout: 15_000 })
  await expect(begin).toBeDisabled()
  await expect(page.getByText(/still needed: appellant's brief/i)).toBeVisible()

  const fileInputs = page.locator('input[type="file"]')
  await fileInputs.nth(0).setInputFiles({
    name: 'plaintiff.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 plaintiff'),
  })
  await fileInputs.nth(1).setInputFiles({
    name: 'defense.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 defense'),
  })
  // No panel instructions typed: they are optional, so only the
  // acknowledgement is still outstanding.
  await expect(begin).toBeDisabled()

  await page.getByRole('checkbox', { name: /I will use only public/i }).check()
  await expect(begin).toBeEnabled()
  await expect(page.getByText(/everything is ready/i)).toBeVisible()
})
