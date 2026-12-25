import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    testTimeout: 15000,
    hookTimeout: 15000,
    env: {
      NODE_ENV: 'test',
      REDIS_URL: '',
      GROQ_API_KEY: '',
      COMMENTARY_GROQ_API_KEY: '',
      GEMINI_API_KEY: '',
    },
  },
});
