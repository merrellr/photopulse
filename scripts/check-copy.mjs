// Enforces the CLAUDE.md rule: no hyphen, en dash or em dash characters in user facing copy.
// Checks:
//   1. every string literal in packages/extension/src/ui/copy.ts and packages/site/src/installCopy.ts
//   2. JSX text and user facing attributes (title, alt, aria-label, placeholder) in .tsx files
//   3. user facing manifest fields
//   4. <title> of extension HTML pages
//   5. visible text and user facing attributes in packages/site HTML
// Run: node scripts/check-copy.mjs
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const DASH = /[-‐‑‒–—―−]/;
const problems = [];

const report = (file, text, where) =>
  problems.push(`${relative(ROOT, file)}${where ? ` (${where})` : ''}: ${JSON.stringify(text.trim().slice(0, 120))}`);

function walk(dir, ext, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, ext, out);
    else if (full.endsWith(ext)) out.push(full);
  }
  return out;
}

/** Yields string literal contents from JS or TS source, skipping comments. */
function* stringLiterals(src) {
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];
    if (c === '/' && next === '/') {
      i = src.indexOf('\n', i);
      if (i < 0) return;
    } else if (c === '/' && next === '*') {
      i = src.indexOf('*/', i + 2) + 2;
      if (i < 2) return;
    } else if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      let text = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\') {
          text += src[j + 1];
          j += 2;
          continue;
        }
        if (c === '`' && src[j] === '$' && src[j + 1] === '{') {
          // Skip template expressions: they hold code, not copy.
          let depth = 1;
          j += 2;
          while (j < src.length && depth > 0) {
            if (src[j] === '{') depth++;
            else if (src[j] === '}') depth--;
            j++;
          }
          text += ' ';
          continue;
        }
        text += src[j];
        j++;
      }
      yield text;
      i = j + 1;
    } else {
      i++;
    }
  }
}

// 1. copy files
for (const copyFile of [
  join(ROOT, 'packages/extension/src/ui/copy.ts'),
  join(ROOT, 'packages/site/src/installCopy.ts'),
]) {
  for (const s of stringLiterals(readFileSync(copyFile, 'utf8'))) {
    // Type only imports name module paths, not copy.
    if (s.startsWith('.') || s.startsWith('@')) continue;
    if (DASH.test(s)) report(copyFile, s);
  }
}

// 2. JSX text and user facing attributes
const USER_ATTRS = /\b(title|alt|aria-label|placeholder|label)=("([^"]*)"|'([^']*)')/g;
for (const file of walk(join(ROOT, 'packages/extension/src'), '.tsx')) {
  const src = readFileSync(file, 'utf8').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
  // JSX text sits between a tag or expression end (> or }) and the next tag or expression (< or {).
  for (const m of src.matchAll(/[>}]([^<>{}]+)[<{]/g)) {
    const text = m[1];
    // Skip code that happens to sit between braces or angle brackets.
    if (!text.trim() || /=>|\bconst\b|\breturn\b|\belse\b|[;()=,[\]]|&&|\|\||\?/.test(text)) continue;
    if (DASH.test(text)) report(file, text, 'JSX text');
  }
  for (const m of src.matchAll(USER_ATTRS)) {
    const text = m[3] ?? m[4] ?? '';
    if (DASH.test(text)) report(file, text, `${m[1]} attribute`);
  }
}

// 3. manifest fields people see
const manifestFile = join(ROOT, 'packages/extension/public/manifest.json');
const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
for (const [key, value] of Object.entries({
  name: manifest.name,
  short_name: manifest.short_name,
  description: manifest.description,
  'action.default_title': manifest.action?.default_title,
})) {
  if (value && DASH.test(value)) report(manifestFile, value, key);
}

// 4 and 5. HTML pages
function checkHtml(file, visibleText) {
  const html = readFileSync(file, 'utf8');
  const title = html.match(/<title>([^<]*)<\/title>/i)?.[1] ?? '';
  if (DASH.test(title)) report(file, title, 'title');
  if (!visibleText) return;
  const body = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, '');
  for (const m of body.matchAll(/>([^<>]+)</g)) if (DASH.test(m[1])) report(file, m[1], 'text');
  for (const m of body.matchAll(/\b(title|alt|aria-label|placeholder)="([^"]*)"/g)) {
    if (DASH.test(m[2])) report(file, m[2], `${m[1]} attribute`);
  }
  for (const m of html.matchAll(/<meta\s+(?:name|property)="(description|og:title|og:description)"\s+content="([^"]*)"/g)) {
    if (DASH.test(m[2])) report(file, m[2], m[1]);
  }
}
for (const file of walk(join(ROOT, 'packages/extension'), '.html')) checkHtml(file, true);
for (const file of walk(join(ROOT, 'packages/site'), '.html')) checkHtml(file, true);

if (problems.length) {
  console.error(`No dashes rule: ${problems.length} problem(s) in user facing copy`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log('No dashes rule: user facing copy is clean');
