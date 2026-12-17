import { defineConfig } from 'vitest/config'

export default defineConfig({
  envDir: false,
  test: { include: ['tests/evals/live.ts'], retry: 0 },
})
