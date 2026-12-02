import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests/production',
  workers: 1,
  timeout: 30000,
  use: { baseURL: 'http://127.0.0.1:4174' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run preview -- --port 4174 --strictPort',
    url: 'http://127.0.0.1:4174',
    reuseExistingServer: false,
  },
});
