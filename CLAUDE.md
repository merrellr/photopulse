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
    extension-key.json               # public key that pins the extension ID (empty until set)
    scripts/fetch-models.mjs         # downloads MediaPipe models at build time, checksum pinned
    scripts/apply-key.mjs            # adds the pinned key to the built manifest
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
    install.html                     # install guide: download, Load unpacked, first scan, troubleshooting
    site.config.json                 # webStoreUrl: empty until PhotoPulse is on the Chrome Web Store
    src/installCopy.ts               # every user facing string in the guide's script
    public/guide/                    # PhotoPulse panel screenshots used by the guide
scripts/check-copy.mjs               # enforces the no dashes rule
scripts/package-extension.mjs        # zips the build: early access download and Chrome Web Store upload
.github/workflows/site.yml           # runs verify on every push, deploys the site to GitHub Pages from main
```

Code in `core/` and `ui/` talks to Google Photos only through the adapter's interface.

### Message protocol

The dashboard (an extension page) sends typed requests to the content script with `chrome.tabs.sendMessage`. The types are defined in `shared/messages.ts`:

- `SCAN_NEXT_BUCKETS`
- `FETCH_ITEM_MEDIA`
- `STAGE_OR_TRASH_ITEMS`
- `RESTORE_TRASH_ITEMS`
- `RUN_SELECTOR_DIAGNOSTIC` (read only page check)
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
- **Fallback candidates.** Each entry in `SELECTORS.candidates` is an ordered list. Index 0 is the primary selector, and the first candidate that matches wins. A destructive control (Move to trash, Restore) is only used when its own label exactly matches `SELECTORS.actionLabels`. A fallback can widen the search, but it can never change what gets clicked.
- **Read only diagnostic.** `runSelectorDiagnostic()` (`RUN_SELECTOR_DIAGNOSTIC`) reports which candidate matched for the grid tiles, IDs, dates, checkboxes, account badge, Trash and Restore buttons and more. It must never click, scroll, fetch or change the page, and a test enforces this. Use the dashboard's **Check Page Connection** panel and its **Copy Report** button to tune selectors on the live site.
- **Safe test mode.** When `safeTestMode` is on, the engine refuses every trash and restore action, while scanning and the diagnostic still work. Use it for any testing against a real library.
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
  - clear entries

### Trash Log retention and reminders

- **Retention.** Trash Log entries are kept for **60 days by default**, the same time Google keeps items in Trash. A **Use manual retention** toggle offers 30, 90, 180 or 365 days, or keeping entries until cleared. Retention runs when the dashboard opens, after each Trash Log change, and on a daily `chrome.alarms` timer in the service worker.
- **60 day Trash reminders** (off by default). They use `chrome.alarms` and `chrome.notifications`, with one alarm per batch that still has restorable items. Each alarm fires a chosen number of days (1, 3, 7 or 14) before the 60 day mark. Clicking the notification opens Google Photos Trash.
- **Calendar and email.** Each batch offers **Download Calendar Reminder**, a local `.ics` file built in `reminders/reminders.ts`, and **Send Reminder Email Draft**, a `mailto:` draft that mentions productadvisory.co. Neither uses a server.
- Text in notifications, `.ics` files and email drafts is user facing, so it comes from `ui/copy.ts` and must contain no dashes.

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

- **When.** Generate an automatic collage for any cluster of 3 or more similar photos. Group cards show **Open Collage Studio**, and the drawer opens with that group.
- **Layouts.** `Burst Grid`, `Hero Spotlight`, `Moment Strip` and `Story Mosaic` (see `collage/layouts.ts`). A layout is picked automatically by photo count, and the keeper photo leads.
- **Face safe cropping.** `collage/crop.ts` uses MediaPipe face boxes to keep every face whole and centered. When all faces can't fit, it keeps the largest face whole. With no faces, it uses a center crop with a slight upward bias.
- **Rendering.** Render on `OffscreenCanvas` in `workers/collage.worker.ts`. The live preview renders at reduced scale, and export renders at full size.
- **Saving.** The user can download the collage locally as PNG or JPEG, or copy it to the clipboard (always as PNG), then save or upload it to Google Photos themselves. Border and date toggles are available. PhotoPulse never uploads anything.

## Install guide

`packages/site/install.html` teaches people to install and first use PhotoPulse.

- **Early access download.** The site build runs `scripts/package-extension.mjs` first. It zips `packages/extension/dist` into `PhotoPulse.zip` with the files at the root, so unzipping gives one folder with `manifest.json` directly inside. The zip is generated and gitignored. The guide shows its version, size and SHA 256, filled in at build time.
- **Chrome Web Store switch.** When `webStoreUrl` in `site.config.json` is set, the build shows blocks wrapped in `<!-- store -->` and hides blocks wrapped in `<!-- nostore -->`. This switches the guide and the home page button from the download to the store.
- **Keep it in sync.** The guide quotes extension labels such as Check Page Connection, Safe test mode, the diagnostic verdicts and panel messages. When one of those changes in `ui/copy.ts`, update the guide and retake the screenshots in `public/guide/`. Chrome's own labels (Developer mode, Load unpacked, Details, Remove) were checked against Chrome 158.

## Extension ID and releases

- **Distribution.** PhotoPulse is distributed as a free download from the site and installed with Load unpacked. There is no Chrome Web Store listing (zero budget). Don't add store only steps to the guide unless `webStoreUrl` is set.
- **Pinned ID.** The ID is pinned to `oaboanoflkoobigbheognaleokfnimkd` by our own public key in `packages/extension/extension-key.json`. `chrome.storage.local` (settings, progress, Trash Log) belongs to the ID, so a pinned ID keeps user data across updates and folder moves. `scripts/apply-key.mjs` adds the key to the built manifest and fails the build if `extensionId` doesn't match. Never change the key: every existing install would start empty.
- **Private key.** The matching private key is held by the owner outside the repo. It isn't needed to build or distribute PhotoPulse, only to try keeping this ID if PhotoPulse is ever listed on the Chrome Web Store. `*.pem` is gitignored. Never commit a private key.
- **Store upload (only if a listing is ever made).** `scripts/package-extension.mjs` also writes `packages/extension/release/PhotoPulse_store.zip` with `key` removed from the manifest.
- **Releases.** Bump `version` in `public/manifest.json` for every release, so Chrome and the install guide show the new number.

## Deploying the site

`.github/workflows/site.yml` runs `npm run verify` on every push and pull request, and deploys `packages/site/dist` to GitHub Pages from `main`. `packages/site/public/CNAME` sets the custom domain. GitHub Pages hosting is free for this public repo, in line with the zero server cost rule.

## Before marking work done

Run `npm run verify` from the repo root. It runs the copy check, the typecheck, the tests and the builds. Then check the list below.

- [ ] No network calls except to the Google Photos page, Google's thumbnail host and bundled extension assets. Models and WASM are bundled. The CSP `connect-src` is unchanged.
- [ ] No Google Photos DOM access outside `googlePhotosAdapter.ts`.
- [ ] `runSelectorDiagnostic()` is still read only, and its test passes.
- [ ] Safe test mode still blocks every trash and restore action.
- [ ] Heavy image work runs in a worker. The UI stays responsive in ECO mode.
- [ ] No hard coded delays, concurrency or lookahead counts outside `config/throttle.ts`.
- [ ] Removals go only through `moveToTrash`. Permanent deletion is impossible.
- [ ] CONFIRM requires a click. AUTO affects only newly confirmed items, pauses on demand and stops on errors.
- [ ] Screenshots are never trashed automatically by default.
- [ ] A fresh profile defaults to ECO, CONFIRM and the BALANCED sensitivity preset.
- [ ] Reloading mid run shows the resume modal, and nothing runs until the user chooses.
- [ ] No dash characters in any new user facing string.
- [ ] If UI labels changed, the install guide and its screenshots still match.
- [ ] Tested in current stable desktop Chrome.
