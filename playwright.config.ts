import { defineConfig, devices } from '@playwright/test'

// Uses a system Chrome when CHROME_PATH is set (CI installs Playwright's own browsers instead).
const executablePath = process.env.CHROME_PATH || undefined
const launchOptions = {
  executablePath,
  args: ['--autoplay-policy=no-user-gesture-required'],
}

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5179', launchOptions },
  webServer: {
    command: 'npx vite --port 5179 --strictPort',
    url: 'http://localhost:5179',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, launchOptions } },
    { name: 'tablet-chromium', testMatch: /layout\.spec/, use: { viewport: { width: 820, height: 1180 }, hasTouch: true, launchOptions } },
    { name: 'phone-chromium', testMatch: /layout\.spec/, use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3, launchOptions } },
  ],
})
