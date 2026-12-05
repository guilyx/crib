import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'happy-dom', // the store reads localStorage / location at import
    include: ['src/**/*.test.ts'],
  },
})
