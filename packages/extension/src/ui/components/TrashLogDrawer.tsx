import { GOOGLE_TRASH_RETENTION_DAYS, undoableIds } from '../../storage/trashLog';
import { COPY } from '../copy';
import { useEngine } from '../engineContext';
import { formatWhen } from '../format';

function download(filename: string, mimeType: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mimeType }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function TrashLogDrawer(props: { onClose: () => void }) {
  const { engine, state } = useEngine();
  const exportAs = (format: 'JSON' | 'CSV') => {
    const file = engine.exportLog(format);
    download(file.filename, file.mimeType, file.text);
  };
  return (
    <aside className="pp-drawer" role="dialog" aria-label={COPY.trashLog.title}>
      <header className="pp-drawer-head">
        <h2>{COPY.trashLog.title}</h2>
        <button className="pp-link" onClick={props.onClose}>
          {COPY.trashLog.close}
        </button>
      </header>
      <p className="pp-subtle">{COPY.trashLog.body}</p>
      <div className="pp-controls-row">
        <button className="pp-btn pp-small" disabled={!state.trashLog.length} onClick={() => exportAs('JSON')}>
          {COPY.trashLog.exportJson}
        </button>
        <button className="pp-btn pp-small" disabled={!state.trashLog.length} onClick={() => exportAs('CSV')}>
          {COPY.trashLog.exportCsv}
        </button>
      </div>
      {!state.trashLog.length && <p className="pp-empty">{COPY.trashLog.empty}</p>}
      <ul className="pp-log">
        {state.trashLog.map((b) => {
          const undoable = undoableIds(b);
          const restoring = state.restoringBatchId === b.batchId;
          const expired = Date.now() - b.createdAt >= GOOGLE_TRASH_RETENTION_DAYS * 86_400_000;
          return (
            <li key={b.batchId} className="pp-log-row">
              <div className="pp-log-thumbs">
                {b.items.slice(0, 4).map((i) =>
                  i.thumbUrl ? <img key={i.id} src={i.thumbUrl} alt="" referrerPolicy="no-referrer" /> : <span key={i.id} />,
                )}
              </div>
              <div className="pp-log-meta">
                <strong>{formatWhen(b.createdAt)}</strong>
                <span className="pp-subtle">{COPY.trashLog.batch(b.items.length, b.trashMode)}</span>
                {b.restoredIds.length > 0 && <span className="pp-subtle">{COPY.trashLog.restored(b.restoredIds.length)}</span>}
                {b.failedIds.length > 0 && <span className="pp-warn">{COPY.trashLog.failed(b.failedIds.length)}</span>}
              </div>
              {undoable.length > 0 ? (
                <button
                  className="pp-btn pp-small"
                  disabled={!!state.restoringBatchId || state.trashInFlight}
                  onClick={() => void engine.undoBatch(b.batchId)}
                >
                  {restoring ? COPY.trashLog.undoing : COPY.trashLog.undo}
                </button>
              ) : (
                expired && <span className="pp-subtle">{COPY.trashLog.expired}</span>
              )}
            </li>
          );
        })}
      </ul>
      {state.trashLog.length > 0 && (
        <div className="pp-controls-row">
          <button className="pp-btn pp-small" onClick={() => void engine.clearLogOlderThan(30)}>
            {COPY.trashLog.clearOld}
          </button>
          <button
            className="pp-btn pp-small pp-danger"
            onClick={() => window.confirm(COPY.trashLog.clearAllConfirm) && void engine.clearLogAll()}
          >
            {COPY.trashLog.clearAll}
          </button>
        </div>
      )}
    </aside>
  );
}
