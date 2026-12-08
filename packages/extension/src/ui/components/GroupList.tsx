import { COLLAGE_MIN_PHOTOS } from '../../collage/layouts';
import type { ReviewGroup } from '../../core/types';
import { COPY } from '../copy';
import { useEngine } from '../engineContext';
import type { TabKey } from './TopTabs';

const CATEGORY_FOR_TAB: Record<Exclude<TabKey, 'VIDEOS'>, ReviewGroup['category'] | null> = {
  ALL: null,
  PHOTOS: 'PHOTO',
  SCREENSHOTS: 'SCREENSHOT',
};

export function GroupList(props: { tab: Exclude<TabKey, 'VIDEOS'>; onOpenCollage: (groupId: string) => void }) {
  const { state } = useEngine();
  const category = CATEGORY_FOR_TAB[props.tab];
  const groups = state.groups.filter((g) => !category || g.category === category);
  const open = groups.filter((g) => g.status === 'OPEN');
  const rest = groups.filter((g) => g.status !== 'OPEN');
  if (!groups.length) {
    return <p className="pp-empty">{state.phase === 'DONE' ? COPY.groups.emptyDone : COPY.groups.empty}</p>;
  }
  return (
    <div className="pp-groups">
      <p className="pp-subtle">{COPY.groups.toggleHint}</p>
      {[...open, ...rest].map((g) => (
        <GroupCard key={g.id} group={g} onOpenCollage={props.onOpenCollage} />
      ))}
    </div>
  );
}

function GroupCard({ group, onOpenCollage }: { group: ReviewGroup; onOpenCollage: (groupId: string) => void }) {
  const { engine } = useEngine();
  const isOpen = group.status === 'OPEN';
  const collageReady = group.kind === 'SIMILAR' && group.items.length >= COLLAGE_MIN_PHOTOS;
  return (
    <article className={`pp-card ${isOpen ? '' : 'is-done'}`}>
      <header className="pp-card-head">
        <strong>{group.kind === 'SIMILAR' ? COPY.groups.similar(group.items.length) : COPY.groups.lowQuality}</strong>
        <span className="pp-subtle">{group.items[0]?.bucketLabel}</span>
        <span className="pp-spacer" />
        {collageReady && (
          <button className="pp-btn pp-small" title={COPY.collage.ready} onClick={() => onOpenCollage(group.id)}>
            {COPY.collage.open}
          </button>
        )}
        {isOpen ? (
          <button className="pp-btn pp-primary pp-small" onClick={() => engine.confirmGroup(group.id)}>
            {COPY.groups.confirm}
          </button>
        ) : (
          <span className="pp-pill">{group.status === 'TRASHED' ? COPY.groups.trashed : COPY.groups.confirmed}</span>
        )}
      </header>
      <div className="pp-thumbs">
        {group.items.map((item) => {
          const keep = group.keeperIds.includes(item.id);
          return (
            <button
              key={item.id}
              className={`pp-thumb ${keep ? 'is-keep' : 'is-trash'}`}
              disabled={!isOpen}
              aria-pressed={keep}
              aria-label={keep ? COPY.groups.keep : COPY.groups.trash}
              onClick={() => engine.toggleKeeper(group.id, item.id)}
            >
              {item.thumbUrl ? <img src={item.thumbUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span />}
              <span className="pp-thumb-tag">{keep ? COPY.groups.keep : COPY.groups.trash}</span>
              {group.suggestedKeeperIds.includes(item.id) && <span className="pp-thumb-star">{COPY.groups.suggested}</span>}
              {item.flags.length > 0 && (
                <span className="pp-thumb-flags">{item.flags.map((f) => COPY.groups.flag[f]).join(' · ')}</span>
              )}
            </button>
          );
        })}
      </div>
    </article>
  );
}
