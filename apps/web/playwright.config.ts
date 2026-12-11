import { defineConfig, devices } from '@playwright/test';

/**
 * Runs against the built web app (`pnpm build` first). No server: the app keeps everything on the
 * device until someone signs in, which is the path these tests take.
 */
export default defineConfig({
  testDir: './e2e',
  // e2e/cloud needs the Firebase emulators: scripts/e2e-cloud.sh runs it.
  testIgnore: 'cloud/**',
  timeout: 60_000,
  retries: 0,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:4173',
    ...devices['Pixel 7'],
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'pnpm vite preview --port 4173 --strictPort',
        port: 4173,
        reuseExistingServer: true,
      },
});
