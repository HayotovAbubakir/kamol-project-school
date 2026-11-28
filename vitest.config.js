import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    alias: [{ find: /^grammy$/, replacement: 'grammy/web' }],
    testTimeout: 20000,
  },
})
