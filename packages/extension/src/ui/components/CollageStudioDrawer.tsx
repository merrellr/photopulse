import { useEffect, useMemo, useRef, useState } from 'react';
import { createCollageClient } from '../../collage/collageClient';
import { COLLAGE_LAYOUTS, LAYOUT_SPECS, autoLayout } from '../../collage/layouts';
import type { CollageFormat, CollageLayout, CollageOptions, CollageSource } from '../../collage/types';
import { COPY } from '../copy';
import { useEngine } from '../engineContext';
import { safeText } from '../format';
import { downloadBlob } from './download';
import { Segmented } from './Segmented';

const PREVIEW_SCALE = 0.35;
const FORMATS: CollageFormat[] = ['PNG', 'JPEG'];
const MIME: Record<CollageFormat, 'image/png' | 'image/jpeg'> = { PNG: 'image/png', JPEG: 'image/jpeg' };

export function CollageStudioDrawer(props: { initialGroupId: string | null; onClose: () => void }) {
  const { engine, state } = useEngine();
  const groups = useMemo(() => engine.collageGroups(), [engine, state.groups]);
  const [groupId, setGroupId] = useState<string | null>(props.initialGroupId ?? groups[0]?.id ?? null);
  const group = groups.find((g) => g.id === groupId) ?? null;
  const [layout, setLayout] = useState<CollageLayout>(() => autoLayout(group?.items.length ?? 3));
  const [border, setBorder] = useState(true);
  const [showDate, setShowDate] = useState(true);
  const [format, setFormat] = useState<CollageFormat>('JPEG');
  const [sources, setSources] = useState<CollageSource[] | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const client = useRef(createCollageClient());

  useEffect(() => () => client.current.dispose(), []);

  // Load images whenever the group changes, and pick a layout that suits its size.
  useEffect(() => {
    if (!group) return;
    let live = true;
    setSources(null);
    setLayout(autoLayout(group.items.length));
    void engine.collageSources(group.id).then((s) => live && setSources(s));
    return () => {
      live = false;
    };
  }, [engine, group?.id]);

  const options: CollageOptions = useMemo(
    () => ({ layout, border, showDate, dateText: safeText(group?.items[0]?.bucketLabel ?? ''), format }),
    [layout, border, showDate, format, group],
  );

  // Live preview, rendered small in the worker.
  useEffect(() => {
    if (!sources?.length) return;
    let live = true;
    setBusy(true);
    setNote(null);
    client.current
      .render(sources, options, PREVIEW_SCALE, 'image/jpeg')
      .then((blob) => {
        if (!live) return;
        setPreviewUrl((old) => {
          if (old) URL.revokeObjectURL(old);
          return URL.createObjectURL(blob);
        });
      })
      .catch(() => live && setNote(COPY.collage.failed))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [sources, options]);

  const download = async () => {
    if (!sources?.length) return;
    const blob = await client.current.render(sources, options, 1, MIME[format]);
    downloadBlob(`photopulse_collage_${layout.toLowerCase()}.${format === 'PNG' ? 'png' : 'jpg'}`, blob);
  };

  const copy = async () => {
    if (!sources?.length) return;
    try {
      // Browsers only accept PNG on the clipboard.
      const blob = await client.current.render(sources, options, 1, 'image/png');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setNote(format === 'PNG' ? COPY.collage.copied : COPY.collage.copiedPng);
    } catch {
      setNote(COPY.collage.copyFailed);
    }
  };

  return (
    <aside className="pp-drawer pp-drawer-wide" role="dialog" aria-label={COPY.collage.title}>
      <header className="pp-drawer-head">
        <h2>{COPY.collage.title}</h2>
        <button className="pp-link" onClick={props.onClose}>
          {COPY.collage.close}
        </button>
      </header>
      <p className="pp-subtle">{COPY.collage.body}</p>
      {!groups.length ? (
        <p className="pp-empty">{COPY.collage.empty}</p>
      ) : (
        <>
          <label className="pp-select">
            <span>{COPY.collage.group}</span>
            <select value={groupId ?? ''} onChange={(e) => setGroupId(e.target.value)}>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {COPY.collage.groupOption(g.items.length, safeText(g.items[0]?.bucketLabel ?? ''))}
                </option>
              ))}
            </select>
          </label>
          <Segmented<CollageLayout>
            label={COPY.collage.layout}
            value={layout}
            options={COLLAGE_LAYOUTS.map((l) => ({ value: l, label: COPY.collage.layouts[l] }))}
            onChange={setLayout}
          />
          <div className="pp-controls-row">
            <label className="pp-check">
              <input type="checkbox" checked={border} onChange={(e) => setBorder(e.target.checked)} />
              {COPY.collage.border}
            </label>
            <label className="pp-check">
              <input type="checkbox" checked={showDate} onChange={(e) => setShowDate(e.target.checked)} />
              {COPY.collage.date}
            </label>
          </div>
          <Segmented<CollageFormat>
            label={COPY.collage.format}
            value={format}
            options={FORMATS.map((f) => ({ value: f, label: f }))}
            onChange={setFormat}
          />
          <div className="pp-collage-preview" style={{ aspectRatio: `${LAYOUT_SPECS[layout].width} / ${LAYOUT_SPECS[layout].height}` }}>
            {previewUrl && <img src={previewUrl} alt={COPY.collage.previewAlt} />}
            {(busy || !sources) && <span className="pp-collage-busy">{COPY.collage.building}</span>}
          </div>
          <p className="pp-subtle">{COPY.collage.faceNote}</p>
          <div className="pp-controls-row">
            <button className="pp-btn pp-primary" disabled={!sources?.length} onClick={() => void download()}>
              {COPY.collage.download}
            </button>
            <button className="pp-btn" disabled={!sources?.length} onClick={() => void copy()}>
              {COPY.collage.copy}
            </button>
            {note && <span className="pp-subtle">{note}</span>}
          </div>
        </>
      )}
    </aside>
  );
}
