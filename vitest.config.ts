import { defineConfig } from 'vitest/config';
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify('test'),
    __COMMIT_SHA__: JSON.stringify('test-commit'),
  },
  test: {
    include: ['tests/**/*.test.{ts,tsx,mjs}'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    maxWorkers: 2,
  },
});
