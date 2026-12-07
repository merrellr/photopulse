import { defineConfig } from 'vite';

// Content scripts declared in the manifest cannot be ES modules, so the content
// script (router plus Google Photos adapter) is built separately as a single IIFE.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    target: 'chrome120',
    lib: {
      entry: 'src/content/index.ts',
      formats: ['iife'],
      name: 'PhotoPulseContent',
      fileName: () => 'content.js',
    },
  },
});
