// Downloads the MediaPipe model files into public/models at build time and verifies
// their checksums. Models are then bundled inside the extension and loaded with
// chrome.runtime.getURL, so nothing is downloaded when a user runs PhotoPulse.
//   node scripts/fetch-models.mjs          download any missing or mismatched model
//   node scripts/fetch-models.mjs --check  same, used by the build script
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MODELS = [
  {
    file: 'face_landmarker.task',
    url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
    sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
  },
];

const modelsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'models');
mkdirSync(modelsDir, { recursive: true });

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

for (const model of MODELS) {
  const target = join(modelsDir, model.file);
  if (existsSync(target) && sha256(readFileSync(target)) === model.sha256) {
    console.log(`model ok: ${model.file}`);
    continue;
  }
  console.log(`downloading ${model.file}`);
  const res = await fetch(model.url);
  if (!res.ok) throw new Error(`Failed to download ${model.file}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const actual = sha256(buf);
  if (actual !== model.sha256) throw new Error(`Checksum mismatch for ${model.file}: ${actual}`);
  writeFileSync(target, buf);
  console.log(`model saved: ${model.file}`);
}
