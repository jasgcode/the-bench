import { test, expect } from '@playwright/test'
import { installE2eApiMocks } from './helpers'

test.beforeEach(async ({ page }) => {
  await installE2eApiMocks(page)
})

test('counsel picks a named bench, tunes it, and sees what each choice means', async ({ page }) => {
  await page.goto('/hearing/e2e-bench-settings')
  await expect(page.getByText('Judge instructions')).toBeVisible({ timeout: 15_000 })

  // A fresh form is the default bench.
  const benches = page.getByRole('radiogroup', { name: 'Start from a bench' })
  await expect(benches.getByRole('radio', { name: 'Standard demo bench' })).toBeChecked()
  const timing = page.getByRole('radiogroup', { name: 'First question' })
  await expect(timing.getByRole('radio', { name: 'After the introduction' })).toBeChecked()

  // One click sets every option, the two timers included.
  await benches.getByRole('radio', { name: 'Hot demo bench' }).click()
  await expect(benches.getByRole('radio', { name: 'Hot demo bench' })).toBeChecked()
  await expect(timing.getByRole('radio', { name: 'Immediately' })).toBeChecked()
  const tone = page.getByRole('radiogroup', { name: 'Tone' })
  await expect(tone.getByRole('radio', { name: 'Brisk' })).toBeChecked()
  await expect(page.getByText(/never rude/i)).toBeVisible()

  // Tuning one setting makes it counsel's own bench.
  await tone.getByRole('radio', { name: 'Neutral' }).click()
  await expect(page.getByText('Custom bench')).toBeVisible()

  // Starred settings stay in view. The rest wait behind a disclosure, grouped
  // by section.
  const hypotheticals = page.getByRole('radiogroup', { name: 'Hypotheticals' })
  await expect(page.getByRole('radiogroup', { name: 'How often the bench asks' })).toBeVisible()
  await expect(hypotheticals).toBeHidden()
  await page.getByRole('button', { name: /more settings/i }).click()
  await expect(page.getByText('How the judge handles your answers')).toBeVisible()
  await expect(hypotheticals.getByRole('radio', { name: 'Often' })).toBeChecked()

  // The timer shortcuts and the numbers under "Plan the session" are one value.
  await page.getByRole('button', { name: /plan the session/i }).click()
  await expect(page.getByLabel(/uninterrupted opening/i)).toHaveValue('0')
  await expect(page.getByLabel(/interruption delay/i)).toHaveValue('10')
})
