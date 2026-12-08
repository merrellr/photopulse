import type { SensitivityPreset } from '../../config/sensitivity';
import type { ThrottleMode } from '../../config/throttle';
import type { ReviewMode, TrashMode } from '../../storage/settings';
import { COPY } from '../copy';
import { useEngine } from '../engineContext';
import { Segmented } from './Segmented';

const THROTTLES: ThrottleMode[] = ['ECO', 'BALANCED', 'TURBO'];
const PRESETS: SensitivityPreset[] = ['STRICT', 'BALANCED', 'RELAXED'];

export function ControlsBar(props: {
  onOpenTuning: () => void;
  onOpenLog: () => void;
  onOpenCheck: () => void;
  onOpenCollage: () => void;
}) {
  const { engine, state } = useEngine();
  const { settings, phase } = state;
  const blocked = phase === 'AWAITING_STARTUP';
  const update = (patch: Parameters<typeof engine.updateSettings>[0]) => void engine.updateSettings(patch);

  return (
    <section className="pp-controls">
      <div className="pp-controls-row">
        <Segmented<ReviewMode>
          label={COPY.controls.reviewMode}
          value={settings.reviewMode}
          options={[
            { value: 'AUTO_SELECT', label: COPY.controls.autoSelect },
            { value: 'MANUAL_REVIEW', label: COPY.controls.manualReview },
          ]}
          onChange={(reviewMode) => update({ reviewMode })}
        />
        <Segmented<SensitivityPreset>
          label={COPY.controls.sensitivity}
          value={settings.sensitivity}
          options={PRESETS.map((p) => ({ value: p, label: p, hint: COPY.sensitivityHint[p] }))}
          onChange={(sensitivity) => update({ sensitivity })}
        />
      </div>
      <div className="pp-controls-row">
        <Segmented<ThrottleMode>
          label={COPY.controls.throttle}
          value={settings.throttle}
          options={THROTTLES.map((t) => ({ value: t, label: t, hint: COPY.throttleHint[t] }))}
          onChange={(throttle) => update({ throttle })}
        />
        <Segmented<TrashMode>
          label={COPY.controls.trashMode}
          value={settings.trashMode}
          options={[
            { value: 'CONFIRM', label: COPY.controls.confirm, hint: COPY.controls.confirmHint },
            { value: 'AUTO', label: COPY.controls.auto, hint: COPY.controls.autoHint },
          ]}
          onChange={(trashMode) => update({ trashMode })}
        />
      </div>
      <p className="pp-subtle pp-hint">
        {settings.trashMode === 'AUTO' ? COPY.controls.autoHint : COPY.controls.confirmHint}
      </p>
      <div className="pp-controls-row pp-actions">
        {phase === 'SCANNING' ? (
          <button className="pp-btn pp-danger" onClick={() => engine.pause()}>
            {COPY.controls.pause}
          </button>
        ) : phase === 'PAUSED' ? (
          <button className="pp-btn pp-primary" onClick={() => engine.resume()}>
            {COPY.controls.resume}
          </button>
        ) : (
          <button className="pp-btn pp-primary" disabled={blocked} onClick={() => void engine.startScan()}>
            {COPY.controls.start}
          </button>
        )}
        {(phase === 'DONE' || phase === 'PAUSED' || phase === 'IDLE') && state.stats.scanned > 0 && (
          <button className="pp-btn" onClick={() => void engine.startFreshAtCurrentView()}>
            {COPY.controls.startFresh}
          </button>
        )}
        {state.trashInFlight && phase !== 'SCANNING' && phase !== 'PAUSED' && (
          <button className="pp-btn pp-danger" onClick={() => engine.pause()}>
            {COPY.controls.pause}
          </button>
        )}
        <span className="pp-spacer" />
        <button className="pp-btn pp-ghost" onClick={props.onOpenCheck}>
          {COPY.controls.checkPage}
        </button>
        <button className="pp-btn pp-ghost" onClick={props.onOpenCollage}>
          {COPY.controls.collage}
        </button>
        <button className="pp-btn pp-ghost" onClick={props.onOpenTuning}>
          {COPY.controls.tuning}
        </button>
        <button className="pp-btn pp-ghost" onClick={props.onOpenLog}>
          {COPY.controls.trashLog}
        </button>
      </div>
      <p className="pp-subtle" aria-live="polite">
        {COPY.status[phase]} · {COPY.status.stats(state.stats.scanned, state.stats.grouped, state.stats.trashed)}
      </p>
      {state.faceModel === 'UNAVAILABLE' && <p className="pp-warn">{COPY.status.faceModelOff}</p>}
    </section>
  );
}
