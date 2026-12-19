# MySQL deployment and SQLite cutover

## Infrastructure

Matches the Keewee app's `mysql:8.0` service, bridge network, healthy dependency,
5-second healthcheck interval/timeout with 20 retries, and `../mysql:/var/lib/mysql`
bind mount. Zapohteh uses its own container `zapohteh_mysql`, storage directory,
and loopback-only host port (default 3314) to avoid colliding with Keewee's 3307.
The API remains on `127.0.0.1:8014`. Content, uploads, and cleanup backups do not move.

Merge `.env.example` database settings into the existing `.env`; do not replace
other application keys. Choose distinct strong passwords, a non-root `DB_USER`,
and identical `DB_NAME` and `MYSQL_DATABASE`. Never point this app at Keewee's data.
Compose explicitly supplies internal host `zapohteh_mysql` and port 3306; local Go
commands use `127.0.0.1` and 3314. Do not commit `.env` or print resolved Compose
configuration containing secrets. `docker compose config --quiet` validates it.

The added non-root MySQL account is initialized only on an empty data directory.
Unlike Keewee, this app requires notification triggers. MySQL starts with
`--log-bin-trust-function-creators=1` so the database-scoped migration account can
create them with binary logging enabled, without granting global SUPER privileges.
Do not grant untrusted users routine/trigger creation privileges on this server.
Changing environment passwords later does not rotate existing database passwords.
Do not delete or repurpose the bind-mounted directory to fix credential errors.
Use a separate empty directory for rehearsals; never reuse production storage.

## Schema management

The server only checks the schema; it does not run DDL on startup. Explicitly run
the migration binary before deploying the server:

```sh
docker compose build zapohteh_app
docker compose up -d zapohteh_mysql
docker compose run --rm --no-deps zapohteh_app ./migrate
```

For local development, `go run ./cmd/migrate` performs the same operation.
Migration `0036_case_insensitive_usernames.sql` makes usernames case-insensitive
for login and uniqueness while preserving their displayed spelling. Before applying
it, check for conflicting accounts and resolve any duplicates with their owners:

```sql
SELECT username COLLATE utf8mb4_0900_as_ci AS username, COUNT(*) AS accounts
FROM users GROUP BY username COLLATE utf8mb4_0900_as_ci HAVING COUNT(*) > 1;
```

The migration fails rather than merging accounts if conflicts remain. A failed
migration is marked dirty and requires the manual recovery described below.
Migration `0028_content_filters.sql` adds per-account filter and sort settings for
books, audibles, virtuals, and courses. Apply it before starting the updated
server. Old browser-only filters are not imported because they are not scoped to
an account; users can select their filters again to sync them across devices.
Migration `0024_user_presence.sql` creates the Zapohteh-specific `user_presence`
table. Apply it before deploying this version; it does not change the shared
`users` table or Bennana's separate presence records. Visible authenticated tabs
send heartbeats every 30 seconds, and users are online for 90 seconds after their
last heartbeat. The Users page refreshes every 30 seconds and shows offline
users' last recorded heartbeat in the viewer's local time, or unknown if absent.
Migration `0017_chat_conversations.sql` is required for assistant conversation
history. Existing lesson chats remain available as the original conversation.
Migration `0018_chat_token_usage.sql` adds per-response token usage; older usage
was not recorded and cannot be reconstructed exactly.
MySQL SQL lives in `internal/db/migrations/mysql`; historical SQLite SQL remains
unchanged in its original directory. Separate compound SQL statements with
`-- statement-breakpoint`, not a naive semicolon split. No global multi-statement
driver option is enabled. Migrations have checksums, an advisory lock, and dirty
state because MySQL DDL cannot be rolled back as a transaction. Do not edit applied
migrations. On a dirty migration, stop and inspect which DDL succeeded; restore or
repair deliberately before clearing state. Do not automatically rerun failed DDL.

## Rehearsal and preflight

1. Determine the actual production SQLite `DB_PATH` from the previous deployment.
   Do not assume the local `data/app.db` is the production database.
2. Keep the previous code/image and configuration for rollback. Ensure its SQLite
   schema has reached `0030_lesson_completions.sql` before taking the backup.
3. Drain course generation, queued email delivery, narration, and cleanup work.
   Stop all writers and account for external callbacks. The importer refuses
   unfinished jobs rather than restarting external work or sending duplicate mail.
4. Back up the database using SQLite `.backup`, plus the content, uploads, and cleanup
   backup directories. Store all recovery material privately, outside `CONTENT_DIR`.
   Never copy just a live WAL-mode SQLite main file.
5. Rehearse against isolated MySQL storage with real email and external generation
   disabled. Do not start application workers against production credentials.

Example backup, after stopping the old application (replace paths):

```sh
sqlite3 /absolute/source/app.db ".backup '/absolute/private-backups/cutover.sqlite'"
sqlite3 -readonly /absolute/private-backups/cutover.sqlite 'PRAGMA integrity_check; PRAGMA foreign_key_check;'
```

## Import

Provision the schema first. Keep the app and all other writers stopped. The importer
requires a standalone backup, explicit target confirmation, and an empty target:

```sh
go run ./cmd/import-sqlite \
  --source /absolute/private-backups/cutover.sqlite \
  --confirm-target zapohteh --confirm-offline
```

Or mount only the private backup directory read-only for the container command:

```sh
docker compose run --rm --no-deps \
  -v /absolute/private-backups:/migration-source:ro \
  zapohteh_app ./import-sqlite \
  --source /migration-source/cutover.sqlite \
  --confirm-target zapohteh --confirm-offline
```

The importer checks SQLite integrity/foreign keys, migration level, unfinished work,
unexpected tables/columns, and target schema checksums. It inserts parent-first with
foreign-key checks enabled, preserves explicit IDs and timestamps, and suppresses
notification generation only on its own connection. SQLite `reading_progress.read`
becomes MySQL `is_read`. Generated uniqueness columns are not imported.
SQLite auto-increment high-water marks (including deleted IDs) are preserved so
historical links do not resolve to newly reused IDs. These empty-table counter
adjustments occur before the import transaction and are not rolled back on error.

All application tables import in one transaction. Each table's count and normalized
content fingerprint must match before commit. Errors roll back all imported rows
(auto-increment counters may still advance). A successful re-run is intentionally
refused: the target is no longer empty. Use a new isolated target for rehearsals.

Oversized indexed identifiers, invalid timestamps, sub-microsecond timestamp
precision, and uniqueness conflicts require explicit resolution, not silent
truncation. The target uses exact binary title/token uniqueness; active job titles
use Unicode lowercase keys. SQLite NOCASE only folded ASCII: audit non-ASCII titles
for this intentional stricter active-job rule. IDs and file paths remain unchanged.

## Validate and open traffic

Before accepting writes, verify authentication, content and media access, ownership,
collaboration/invitations, public sharing, highlights/notes, reading/listening progress,
bookmarks and completion history. In isolation, verify duplicate submissions, queue
claims, delivery retries, notification triggers, and restart behavior. Only then start
the production app with `docker compose up -d zapohteh_app` and reopen traffic.

Keep one app instance: startup recovery and local filesystem operations are not a
multi-instance deployment design. Verify backup/restore regularly: use consistent
MySQL logical backups plus filesystem backups, with off-host retention. Do not back
up a running MySQL data directory with an ordinary filesystem copy.

Before new MySQL writes, rollback means stopping the new app and restoring the old
code/configuration with the untouched SQLite backup and matching files. After new
writes or file changes, reconcile them before rollback to avoid losing new data.

No production data is imported automatically by build, migration, or server startup.