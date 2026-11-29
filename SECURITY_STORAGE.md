# Content storage boundaries

The `/data/` route is not a private document store. It now serves only verified
raster images under `user_<id>/<lesson>/images/` and `sounds/narration.mp3`.
Database files, SQLite sidecars, Markdown, HTML, SVG, directory listings, hidden
paths, and symlinks are not served. Existing image/audio URLs remain public for
compatibility with public share pages; knowing a media URL still grants access.

Docker Compose binds the Go port to `127.0.0.1:8014`, behind host Nginx, and defaults
the database to `/app/private/app.db`. The private directory is persisted through
`HOST_PRIVATE_DATA_PATH` (default `./private-data`) separately from `CONTENT_DIR`.
Never place future attachments in the public content directory. Use private storage
and authorized download/preview endpoints instead.

## Existing installations

Do not simply change `DB_PATH` and restart: SQLite would create an empty database.
First stop the application, use SQLite's `.backup` command to copy the current
database into the private directory, check `PRAGMA integrity_check`, set `DB_PATH`
to `/app/private/app.db`, and start the app with the private volume mounted.
Keep any recovery copies outside `CONTENT_DIR`; do not copy a live SQLite main
file alone while WAL transactions may be pending.

The production installation was migrated on November 29, 2026. Its Nginx site also
has a restrictive `/data/` media allowlist and a default 404 for other `/data/` paths.
Nginx configuration is host-managed, not shipped inside the app container.

## Incident follow-up

Blocking downloads does not prove that previously exposed data was never accessed.
Review retained proxy/access logs for successful database and sidecar downloads.
The database contains sensitive user/account information, so assess password-reset
and verification-code exposure and respond accordingly. Avoid publishing logs or
database backups. This change does not rotate secrets or invalidate user sessions.