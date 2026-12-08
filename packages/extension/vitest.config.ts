import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    environmentOptions: { jsdom: { url: 'https://photos.google.com/' } },
    include: ['src/**/*.test.ts'],
  },
});
