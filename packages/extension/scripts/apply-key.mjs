// Pins the extension ID for unpacked (early access) installs.
//
// Chrome derives an unpacked extension's ID from its folder path, unless manifest.json
// has a "key" (a base64 public key). With a key, every early access install gets the
// same ID as the Chrome Web Store item, so settings and the Trash Log carry over when
// someone moves from the download to the store version, or moves the folder.
//
// The key lives in extension-key.json, not public/manifest.json, so the store upload
// can be built without it (see scripts/package-extension.mjs at the repo root).
// The public key is not a secret. Never commit a private key (.pem).
//
// Run after the Vite builds: node scripts/apply-key.mjs
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

/** Chrome's extension ID: SHA 256 of the DER public key, first 32 hex digits mapped 0..f to a..p. */
export function extensionIdFromKey(publicKey) {
  const der = Buffer.from(publicKey.replace(/\s+/g, ''), 'base64');
  const hex = createHash('sha256').update(der).digest('hex').slice(0, 32);
  return [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

function main() {
  const { publicKey, extensionId } = JSON.parse(readFileSync(here('../extension-key.json'), 'utf8'));
  const key = (publicKey ?? '').replace(/\s+/g, '');
  if (!key) {
    console.log('apply-key: extension ID not pinned yet (extension-key.json has no publicKey).');
    return;
  }
  const id = extensionIdFromKey(key);
  if (extensionId && extensionId !== id) {
    console.error(`apply-key: publicKey gives ID ${id}, but extension-key.json expects ${extensionId}. Check the pasted key.`);
    process.exit(1);
  }
  const manifestPath = here('../dist/manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  writeFileSync(manifestPath, JSON.stringify({ ...manifest, key }, null, 2) + '\n');
  console.log(`apply-key: extension ID pinned to ${id}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
