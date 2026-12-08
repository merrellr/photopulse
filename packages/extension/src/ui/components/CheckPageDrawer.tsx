import { useState } from 'react';
import type { DiagnosticStatus } from '../../shared/messages';
import { COPY } from '../copy';
import { useEngine } from '../engineContext';
import { formatWhen, safeText } from '../format';

const STATUS_TONE: Record<DiagnosticStatus, string> = {
  FOUND: 'is-good',
  FALLBACK: 'is-ok',
  MISSING: 'is-bad',
  EXPECTED_HIDDEN: 'is-neutral',
  NOT_IN_VIEW: 'is-neutral',
  INFO: 'is-neutral',
};

/** Read only page check for tuning selectors on live Google Photos. */
export function CheckPageDrawer(props: { onClose: () => void }) {
  const { engine, state } = useEngine();
  const { running, report, error } = state.diagnostic;
  const [copyNote, setCopyNote] = useState<string | null>(null);

  const copyReport = async () => {
    if (!report) return;
    try {
      // The full report, including raw selectors, goes to the clipboard for tuning.
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      setCopyNote(COPY.diagnostic.copied);
    } catch {
      setCopyNote(COPY.diagnostic.copyFailed);
    }
  };

  return (
    <aside className="pp-drawer" role="dialog" aria-label={COPY.diagnostic.title}>
      <header className="pp-drawer-head">
        <h2>{COPY.diagnostic.title}</h2>
        <button className="pp-link" onClick={props.onClose}>
          {COPY.diagnostic.close}
        </button>
      </header>
      <p className="pp-subtle">{COPY.diagnostic.body}</p>

      <label className="pp-check">
        <input
          type="checkbox"
          checked={state.settings.safeTestMode}
          onChange={(e) => void engine.updateSettings({ safeTestMode: e.target.checked })}
        />
        {COPY.diagnostic.safeMode}
      </label>
      <p className="pp-subtle">{COPY.diagnostic.safeModeHint}</p>

      <div className="pp-controls-row">
        <button className="pp-btn pp-primary" disabled={running} onClick={() => void engine.runDiagnostic()}>
          {running ? COPY.diagnostic.running : COPY.diagnostic.run}
        </button>
        <button className="pp-btn" disabled={!report} onClick={() => void copyReport()}>
          {COPY.diagnostic.copyReport}
        </button>
        {copyNote && <span className="pp-subtle">{copyNote}</span>}
      </div>

      {error && <p className="pp-warn">{error === 'NO_PHOTOS_TAB' ? COPY.diagnostic.noTab : COPY.halt.reason[error]}</p>}

      {report && (
        <>
          <div className={`pp-banner ${report.verdict === 'READY' ? '' : 'pp-banner-warn'}`} role="status">
            <strong>{COPY.diagnostic.verdict[report.verdict]}</strong>
            <span className="pp-subtle">{COPY.diagnostic.lastRun(formatWhen(report.at))}</span>
          </div>
          {report.selectionActive && <p className="pp-subtle">{COPY.diagnostic.selectionActive}</p>}
          <ul className="pp-diag">
            {report.checks.map((c) => (
              <li key={c.key} className="pp-diag-row">
                <span>{COPY.diagnostic.check[c.key]}</span>
                <span className={`pp-pill ${STATUS_TONE[c.status]}`}>{COPY.diagnostic.status[c.status]}</span>
                <span className="pp-subtle">{COPY.diagnostic.count(c.count)}</span>
                {c.samples.length > 0 && <span className="pp-subtle pp-diag-samples">{safeText(c.samples.join(' · '))}</span>}
              </li>
            ))}
          </ul>
          <p className="pp-subtle">{COPY.diagnostic.tip}</p>
        </>
      )}
    </aside>
  );
}
