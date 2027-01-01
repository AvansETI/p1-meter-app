import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify('test'),
  },
  test: {
    name: 'web',
    environment: 'jsdom',
    // Every file still gets its own jsdom and module graph, but compiled dependencies are reused
    // per worker. This halves the run time; a cold first render no longer outlasts a findBy (#157).
    pool: 'vmThreads',
    // Recycle a worker before the module graphs it keeps add up (the known leak of vm pools).
    vmMemoryLimit: '1GB',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
});
