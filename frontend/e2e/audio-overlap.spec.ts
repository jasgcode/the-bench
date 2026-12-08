import { test, expect } from '@playwright/test'
import { installE2eApiMocks } from './helpers'

test.beforeEach(async ({ page }) => {
  await installE2eApiMocks(page)
})

test('spoken audio clips play sequentially without overlap', async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => window.__benchTest !== undefined)
  const result = await page.evaluate(async () => window.__benchTest!.runAudioOverlapTest())

  expect(result.playCount).toBe(3)
  expect(result.maxConcurrent).toBe(1)
})
