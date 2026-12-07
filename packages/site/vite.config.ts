import { defineConfig } from 'vite';

// Static site only: photos.productadvisory.co is served as plain files from free static hosting.
export default defineConfig({
  build: {
    outDir: 'dist',
    rollupOptions: { input: { index: 'index.html', sandbox: 'sandbox.html', privacy: 'privacy.html' } },
  },
});
