// Packages the built extension (packages/extension/dist) into two zips. Runs before the
// site build, after the extension build.
//
//   packages/site/public/downloads/PhotoPulse.zip   early access download. Keeps the
//     manifest "key" when one is pinned, so every install shares the store item's ID.
//   packages/extension/release/PhotoPulse_store.zip  upload for the Chrome Web Store.
//     Same files with "key" removed from the manifest, because the store item already
//     owns that key and the upload should not carry one.
//
// The zip holds the extension files at its root, with no wrapper folder. That way both
// Windows "Extract All" and a double click on a Mac produce one "PhotoPulse" folder
// with manifest.json directly inside, which is the folder Chrome's Load unpacked wants.
//
// Uses only Node built ins, so free static hosts can run the build. Entries get a fixed
// timestamp and sorted order, so the same extension build always gives the same zip.
//
// Run: node scripts/package-extension.mjs
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const SOURCE = join(ROOT, 'packages/extension/dist');
export const ZIP_PATH = join(ROOT, 'packages/site/public/downloads/PhotoPulse.zip');
export const STORE_ZIP_PATH = join(ROOT, 'packages/extension/release/PhotoPulse_store.zip');

// 2026-01-01 00:00 in MS-DOS date and time format.
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

function listFiles(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) listFiles(full, out);
    else out.push(full);
  }
  return out;
}

/** entries: [{ path, data }] with forward slash paths relative to the zip root. */
function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.path, 'utf8');
    const data = entry.data;
    const deflated = deflateRawSync(data, { level: 9 });
    const stored = deflated.length >= data.length;
    const body = stored ? data : deflated;
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF 8 names
    local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4); // made by: Unix, spec 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(stored ? 0 : 8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38); // regular file, rw r r
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    offset += local.length + name.length + body.length;
  }
  const centralDir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralDir, end]);
}

function main() {
  const manifestPath = join(SOURCE, 'manifest.json');
  if (!existsSync(manifestPath)) {
    console.error('package-extension: packages/extension/dist is missing. Run "npm run build" from the repo root.');
    process.exit(1);
  }
  const files = listFiles(SOURCE);
  if (!files.some((f) => f.endsWith('.task'))) {
    console.error('package-extension: the face model is missing from the extension build. Run the extension build first.');
    process.exit(1);
  }
  const entries = files.map((file) => ({ path: relative(SOURCE, file).split(sep).join('/'), data: readFileSync(file) }));
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

  const zip = buildZip(entries);
  mkdirSync(dirname(ZIP_PATH), { recursive: true });
  writeFileSync(ZIP_PATH, zip);
  const sha = createHash('sha256').update(zip).digest('hex');
  const pinned = manifest.key ? 'ID pinned' : 'ID not pinned';
  console.log(`package-extension: PhotoPulse ${manifest.version}, ${files.length} files, ${(zip.length / 1e6).toFixed(1)} MB, ${pinned}, sha256 ${sha}`);

  const { key: _key, ...storeManifest } = manifest;
  const storeEntries = entries.map((e) =>
    e.path === 'manifest.json' ? { ...e, data: Buffer.from(JSON.stringify(storeManifest, null, 2) + '\n') } : e,
  );
  mkdirSync(dirname(STORE_ZIP_PATH), { recursive: true });
  writeFileSync(STORE_ZIP_PATH, buildZip(storeEntries));
  console.log(`package-extension: store upload written to ${relative(ROOT, STORE_ZIP_PATH)} (no key field)`);
}

main();
