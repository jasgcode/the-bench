import { test, expect } from '@playwright/test'
import { installE2eApiMocks } from './helpers'

const VOICES = {
  provider: 'elevenlabs',
  voices: [
    { id: 'measured', name: 'Measured', description: 'Low and unhurried.' },
    { id: 'brisk', name: 'Brisk', description: 'Quick and dry.' },
  ],
}

test.beforeEach(async ({ page }) => {
  await installE2eApiMocks(page)
})

test('the setup form offers no voice choice when the server has none', async ({ page }) => {
  await page.goto('/hearing/e2e-voice-none')
  await expect(page.getByText('Seat the bench')).toBeVisible({ timeout: 15_000 })

  await expect(page.getByRole('group', { name: 'The bench’s voice' })).toHaveCount(0)
})

test('counsel opts in to another voice, and is told who reads it', async ({ page }) => {
  await page.route('http://localhost:8000/api/bench-voices', async (route) => {
    await route.fulfill({ json: VOICES })
  })
  await page.goto('/hearing/e2e-voice-pick')

  const picker = page.getByRole('group', { name: 'The bench’s voice' })
  await expect(picker).toBeVisible({ timeout: 15_000 })
  // Opt-in: the standard voice is chosen until the student picks another.
  await expect(picker.getByRole('radio', { name: /Standard voice/ })).toBeChecked()
  await expect(picker.getByText(/the words the bench speaks are sent to ElevenLabs/i)).toBeVisible()

  // The radios are visually hidden behind drawn controls, so click the label.
  await picker.getByText('Brisk', { exact: true }).click()
  await expect(picker.getByRole('radio', { name: /Brisk/ })).toBeChecked()
  await expect(picker.getByRole('radio', { name: /Standard voice/ })).not.toBeChecked()

  await picker.getByText('Standard voice', { exact: true }).last().click()
  await expect(picker.getByRole('radio', { name: /Standard voice/ })).toBeChecked()
})
