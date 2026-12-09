# Image storage migration

Images are stored beneath `CONTENT_DIR/user_<id>/images/` (normally
`data/user_1/images/` for user 1). Course images are in `courses/<lesson>/`;
library covers, lesson image attachments, and book excerpt photos are in the
`private/` subtree. Only the existing public course-media URLs are publicly served.
The `/data/` handler must not be replaced with a general static file server, and
any host reverse proxy must continue to proxy those URLs to the app rather than
serve the content directory itself. Non-image lesson attachments remain in
`ATTACHMENT_DIR` (normally `secuted_data`).

## Deployment and migration

Back up MySQL, `CONTENT_DIR` and `ATTACHMENT_DIR` together, verify the backup,
and stop every application instance and background worker before migrating. The
operation moves files and clears migrated MySQL blobs; restoring an older version
requires restoring the coordinated backup. For local Go development:

1. `go run ./cmd/migrate` (schema migration 0011).
2. `go run ./cmd/migrate-images` (dry run; inspect all paths and errors).
3. `go run ./cmd/migrate-images -apply`.
4. Start the updated app, verify public course images and authenticated private
   images, and retain the backup until the migration is verified.

For Docker Compose, build the updated image, stop `zapohteh_app` while keeping
MySQL running, then run `docker compose run --rm --no-deps zapohteh_app /root/migrate`,
followed by `docker compose run --rm --no-deps zapohteh_app /root/migrate-images` and
the same command with `-apply`. Absolute executable paths avoid interference from
the Compose `/app` bind mount. These commands require the normal content and
attachment mounts and database credentials. Start the updated app afterwards.

The image migration is resumable: it verifies file bytes before deleting a source
or clearing a database blob, and refuses to overwrite a different destination.
The dry run reports migrated course images, database-backed library images,
registered image attachments and excerpt photos. Unknown orphan files and image
files outside these application-managed locations are not automatically moved.
Existing course URLs are resolved to the new location. After migration, MySQL-only
backups no longer include book-cover images.