import type { KeeperWeights } from '../../config/sensitivity';
import { COPY } from '../copy';
import { useEngine } from '../engineContext';

export function TuningDrawer(props: { onClose: () => void }) {
  const { engine, state } = useEngine();
  const { weights, suppressApplyPrompt, autoTrashScreenshots } = state.settings;
  const keys = Object.keys(weights) as (keyof KeeperWeights)[];
  return (
    <aside className="pp-drawer" role="dialog" aria-label={COPY.tuning.title}>
      <header className="pp-drawer-head">
        <h2>{COPY.tuning.title}</h2>
        <button className="pp-link" onClick={props.onClose}>
          {COPY.tuning.close}
        </button>
      </header>
      <p className="pp-subtle">{COPY.tuning.body}</p>
      <ul className="pp-weights">
        {keys.map((k) => (
          <li key={k}>
            <span>{COPY.tuning.weight[k]}</span>
            <meter min={0} max={1} value={weights[k]} />
            <span className="pp-subtle">{Math.round(weights[k] * 100)}%</span>
          </li>
        ))}
      </ul>
      {/* Passive apply button: always available, even when the prompt is turned off. */}
      <button className="pp-btn pp-primary" onClick={() => engine.applyTuningToRemaining()}>
        {COPY.tuning.apply}
      </button>
      <button className="pp-btn" onClick={() => engine.resetTuning()}>
        {COPY.tuning.reset}
      </button>
      {suppressApplyPrompt && (
        <p className="pp-subtle">
          {COPY.tuning.promptOff}{' '}
          <button className="pp-link" onClick={() => void engine.updateSettings({ suppressApplyPrompt: false })}>
            {COPY.tuning.promptOn}
          </button>
        </p>
      )}
      <label className="pp-check">
        <input
          type="checkbox"
          checked={autoTrashScreenshots}
          onChange={(e) => void engine.updateSettings({ autoTrashScreenshots: e.target.checked })}
        />
        {COPY.tuning.screenshots}
      </label>
    </aside>
  );
}
