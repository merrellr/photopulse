// Content script entry on photos.google.com. It only routes messages to the adapter.
// All page access lives in adapters/googlePhotosAdapter.ts.
import { createGooglePhotosAdapter, toAdapterError } from '../adapters/googlePhotosAdapter';
import {
  PHOTOPULSE_MESSAGE_TAG,
  type AdapterRequest,
  type AdapterResponse,
  type AdapterStatusEvent,
  type TaggedRequest,
} from '../shared/messages';

declare global {
  interface Window {
    __photopulseContentLoaded?: boolean;
  }
}

// Guard against double injection (manifest injection plus scripting.executeScript).
if (!window.__photopulseContentLoaded) {
  window.__photopulseContentLoaded = true;
  const adapter = createGooglePhotosAdapter();

  const broadcast = (status: AdapterStatusEvent) => {
    chrome.runtime.sendMessage(status).catch(() => {
      // No extension page is listening right now. That is fine.
    });
  };
  adapter.watchStatus(broadcast);

  async function handle(request: AdapterRequest): Promise<unknown> {
    switch (request.type) {
      case 'SCAN_NEXT_BUCKETS':
        return adapter.scanNextBuckets(request);
      case 'FETCH_ITEM_MEDIA':
        return adapter.fetchItemMedia(request);
      case 'STAGE_OR_TRASH_ITEMS':
        return adapter.stageOrTrashItems(request);
      case 'RESTORE_TRASH_ITEMS':
        return adapter.restoreTrashItems(request);
      case 'RUN_SELECTOR_DIAGNOSTIC':
        return adapter.runSelectorDiagnostic();
      case 'REQUEST_ADAPTER_STATUS': {
        const status = await adapter.getStatus();
        broadcast(status);
        return status;
      }
      case 'CANCEL_ADAPTER_WORK':
        adapter.cancel();
        return { cancelled: true };
    }
  }

  chrome.runtime.onMessage.addListener((message: TaggedRequest, _sender, sendResponse) => {
    if (message?.tag !== PHOTOPULSE_MESSAGE_TAG) return false;
    handle(message.request).then(
      (data) => sendResponse({ ok: true, data } satisfies AdapterResponse<unknown>),
      (err) => sendResponse({ ok: false, error: toAdapterError(err) } satisfies AdapterResponse<unknown>),
    );
    return true; // keep the channel open for the async response
  });
}
