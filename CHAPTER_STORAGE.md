# Course and Virtual chapter storage

New course and Virtual chapter text, chapter order, source lists and bibliographies
are stored in MySQL. Chapter content uses `LONGTEXT` to accommodate large imports;
it retains Markdown syntax for the existing reader, but no chapter Markdown files
are generated. Images, audio, uploaded attachments and private cleanup backups
remain on disk and must still be backed up. MySQL backups now include chapter text.

## Upgrade existing installations

1. Stop every app instance and worker, and back up MySQL and the content directory.
2. Apply the schema migrations with `go run ./cmd/migrate`.
3. Run `go run ./cmd/migrate-chapters` to preview, then
   `go run ./cmd/migrate-chapters -apply` to copy legacy documents into MySQL.
   Run both with the same database and `CONTENT_DIR` settings as the app.
4. Verify course and Virtual content, bibliographies, images and sharing before
   restarting workers. Original files are retained, and repeat runs skip migrated
   documents. Resolve any reported missing files or invalid source JSON before retrying.

For Docker Compose, build the image and use `docker compose run --rm --no-deps
zapohteh_app /root/migrate`, followed by `/root/migrate-chapters` with and without
`-apply`. Ensure the usual content mount and database settings are available.
The application can read legacy files until migrated, but changes made in MySQL
after migration are not reflected in those old files. Rollback to an older version
requires a coordinated database and content backup; do not delete legacy files
until the migration and backup have been verified.