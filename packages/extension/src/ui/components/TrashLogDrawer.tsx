import { REMINDER_LEAD_CHOICES, buildIcs, buildMailto, reminderAt } from '../../reminders/reminders';
import { MANUAL_RETENTION_CHOICES } from '../../storage/retention';
import { GOOGLE_TRASH_RETENTION_DAYS, undoableIds } from '../../storage/trashLog';
import { COPY } from '../copy';
import { useEngine } from '../engineContext';
import { formatDay, formatWhen } from '../format';
import { downloadText } from './download';

/** Select values must be strings; "keep" stands for keeping entries until cleared. */
const KEEP = 'keep';

export function TrashLogDrawer(props: { onClose: () => void }) {
  const { engine, state } = useEngine();
  const { settings } = state;
  const exportAs = (format: 'JSON' | 'CSV') => {
    const file = engine.exportLog(format);
    downloadText(file.filename, file.mimeType, file.text);
  };
  const now = Date.now();
  return (
    <aside className="pp-drawer" role="dialog" aria-label={COPY.trashLog.title}>
      <header className="pp-drawer-head">
        <h2>{COPY.trashLog.title}</h2>
        <button className="pp-link" onClick={props.onClose}>
          {COPY.trashLog.close}
        </button>
      </header>
      <p className="pp-subtle">{COPY.trashLog.body}</p>

      <section className="pp-section">
        <h3>{COPY.retention.title}</h3>
        <label className="pp-check">
          <input
            type="checkbox"
            checked={settings.retentionMode === 'MANUAL'}
            onChange={(e) => void engine.updateSettings({ retentionMode: e.target.checked ? 'MANUAL' : 'DEFAULT_60' })}
          />
          {COPY.retention.manualToggle}
        </label>
        {settings.retentionMode === 'MANUAL' ? (
          <label className="pp-select">
            <span>{COPY.retention.keepFor}</span>
            <select
              value={settings.manualRetentionDays === null ? KEEP : String(settings.manualRetentionDays)}
              onChange={(e) => void engine.updateSettings({ manualRetentionDays: e.target.value === KEEP ? null : Number(e.target.value) })}
            >
              {MANUAL_RETENTION_CHOICES.map((d) => (
                <option key={d ?? KEEP} value={d === null ? KEEP : String(d)}>
                  {d === null ? COPY.retention.forever : COPY.retention.days(d)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="pp-subtle">{COPY.retention.defaultHint}</p>
        )}

        <label className="pp-check">
          <input
            type="checkbox"
            checked={settings.remindersEnabled}
            onChange={(e) => void engine.updateSettings({ remindersEnabled: e.target.checked })}
          />
          {COPY.reminders.toggle}
        </label>
        <p className="pp-subtle">{COPY.reminders.hint}</p>
        {settings.remindersEnabled && (
          <label className="pp-select">
            <span>{COPY.reminders.leadLabel}</span>
            <select
              value={String(settings.reminderLeadDays)}
              onChange={(e) => void engine.updateSettings({ reminderLeadDays: Number(e.target.value) })}
            >
              {REMINDER_LEAD_CHOICES.map((d) => (
                <option key={d} value={String(d)}>
                  {COPY.reminders.lead(d)}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>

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
          const undoable = undoableIds(b, now);
          const restoring = state.restoringBatchId === b.batchId;
          const expired = now - b.createdAt >= GOOGLE_TRASH_RETENTION_DAYS * 86_400_000;
          const remindOn = reminderAt(b, settings.reminderLeadDays);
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
                {undoable.length > 0 && remindOn > now && (
                  <span className="pp-subtle">{COPY.reminders.remindOn(formatDay(remindOn))}</span>
                )}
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
              {undoable.length > 0 && (
                <div className="pp-log-actions">
                  <button
                    className="pp-link"
                    onClick={() => {
                      const ics = buildIcs(b, settings.reminderLeadDays, now);
                      downloadText(ics.filename, 'text/calendar', ics.text);
                    }}
                  >
                    {COPY.reminders.downloadIcs}
                  </button>
                  <a className="pp-link" href={buildMailto(b, settings.reminderLeadDays, now)}>
                    {COPY.reminders.emailDraft}
                  </a>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {state.trashLog.length > 0 && (
        <div className="pp-controls-row">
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
