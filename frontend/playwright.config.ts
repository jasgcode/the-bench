import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['github'], ['html']] : 'html',
  use: {
    baseURL: 'http://localhost:5174',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // `bun --bun` forces the bun runtime so vite's `#!/usr/bin/env node`
    // shebang doesn't bite us on machines without a system node binary.
    // Its own port, not the dev server's 5173. `reuseExistingServer` will
    // happily adopt a plain `tools/dev.sh` Vite already on that port, and that
    // one has no VITE_E2E_AUTH_BYPASS: every hearing spec then renders
    // AuthKit's "Invalid client ID" page and fails on a missing element with
    // no hint as to why.
    command: 'VITE_E2E_AUTH_BYPASS=true bun --bun ./node_modules/vite/bin/vite.js --port 5174',
    url: 'http://localhost:5174',
    reuseExistingServer: !process.env.CI,
    stdout: 'ignore',
    stderr: 'pipe',
  },
})
