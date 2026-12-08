import { COPY } from '../copy';
import { useEngine } from '../engineContext';

export function VideosPlaceholder() {
  const { state } = useEngine();
  return (
    <div className="pp-empty">
      <h2>{COPY.videos.title}</h2>
      <p>{COPY.videos.body}</p>
      <p className="pp-subtle">{COPY.videos.counted(state.stats.videos)}</p>
    </div>
  );
}
