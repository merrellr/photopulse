import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

// MediaPipe loads its WASM runtime at runtime from a base URL. We copy the ES module
// variant into the extension package so it is served from chrome.runtime.getURL and
// nothing is fetched from a CDN (Manifest V3 forbids remotely hosted code).
const MEDIAPIPE_WASM_FILES = ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm'];

function bundleMediaPipeWasm(): Plugin {
  const require = createRequire(import.meta.url);
  // The package does not export package.json, so resolve its main entry and use its folder.
  const wasmDir = join(dirname(require.resolve('@mediapipe/tasks-vision')), 'wasm');
  return {
    name: 'photopulse-bundle-mediapipe-wasm',
    generateBundle() {
      for (const file of MEDIAPIPE_WASM_FILES) {
        this.emitFile({ type: 'asset', fileName: `mediapipe/wasm/${file}`, source: readFileSync(join(wasmDir, file)) });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), bundleMediaPipeWasm()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome120',
    rollupOptions: {
      input: {
        dashboard: 'dashboard.html',
        background: 'src/background/index.ts',
      },
      output: {
        entryFileNames: (chunk) => (chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
  worker: { format: 'es' },
});
