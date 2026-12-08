import { COPY } from '../copy';
import { useEngine } from '../engineContext';

export function Header() {
  const { engine, state } = useEngine();
  const a = state.adapter;
  const connected = !!a && a.view !== 'OTHER';
  return (
    <header className="pp-header">
      <div>
        <h1 className="pp-title">{COPY.appName}</h1>
        <p className="pp-subtle">{COPY.tagline}</p>
      </div>
      <div className="pp-conn">
        <span className={`pp-dot ${connected ? 'is-on' : 'is-off'}`} />
        <span>{connected ? COPY.connection.connected : COPY.connection.notConnected}</span>
        {connected && (
          <span className="pp-subtle">
            {a.account.status === 'VERIFIED' ? COPY.connection.accountVerified : COPY.connection.accountUnverified}
          </span>
        )}
        {connected && !a.localeSupported && <span className="pp-warn">{COPY.connection.unsupportedLocale}</span>}
        {a?.view === 'TRASH' && <span className="pp-subtle">{COPY.connection.trashView}</span>}
        {!connected && (
          <button className="pp-link" onClick={() => void engine.refreshAdapter()}>
            {COPY.connection.retry}
          </button>
        )}
      </div>
    </header>
  );
}
