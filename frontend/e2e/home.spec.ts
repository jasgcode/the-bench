import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('http://localhost:8000/api/auth/config', async (route) => {
    await route.fulfill({ json: { clientId: 'client_test_alpha' } })
  })
})

test('home renders the hero', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName(
    'Practice, Research, Learn with the bench',
  )
})

test('hero CTA navigates to a hearing', async ({ page }) => {
  await page.goto('/')
  // The page has a second "Begin a hearing" CTA above the footer; scope to the hero.
  await page
    .getByRole('heading', { level: 1 })
    .locator('xpath=following-sibling::*')
    .getByRole('link', { name: /begin a hearing/i })
    .click()
  await expect(page).toHaveURL(/\/hearing\/[A-Za-z0-9_-]+$/)
  await expect(page).not.toHaveURL(/\/hearing\/demo$/)
})
