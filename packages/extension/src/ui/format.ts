// Formatting for dynamic text. Locale output can contain dashes, so it is cleaned
// before display to honor the no dashes rule for user facing copy.
const DASHES = /[-‐‑‒–—―−]/g;

export function safeText(text: string): string {
  return text.replace(DASHES, ' ').replace(/[ \t]{2,}/g, ' ').trim();
}

export function formatWhen(ms: number): string {
  return safeText(
    new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }),
  );
}

/** Date only, for reminders and calendar text. */
export function formatDay(ms: number): string {
  return safeText(new Date(ms).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }));
}
