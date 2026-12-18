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
  webServer: [
    {
      command: 'npx vite --port 5179 --strictPort',
      url: 'http://localhost:5179',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      // The installable app (service worker, offline cache) only exists in a production build.
      command: 'npx vite build --logLevel warn && npx vite preview --port 5180 --strictPort',
      url: 'http://localhost:5180',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
  projects: [
    { name: 'desktop-chromium', testIgnore: /pwa\.spec|iphone\.spec/, use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, launchOptions } },
    { name: 'tablet-chromium', testMatch: /layout\.spec/, use: { viewport: { width: 820, height: 1180 }, hasTouch: true, launchOptions } },
    { name: 'phone-chromium', testMatch: /layout\.spec|iphone\.spec/, use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3, launchOptions } },
    { name: 'pwa-chromium', testMatch: /pwa\.spec/, use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:5180', viewport: { width: 1440, height: 900 }, launchOptions } },
  ],
})
