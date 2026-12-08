// Extension page side of the message protocol. Finds the Google Photos tab and sends
// typed requests to the content script. It never touches the Google Photos DOM.
import {
  PHOTOPULSE_MESSAGE_TAG,
  isAdapterStatusEvent,
  type AdapterRequest,
  type AdapterResponse,
  type AdapterResultMap,
  type AdapterStatusEvent,
  type TaggedRequest,
} from '../shared/messages';
import type { AdapterError } from '../shared/types';

export class AdapterCallError extends Error {
  constructor(readonly error: AdapterError) {
    super(error.code);
  }
}

export interface AdapterClient {
  send<T extends AdapterRequest>(request: T): Promise<AdapterResultMap[T['type']]>;
  onStatus(listener: (status: AdapterStatusEvent) => void): () => void;
}

const PHOTOS_URL = 'https://photos.google.com/*';

async function findPhotosTab(): Promise<chrome.tabs.Tab | null> {
  const [activeInWindow] = await chrome.tabs.query({ active: true, currentWindow: true, url: PHOTOS_URL });
  if (activeInWindow) return activeInWindow;
  const [any] = await chrome.tabs.query({ url: PHOTOS_URL });
  return any ?? null;
}

export function createChromeAdapterClient(): AdapterClient {
  async function sendOnce(tabId: number, request: AdapterRequest) {
    const message: TaggedRequest = { tag: PHOTOPULSE_MESSAGE_TAG, request };
    return (await chrome.tabs.sendMessage(tabId, message)) as AdapterResponse<unknown> | undefined;
  }

  return {
    async send(request) {
      const tab = await findPhotosTab();
      if (!tab?.id) throw new AdapterCallError({ code: 'NO_PHOTOS_TAB' });
      let response: AdapterResponse<unknown> | undefined;
      try {
        response = await sendOnce(tab.id, request);
      } catch {
        // Tabs opened before install have no content script yet. Inject it once and retry.
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
        response = await sendOnce(tab.id, request);
      }
      if (!response) throw new AdapterCallError({ code: 'UNKNOWN', detail: 'no response' });
      if (!response.ok) throw new AdapterCallError(response.error);
      return response.data as never;
    },
    onStatus(listener) {
      const handler = (msg: unknown) => {
        if (isAdapterStatusEvent(msg)) listener(msg);
      };
      chrome.runtime.onMessage.addListener(handler);
      return () => chrome.runtime.onMessage.removeListener(handler);
    },
  };
}
