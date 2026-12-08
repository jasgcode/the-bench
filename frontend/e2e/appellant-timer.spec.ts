import { test, expect } from '@playwright/test'
import { installE2eApiMocks } from './helpers'

test.beforeEach(async ({ page }) => {
  await installE2eApiMocks(page)
})

test('the bench countdown appears on the live hearing setup path', async ({ page }) => {
  await page.goto('/hearing/e2e-appellant-timer')
  await page.waitForFunction(() => window.__benchTest !== undefined)
  await page.evaluate((id) => {
    window.__benchTest!.seedActiveHearing(id)
  }, 'e2e-appellant-timer')

  await expect(page.getByLabel('Time until the bench may ask questions')).toBeVisible({
    timeout: 15_000,
  })
  await expect(page.getByText('Bench holds questions', { exact: true })).toBeVisible()

  // The seeded session is a 1-minute hearing with a 2-minute opening block.
  // The clock must show the block: these were the same number once, and the
  // bench stayed silent for the whole hearing because of it.
  await expect(
    page.getByText(
      'The countdown starts when you start listening. No judge speaks for the first 2:00.',
    ),
  ).toBeVisible()

  // The countdown is announced through one coarse live region rather than the
  // four-times-a-second ticker.
  await expect(
    page.getByText('Not started. The bench will hold questions for 2:00 once you begin.'),
  ).toBeAttached()
})
