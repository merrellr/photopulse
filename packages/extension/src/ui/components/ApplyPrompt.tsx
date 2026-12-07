import { COPY } from '../copy';
import { useEngine } from '../engineContext';

/** Slim prompt shown after a manual keeper override in Auto Select mode. */
export function ApplyPrompt() {
  const { engine, state } = useEngine();
  if (!state.showApplyPrompt || state.settings.suppressApplyPrompt) return null;
  return (
    <div className="pp-banner pp-slim" role="status">
      <span>{COPY.applyPrompt.text}</span>
      <button className="pp-btn pp-primary pp-small" onClick={() => engine.applyTuningToRemaining()}>
        {COPY.applyPrompt.apply}
      </button>
      <button className="pp-btn pp-small" onClick={() => engine.dismissApplyPrompt(false)}>
        {COPY.applyPrompt.notNow}
      </button>
      <button className="pp-link" onClick={() => engine.dismissApplyPrompt(true)}>
        {COPY.applyPrompt.dontAsk}
      </button>
    </div>
  );
}
