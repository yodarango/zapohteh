# Content storage boundaries

The `/data/` route is not a private document store. It now serves only verified
raster images under `user_<id>/<lesson>/images/` and `sounds/narration.mp3`.
Course images now reside under `CONTENT_DIR/user_<id>/images/courses/<lesson>/`;
the old URLs remain valid. Private book and attachment images reside under
`CONTENT_DIR/user_<id>/images/private/` and are not served by `/data/`.
Database files, SQLite sidecars, Markdown, HTML, SVG, directory listings, hidden
paths, and symlinks are not served. Existing image/audio URLs remain public for
compatibility with public share pages; knowing a media URL still grants access.

Docker Compose binds the Go port to `127.0.0.1:8014`, behind host Nginx. MySQL
persists separately through `../mysql:/var/lib/mysql`, outside `CONTENT_DIR`.
The published MySQL port is loopback-only (3314 by default).
Non-image attachments remain in the private `secuted_data` directory. Private images must only be
served through authorized endpoints, never through a general-purpose web server.
Ensure host Nginx proxies `/data/` to the app and never serves the private subtree
directly; the existing public lesson-media URL allowlist must remain in place.

## Existing installations

For the SQLite-to-MySQL cutover, follow `MYSQL_MIGRATION.md` before starting the
updated app. `DB_PATH` no longer selects the application database. Existing SQLite
files and private-data directories must be retained for backup/rollback until the
migration is verified; they are not deleted or imported automatically.
Keep any recovery copies outside `CONTENT_DIR`; do not copy a live SQLite main
file alone while WAL transactions may be pending.

The production installation's SQLite storage was made private on November 29, 2026
(not a MySQL cutover). Its Nginx site also
has a restrictive `/data/` media allowlist and a default 404 for other `/data/` paths.
Nginx configuration is host-managed, not shipped inside the app container.

## Incident follow-up

Blocking downloads does not prove that previously exposed data was never accessed.
Review retained proxy/access logs for successful database and sidecar downloads.
The database contains sensitive user/account information, so assess password-reset
and verification-code exposure and respond accordingly. Avoid publishing logs or
database backups. This change does not rotate secrets or invalidate user sessions.