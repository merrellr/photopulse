# PhotoPulse

PhotoPulse (photos.productadvisory.co) is private cleanup for Google Photos. It finds duplicates, blurry shots and closed eyes, suggests keepers, and moves the rest to Google Photos Trash. Everything runs in the browser, at zero server cost.

The project rules are in [CLAUDE.md](CLAUDE.md).

## Setup

```bash
npm install
```

```bash
npm run verify
```

`verify` runs the no dashes copy check, the TypeScript typecheck, the unit tests and both builds. The extension build downloads the MediaPipe face model once, checksum pinned, into `packages/extension/public/models/`.

## Load the extension in Chrome

1. Run `npm run build`.
2. Open `chrome://extensions` and turn on Developer mode.
3. Click **Load unpacked** and choose `packages/extension/dist`.
4. Open photos.google.com, then click the PhotoPulse toolbar button to open the side panel.

## Packages

- `packages/extension`: Manifest V3 extension (TypeScript, Vite, React). The dashboard runs in the side panel, and scoring runs in Web Workers.
- `packages/site`: static landing, sandbox and privacy pages. Run `npm run dev -w @photopulse/site` for a local preview.
