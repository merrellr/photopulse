import { COPY } from '../copy';
import { useEngine } from '../engineContext';

export function HaltBanner() {
  const { state } = useEngine();
  if (state.phase !== 'PAUSED' || !state.haltCode) return null;
  return (
    <div className="pp-banner pp-banner-warn" role="alert">
      <strong>{COPY.halt.title}</strong>
      <span>{COPY.halt.reason[state.haltCode]}</span>
      <span className="pp-subtle">{COPY.halt.resumeHint}</span>
    </div>
  );
}
