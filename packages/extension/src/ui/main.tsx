import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createChromeAdapterClient } from '../core/adapterClient';
import { chromeReminderScheduler } from '../reminders/reminders';
import { PhotoPulseEngine } from '../core/engine';
import { chromeLocalStore } from '../storage/kv';
import { createScoringClient } from '../workers/scoringClient';
import { App } from './App';
import { EngineContext } from './engineContext';
import './styles.css';

const engine = new PhotoPulseEngine({
  store: chromeLocalStore(),
  adapter: createChromeAdapterClient(),
  // Workers are created lazily, only after the startup question is answered and a scan starts.
  createScoring: (concurrency) => createScoringClient(concurrency),
  reminders: chromeReminderScheduler(),
  // Fallback when the content script could not read a thumbnail: the extension page
  // fetches it from Google's image host using its host permission. No other network use.
  fetchImage: async (url) => {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.blob();
  },
});
void engine.init();
window.addEventListener('pagehide', () => engine.dispose());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <EngineContext.Provider value={engine}>
      <App />
    </EngineContext.Provider>
  </StrictMode>,
);
