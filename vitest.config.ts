import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Verification never loads local environment files.
  envDir: false,
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
  },
})
