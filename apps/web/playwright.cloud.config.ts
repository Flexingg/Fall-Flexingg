import { defineConfig, devices } from '@playwright/test';

/**
 * Signed-in flows against the Firebase emulators (Auth + Firestore with Cor925's real security
 * rules). Run with scripts/e2e-cloud.sh, which builds the app for the emulators and starts them.
 */
export default defineConfig({
  testDir: './e2e/cloud',
  timeout: 90_000,
  retries: 0,
  workers: 1,
  use: {
    baseURL: 'http://localhost:4174',
    ...devices['Pixel 7'],
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  webServer: {
    command: 'pnpm vite preview --outDir dist-emu --port 4174 --strictPort',
    port: 4174,
    reuseExistingServer: false,
  },
});
