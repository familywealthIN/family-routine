/**
 * UI tests in real browsers. Specs sit beside the feature they cover.
 *
 *   npx playwright test features/slash          one feature
 *   PORT=7001 npx playwright test …             beside another running harness
 */
const { defineConfig, devices } = require('@playwright/test');

const port = Number(process.env.PORT) || 6123;

/**
 * Without the made-up user agent, which has Chromium on a Mac say it is on
 * Windows: the editor would listen for Control while `MOD` presses Command.
 */
const desktop = name => ({ ...devices[name], userAgent: undefined });

module.exports = defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.js',
  outputDir: `./test-results/${port}`,
  fullyParallel: true,
  timeout: 90000,
  expect: { timeout: 15000 },
  workers: Number(process.env.WORKERS) || 3,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: desktop('Desktop Chrome'), testIgnore: '**/*.touch.spec.js' },
    { name: 'webkit', use: desktop('Desktop Safari'), testIgnore: '**/*.touch.spec.js' },
    { name: 'iphone', use: { ...devices['iPhone 14'] }, testMatch: '**/*.touch.spec.js' },
    { name: 'android', use: { ...devices['Pixel 7'] }, testMatch: '**/*.touch.spec.js' },
  ],
  webServer: {
    command: 'node harness/server.js',
    port,
    reuseExistingServer: !process.env.CI,
    env: { PORT: String(port) },
  },
});
