import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@data': fileURLToPath(new URL('./data', import.meta.url)),
    },
  },
  build: {
    target: 'es2022',
    // Libraries change far less often than the game, so returning players keep them cached
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]three/ },
            { name: 'libraries', test: /node_modules/ },
            { name: 'content', test: /[\\/]data[\\/].*\.json/ },
          ],
        },
      },
    },
    chunkSizeWarningLimit: 800,
  },
  // Some tests fly dozens of battles, which takes a while on a busy machine
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 30000 },
});
