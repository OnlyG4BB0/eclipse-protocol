import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  root: '.',
  publicDir: 'public',
  server: {
    port: 5173,
    open: false,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      // Two pages: the game stays the root index.html (Capacitor APK + invite links depend on it),
      // the presentation website is emitted as presentazione/index.html.
      input: {
        index: fileURLToPath(new URL('./index.html', import.meta.url)),
        presentazione: fileURLToPath(new URL('./presentazione/index.html', import.meta.url)),
      },
      output: {
        manualChunks: {
          phaser: ['phaser'],
          peerjs: ['peerjs'],
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
