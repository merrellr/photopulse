import { useEffect } from 'react';
import { COPY } from '../copy';
import { useEngine } from '../engineContext';
import { formatWhen } from '../format';

export function StartupModal() {
  const { engine, state } = useEngine();
  const prompt = state.startup;

  // Keep checking for the Google Photos tab while the modal waits.
  useEffect(() => {
    if (prompt?.reason !== 'NO_PHOTOS_TAB') return;
    const timer = setInterval(() => void engine.refreshAdapter(), 3000);
    return () => clearInterval(timer);
  }, [engine, prompt?.reason]);

  if (!prompt) return null;
  const s = prompt.session;
  const canAct = prompt.reason !== 'NO_PHOTOS_TAB';
  return (
    <div className="pp-overlay" role="presentation">
      <div className="pp-modal" role="dialog" aria-modal="true" aria-labelledby="pp-startup-title">
        <h2 id="pp-startup-title">{COPY.startup.title}</h2>
        <p>{COPY.startup.body}</p>
        <p className="pp-subtle">{COPY.startup.savedSummary(s.stats.scanned, s.groups.length, s.readyForTrash.length)}</p>
        <p className="pp-subtle">{COPY.startup.lastActive(formatWhen(s.updatedAt))}</p>
        <p className={prompt.reason === 'SAME_ACCOUNT' ? 'pp-subtle' : 'pp-warn'}>{COPY.startup.reason[prompt.reason]}</p>
        <div className="pp-modal-actions">
          {prompt.options.includes('CONTINUE') && (
            <button className="pp-btn pp-primary" onClick={() => void engine.chooseStartup('CONTINUE')}>
              {COPY.startup.continue}
            </button>
          )}
          <button
            className={`pp-btn ${prompt.options.includes('CONTINUE') ? '' : 'pp-primary'}`}
            disabled={!canAct}
            onClick={() => void engine.chooseStartup('START_FRESH')}
          >
            {COPY.startup.startFresh}
          </button>
        </div>
      </div>
    </div>
  );
}
