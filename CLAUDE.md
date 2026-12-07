# PhotoPulse

PhotoPulse (photos.productadvisory.co) helps people reclaim Google Photos storage and reduce visual clutter. It finds duplicates, blurry shots and closed eyes, suggests which photo to keep, builds collages, and moves the rest to Google Photos Trash. All of this runs in the user's own browser, at zero server cost.

This file sets the rules for the codebase. If a request conflicts with a rule here, raise the conflict before writing code. Don't quietly work around a rule.

## Core goals

1. **Reclaim storage and reduce clutter at zero server cost.**
   - There is no backend, database, serverless function, paid API or analytics pipeline that receives user data.
   - Photos, thumbnails, metadata and results never leave the device.
2. **All analysis runs locally in the browser.** That covers:
   - image analysis and duplicate grouping
   - face detection and eye openness checks
   - keeper scoring
   - collage rendering

   Use `@mediapipe/tasks-vision` and HTML5 canvas (`OffscreenCanvas` in workers).
   - Bundle the MediaPipe WASM files and `.task` models inside the extension package. Manifest V3 does not allow remotely hosted code, and the zero server cost rule rules out loading models from a CDN at runtime.
   - Any new dependency must run fully client side and must not call home.
   - The network is locked down in two layers. The extension CSP allows `connect-src` only to `'self'` and `https://*.googleusercontent.com` (Google's thumbnail host). The scoring worker also refuses any fetch that isn't for a bundled file. Keep both: `@mediapipe/tasks-vision` posts usage telemetry to a Google logging endpoint every 60 seconds, and these layers are what stop it.
3. **Desktop Google Chrome comes first.**
   - The product is a Manifest V3 extension, paired with a static landing and sandbox site at photos.productadvisory.co.
   - The site is static files only, on free static hosting.
   - Build and test against current stable desktop Chrome. Other Chromium browsers are a bonus. Firefox, Safari and mobile are out of scope unless a task says otherwise.

## Repository layout

```
packages/
  extension/                         # Manifest V3 Chrome extension (TypeScript, Vite, React)
    public/manifest.json             # permissions, CSP, side panel, content script
    scripts/fetch-models.mjs         # downloads MediaPipe models at build time, checksum pinned
    src/
      adapters/googlePhotosAdapter.ts  # the ONLY file that touches photos.google.com
      adapters/__fixtures__/           # Google Photos HTML for adapter tests
      background/                      # service worker: opens the side panel, nothing else
      content/                         # content script: routes messages to the adapter only
      shared/messages.ts               # message protocol between dashboard and adapter
      config/throttle.ts               # ECO / BALANCED / TURBO settings
      config/sensitivity.ts            # STRICT / BALANCED / RELAXED presets
      core/                            # engine, scan loop, grouping, keeper choice, trash workflow (no DOM)
      workers/                         # image decoding, MediaPipe, scoring, collage rendering
      storage/                         # chrome.storage.local wrappers: settings, session, Trash Log
      ui/                              # dashboard (side panel), tabs, drawers, modals
      ui/copy.ts                       # every user facing string in the extension UI
  site/                              # static landing and sandbox site for photos.productadvisory.co
scripts/check-copy.mjs               # enforces the no dashes rule
```

Code in `core/` and `ui/` talks to Google Photos only through the adapter's interface.

### Message protocol

The dashboard (an extension page) sends typed requests to the content script with `chrome.tabs.sendMessage`. The types are defined in `shared/messages.ts`:

- `SCAN_NEXT_BUCKETS`
- `FETCH_ITEM_MEDIA`
- `STAGE_OR_TRASH_ITEMS`
- `RESTORE_TRASH_ITEMS`
- `REQUEST_ADAPTER_STATUS` and `CANCEL_ADAPTER_WORK` (control messages)

The content script pushes `ADAPTER_STATUS_EVENT` whenever the view, the account or the busy state changes. Every payload is plain JSON.

The adapter identifies the signed in account by a truncated SHA 256 of the email. The raw email is never stored.

## Architecture guardrails

### 1. Google Photos adapter (single file)

All `photos.google.com` work lives in **`packages/extension/src/adapters/googlePhotosAdapter.ts`**: DOM queries, scrolling, selection, reading item IDs and thumbnails, `MutationObserver`s, and trash triggers.

- **Nothing else touches the page.** No other file may query, click, scroll or observe the Google Photos DOM. If you need something new from the page, add a method to the adapter.
- **Typed interface, no DOM types.** The adapter takes and returns plain data. For example:
  - `listVisibleItems()`
  - `scrollToLoadMore()`
  - `selectItems(ids)`
  - `moveToTrash(ids)`
  - `getCurrentViewPosition()`
- **One place for selectors.** Keep every selector and label in one `SELECTORS` constant at the top of the file. When Google changes its UI, that constant is the first thing to update. Prefer stable hooks (ARIA roles and labels, `data-*` attributes, URL patterns) over generated class names.
- **Verify, never guess.** Every action checks its own result. For example, after a trash action, confirm the items left the grid. If an expected element isn't found, return a typed failure. Never click a fallback element.
- **Test against fixtures.** Test the adapter against saved HTML in `adapters/__fixtures__/`, and refresh the fixtures when the live UI changes.

### 2. Heavy work runs in a Web Worker

Image decoding, MediaPipe inference, similarity hashing, scoring and collage rendering all run in Web Workers, so the Google Photos tab and the PhotoPulse UI stay smooth. The main thread only coordinates work and renders UI.

### 3. No dashes in user facing copy

- Never use dash characters (`-`, `–`, `—`) in copy or labels shown to users. That covers buttons, tabs, modals, toasts, tooltips, empty states and the landing site.
- Reword instead: write "auto select", not "auto-select", and use a period or comma where a dash would go.
- This applies to user facing strings only, not code, identifiers, file names or this document.

## Defaults and user preferences

All defaults below apply to a new install and to "reset settings". Persist user choices in `chrome.storage.local`.

### Throttle modes (default `ECO`)

All pacing values live in `packages/extension/src/config/throttle.ts`. No other file may contain a hard coded delay, concurrency level or lookahead count.

| Mode | Lookahead buckets | Pacing |
|---|---|---|
| **`ECO` (default)** | 1 to 2 | Gentle pacing and low worker concurrency, so the PC stays responsive |
| `BALANCED` | 3 to 4 | Moderate pacing |
| `TURBO` | 4 | Higher worker concurrency and shorter delays |

Every mode does the following:

- adds random jitter to page actions
- backs off when the adapter reports errors or slow responses
- pauses page automation while the tab is hidden

### Trash, never permanent delete

- Every removal goes through the adapter's `moveToTrash`, which uses Google Photos' own "Move to trash" action. Google keeps trashed items for 60 days, so the user can restore them.
- Never automate "Delete forever", "Empty trash" or any other permanent delete control. Don't add selectors for them to the adapter.
- Write each trash action to the local Trash Log in `chrome.storage.local`, with the item ID, time and reason. The Trash Log drawer lets the user:
  - review past batches
  - undo a batch, which restores its items from Google Photos Trash through the adapter
  - export the log as JSON or CSV
  - clear old entries

### `CONFIRM` and `AUTO` trash modes

- **`CONFIRM` (default).** The user reviews each group and clicks to send the chosen items to Trash. Nothing is trashed without an explicit click.
- **`AUTO`.** Trashing happens automatically, but **only for items confirmed after AUTO is switched on**. Switching to AUTO never trashes items that were already in the queue, already reviewed, or pending from an earlier session. AUTO always shows a running count and a visible Pause control, and it stops on its own if an adapter call fails.

### Startup resume modal

The scan queue, groups, keeper choices and progress are saved locally in `chrome.storage.local` (the extension has `unlimitedStorage`). Items queued for AUTO trashing are saved back as ready items, so nothing is trashed after a reload without a click. Write them often enough that a closed tab or a crash loses at most one bucket.

When saved progress exists, PhotoPulse shows a clean modal at startup with two choices:

- **Continue Where You Left Off**: restore the saved queue and position.
- **Start Fresh at Current View**: clear the saved queue and begin scanning from the user's current position in Google Photos. Settings and the activity log are kept.

Nothing runs until the user chooses. That includes AUTO mode. If a different Google account is signed in, or the account can't be verified, offer only **Start Fresh at Current View**.

### Sensitivity presets and adaptive tuning

- Presets are `STRICT`, `BALANCED` and `RELAXED`. They live in `config/sensitivity.ts` and set the thresholds for similarity, blur and eye openness.
- **Quiet weight nudging.** When the user overrides a suggested keeper, quietly nudge the scoring weights toward their choice, with no popup. Keep each nudge small and bounded, store the weights locally, and let the user reset them in the Tuning drawer.
- **Apply prompt after an override in `AUTO_SELECT` mode.** After a manual keeper override, show a slim prompt offering to apply the new tuning to the remaining groups.
  - The prompt has a **Don't ask again** option. Choosing it saves `suppressApplyPrompt = true`.
  - Whether or not the prompt is suppressed, the **Tuning** drawer always has a passive apply button that does the same thing.

## Dashboard tabs

There are four top tabs:

- **`Review All`**: every category together.
- **`Review Photos`**: duplicates, near duplicates, blur and closed eyes.
- **`Review Screenshots`**: duplicate and blur cleanup for screenshots. Screenshots are **excluded from automatic deletion by default**. Even in AUTO mode, a screenshot is trashed only when the user explicitly confirms it, unless they change that setting.
- **`Review Videos`**: staged for large and duplicate video cleanup. Ship the tab with a clear placeholder until the feature is built.

## Collages

- **When.** Generate an automatic collage for any cluster of 3 or more similar photos.
- **Face safe cropping.** Cropping uses face safe math: use MediaPipe face boxes so crops never cut through a face, with a sensible center crop when no face is found.
- **Rendering.** Render on canvas in a worker.
- **Saving.** The user can download the collage locally as PNG or JPEG, or copy it to the clipboard, then save or upload it to Google Photos themselves. PhotoPulse never uploads anything.

## Before marking work done

Run `npm run verify` from the repo root. It runs the copy check, the typecheck, the tests and the builds. Then check the list below.

- [ ] No network calls except to the Google Photos page, Google's thumbnail host and bundled extension assets. Models and WASM are bundled. The CSP `connect-src` is unchanged.
- [ ] No Google Photos DOM access outside `googlePhotosAdapter.ts`.
- [ ] Heavy image work runs in a worker. The UI stays responsive in ECO mode.
- [ ] No hard coded delays, concurrency or lookahead counts outside `config/throttle.ts`.
- [ ] Removals go only through `moveToTrash`. Permanent deletion is impossible.
- [ ] CONFIRM requires a click. AUTO affects only newly confirmed items, pauses on demand and stops on errors.
- [ ] Screenshots are never trashed automatically by default.
- [ ] A fresh profile defaults to ECO, CONFIRM and the BALANCED sensitivity preset.
- [ ] Reloading mid run shows the resume modal, and nothing runs until the user chooses.
- [ ] No dash characters in any new user facing string.
- [ ] Tested in current stable desktop Chrome.
