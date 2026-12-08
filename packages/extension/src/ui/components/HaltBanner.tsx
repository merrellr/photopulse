import { COPY } from '../copy';
import { useEngine } from '../engineContext';

export function HaltBanner() {
  const { state } = useEngine();
  if (state.settings.safeTestMode) {
    return (
      <div className="pp-banner" role="status">
        <strong>{COPY.safeTest.banner}</strong>
        {state.safeTestBlocked && <span className="pp-subtle">{COPY.safeTest.blocked}</span>}
      </div>
    );
  }
  if (state.phase !== 'PAUSED' || !state.haltCode) return null;
  return (
    <div className="pp-banner pp-banner-warn" role="alert">
      <strong>{COPY.halt.title}</strong>
      <span>{COPY.halt.reason[state.haltCode]}</span>
      <span className="pp-subtle">{COPY.halt.resumeHint}</span>
    </div>
  );
}
