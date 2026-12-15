import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

// Static site only: photos.productadvisory.co is served as plain files from free static hosting.

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/**
 * Fills in install details at build time, so the pages need no script to show them.
 *
 * Blocks wrapped in <!-- store --> ... <!-- /store --> appear only once webStoreUrl is set
 * in site.config.json. Blocks wrapped in <!-- nostore --> ... <!-- /nostore --> appear
 * only until then. Tokens such as {{PP_VERSION}} are replaced everywhere.
 */
function installDetails(): Plugin {
  return {
    name: 'photopulse-install-details',
    transformIndexHtml(html) {
      const { webStoreUrl } = JSON.parse(readFileSync(here('./site.config.json'), 'utf8')) as { webStoreUrl: string };
      const manifest = JSON.parse(readFileSync(here('../extension/public/manifest.json'), 'utf8')) as {
        version: string;
        minimum_chrome_version: string;
      };
      const zipPath = here('./public/downloads/PhotoPulse.zip');
      const zip = existsSync(zipPath) ? readFileSync(zipPath) : null;
      const live = webStoreUrl.trim() !== '';
      const tokens: Record<string, string> = {
        PP_VERSION: manifest.version,
        PP_MIN_CHROME: manifest.minimum_chrome_version,
        PP_WEB_STORE_URL: webStoreUrl,
        PP_ZIP_SIZE: zip ? `${(zip.length / 1e6).toFixed(1)} MB` : 'not built yet',
        PP_ZIP_SHA256: zip ? createHash('sha256').update(zip).digest('hex') : 'not built yet',
      };
      return html
        .replace(live ? /<!-- nostore -->[\s\S]*?<!-- \/nostore -->/g : /<!-- store -->[\s\S]*?<!-- \/store -->/g, '')
        .replace(/<!-- \/?(no)?store -->/g, '')
        .replace(/\{\{(PP_[A-Z0-9_]+)\}\}/g, (all, key: string) => tokens[key] ?? all);
    },
  };
}

export default defineConfig({
  plugins: [installDetails()],
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: { index: 'index.html', install: 'install.html', sandbox: 'sandbox.html', privacy: 'privacy.html' },
    },
  },
});
