import { COPY } from '../copy';
import { useEngine } from '../engineContext';

export function TrashBar() {
  const { engine, state } = useEngine();
  const ready = state.readyForTrash.length;
  const auto = state.autoQueue.length;
  if (!ready && !auto && !state.trashInFlight) return null;
  return (
    <footer className="pp-trashbar">
      <div>
        {ready > 0 && <strong>{COPY.trashBar.ready(ready)}</strong>}
        {auto > 0 && <span className="pp-subtle">{COPY.trashBar.autoPending(auto)}</span>}
        <p className="pp-subtle">{COPY.trashBar.safety}</p>
      </div>
      <button
        className="pp-btn pp-primary"
        disabled={!ready || state.trashInFlight || state.phase === 'PAUSED' || state.phase === 'AWAITING_STARTUP'}
        onClick={() => void engine.moveReadyToTrash()}
      >
        {state.trashInFlight ? COPY.trashBar.working : COPY.trashBar.move}
      </button>
    </footer>
  );
}
