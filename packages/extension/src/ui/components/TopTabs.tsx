import { COPY } from '../copy';

export type TabKey = 'ALL' | 'PHOTOS' | 'SCREENSHOTS' | 'VIDEOS';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'ALL', label: COPY.tabs.all },
  { key: 'PHOTOS', label: COPY.tabs.photos },
  { key: 'SCREENSHOTS', label: COPY.tabs.screenshots },
  { key: 'VIDEOS', label: COPY.tabs.videos },
];

export function TopTabs(props: { value: TabKey; onChange: (t: TabKey) => void }) {
  return (
    <nav className="pp-tabs" role="tablist">
      {TABS.map((t) => (
        <button
          key={t.key}
          role="tab"
          aria-selected={props.value === t.key}
          className={props.value === t.key ? 'is-active' : ''}
          onClick={() => props.onChange(t.key)}
        >
          {t.label}
        </button>
      ))}
    </nav>
  );
}
