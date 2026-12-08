# Google Photos fixtures

`library.synthetic.html` is a hand written page that mimics the structure the adapter's
`SELECTORS` expect. It is NOT a capture of the live site.

Before relying on the adapter, save real pages from photos.google.com (library grid with
a selection active, the Move to trash dialog, and the Trash view), strip personal data and
image URLs, add them here, and point the adapter tests at them. When Google changes its UI,
refresh these captures and update `SELECTORS` in `googlePhotosAdapter.ts`.
