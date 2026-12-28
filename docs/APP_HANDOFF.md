# Zapohteh: application and database handoff

Snapshot of the repository as inspected on December 19, 2026. This document is a source-code map, not a claim about a particular running deployment, its data, or migrations already applied. The application is evolving: check the code and migrations before changing behavior. Historical feature documents sometimes describe superseded flows or SQLite; prefer the current code and newer migration/queue documentation when they conflict.

Throughout this document **ROOT** means the absolute repository path `/Users/yodarango/Desktop/💻 repos/_mine-zapohteh-⚫️/app`. Paths beginning with `ROOT/` resolve under that absolute root. The database appendix contains the migration DDL for every table, including later changes; it describes the schema expected after all checked-in migrations, not a live database inspection. It deliberately does not include user data or credentials.

## 1. What this application is

Zapohteh is a personal learning and reading workspace. It combines AI-generated lessons, imported reading material, a catalog of physical books, and audio recordings in one account. The user can organize this material by subject, read or listen, maintain progress and annotations, ask AI questions, and relate different representations of the same work. Courses and imported material can also be shared or accessed by invited collaborators.

Four concepts are important:

1. **Course**: an AI-generated, chapter-based learning resource. A user supplies a topic and generation preferences; the backend creates the material and supporting assets. The app's home screen lists courses.
2. **Virtual**: a document or web page imported for reading, stored using the same `courses` entity as a generated course. `source='doc'` and `source='web'` identify Virtuals; generated lessons use `source='ai'`. Virtual material types include book, article, essay, and blog. The original source is not a physical book catalog entry.
3. **Book**: an owned physical-book catalog entry, with metadata, cover, reading progress, chapter summaries, private notes, and excerpts. It does not automatically contain the full text of the book.
4. **Audible**: a separately stored audio recording with metadata, playback position, bookmarks, and, for new recordings, matching narration text. It may be created from an upload, a Tanjreen export, a web link, or a Virtual narration. It can exist without a Virtual.

A content-link group can associate at most one Book, Course, Virtual, and Audible. These are related records, not different database views of one row. Links and selected changes synchronize some information, but the individual source files, fine-grained progress, and collaborator state remain distinct. See `ROOT/api/content_links.go`, `ROOT/internal/models/linked_metadata.go`, `ROOT/internal/models/linked_status.go`, `ROOT/LINKED_METADATA.md`, and `ROOT/REVIEWS.md`.

## 2. User journeys and behavior

### Accounts, navigation, and discovery

- Signup, email verification, login, password recovery/change, profile editing, users, and presence are implemented in `ROOT/api/users.go`, `ROOT/api/router.go`, `ROOT/internal/models/user.go`, and `ROOT/internal/models/auth.go`. Email templates are in `ROOT/templates/`. JWT bearer authentication supplies the user identity to protected handlers; a separate API key protects machine-to-machine transformation endpoints. The current token-generation code does not set an expiration claim.
- `ROOT/web/src/App.jsx` defines protected and public routes; `ROOT/web/src/constants/index.js` provides their names. Main destinations are `/` (courses), `/virtuals`, `/audibles`, `/my-library/books`, `/my-library/lists`, `/create`, `/subjects`, `/highlights`, `/notifications`, `/users`, and `/users/me`. Course and Virtual readers are under `/learn/...`; a public share page is under `/share/:token`. Book URLs contain an ID and a cosmetic title slug; lesson routes are title-based.
- The sidebar/topbar and shared controls live under `ROOT/web/src/components/MainLayout/` and `ROOT/web/src/components/shared/`. The topbar's global search searches the current user's accessible notes, lesson highlights, or book excerpts, depending on search kind; see `ROOT/api/global_search.go`. Filters and sorts persist per user and content kind, rather than being exclusively browser-local. Subject filters include descendants. See `ROOT/CONTENT_FILTERS.md` and `ROOT/api/content_filters.go`.
- Presence is app-specific: visible authenticated tabs send heartbeats and the users view displays recent activity. It uses `user_presence`, not a modification of a shared user table. See `ROOT/MYSQL_MIGRATION.md` and `ROOT/web/src/views/users/View.jsx`.

### Creating courses and Virtuals

- The Create view in `ROOT/web/src/views/index/View.jsx` and its components submits background work. Generated courses use an AI-assisted research pipeline that creates an outline, chapter content, sources/bibliography, cover, and optional subject assignments. Research and chapter-writing logic is in `ROOT/internal/models/research.go`; OpenAI integration is in `ROOT/internal/lib/openai.go`.
- A Virtual can be imported from a PDF or web URL. PDF extraction includes text/layout handling and OCR fallback; web extraction uses readable article content and imports images. See `ROOT/internal/models/pdf_import.go`, `ROOT/internal/models/web_import.go`, `ROOT/internal/models/import.go`, and `ROOT/api/learn_from_source.go`. PDF source uploads are limited to 25 MiB in the legacy streaming endpoint; the original PDF can be retained as a private lesson attachment. Optional cleanup and translation may change imported text. The legacy `/api/learn-from-source` and `/api/learn-about` endpoints stream progress; the Create page's persistent jobs have their own API.
- `ROOT/api/course_jobs.go`, `ROOT/api/course_creation_steps.go`, and `ROOT/api/book_creation_jobs.go` implement persisted creation, checkpoints, retries, and review gating. The Create panel combines course/Virtual/book jobs with independently executed Virtual narration and Audible-link jobs. Course/Virtual/book jobs have three global workers and at most one running job per user; work is claimed in submission order. Queued jobs can be canceled; finished entries can be dismissed without deleting created content. Failed or interrupted partially created content can require explicit review before edits. A retry may repeat an external billable request. Run a single server instance: startup recovery is not designed for rolling multi-instance operation. Details and exceptions: `ROOT/CREATION_QUEUE.md`.
- A Virtual owner can request Tanjreen cleanup of the saved document. Cleanup sends the full Markdown to the external service, tracks authenticated callbacks and progress, checks source revision, saves a private backup, and installs the cleaned text in `course_documents.cleaned_content`. The cleaned text supersedes chapter rows for reading; checkpoints are reset and highlights may no longer match. `ROOT/VIRTUAL_CLEANUP.md`, `ROOT/api/virtual_cleanup.go`, and `ROOT/internal/models/virtual_cleanup.go` cover recovery and limits.
- An owner can narrate a Virtual via Tanjreen with a voice, optional translation, and optional speech sanitization. The original Virtual text is not changed by narration. Backend workers track progress, validate the source revision, download finished MP3 and matching speech text, and preserve an existing recording on failure. A synchronization pass can copy the recording and text into an independently stored Audible. See `ROOT/VIRTUAL_NARRATION.md`, `ROOT/AUDIBLES.md`, `ROOT/api/virtual_narration.go`, and `ROOT/internal/models/virtual_narration.go`.

### Reading, annotations, progress, and chat

- The course/Virtual reader in `ROOT/web/src/views/learn/View.jsx` shows Markdown content, chapters or imported text, generated media, notes, highlights, chat, attachments, and reader actions. Course chapter completion uses `reading_progress`; Virtual checkpoints track word position and revision; other tables track start/finished state. `ROOT/internal/models/chapter_storage.go` and `ROOT/CHAPTER_STORAGE.md` explain database-backed chapters and legacy file fallback.
- Users define colored highlight categories, apply them to lesson text, attach notes, and browse highlights across accessible lessons. Separate lesson notes have stored colors and optional comments. Lesson participants and public share visitors can read shared lesson notes as described in `ROOT/NOTES.md`; edit permissions remain constrained. Books have separate owner-private notes and excerpts; excerpts may be associated with a highlight category and page reference. See `ROOT/api/router.go`, `ROOT/api/library_notes.go`, `ROOT/api/library_excerpts.go`, and `ROOT/web/src/views/highlights/View.jsx`.
- The assistant supports lesson conversations and book-specific conversation records, model selection, history, and token accounting where recorded. See `ROOT/api/router.go`, `ROOT/internal/models/chat.go`, `ROOT/internal/models/book_chat.go`, `ROOT/web/src/views/learn/ChatPanel.jsx`, and `ROOT/web/src/views/learn/ChatWidget.jsx`. AI responses, metadata, summaries, and generated images should be treated as suggestions rather than authoritative source material.
- Uploaded lesson assets are owner-managed; accepted collaborators can access them, whereas public share tokens do not authorize private attachments. Supported file types, quotas, preview isolation, and PDF/HTML security limitations are documented in `ROOT/LESSON_FILES.md`; handlers are `ROOT/api/lesson_files.go` and `ROOT/api/lesson_generated_files.go`.

### Physical library

- The library supports manual books and AI-assisted creation from cover photos or bibliographic references. Metadata includes title, author, description, ISBN, publication date, location, cover/original image, and editable chapter summaries. Books can be placed in multiple nested subjects and flat lists. AI can identify metadata, look up/reconstruct covers, research chapter summaries, and suggest subjects. These outputs require review and may incur costs. See `ROOT/LIBRARY.md`, `ROOT/api/library.go`, `ROOT/internal/lib/book_ai.go`, and `ROOT/web/src/views/library/`.
- Book reading tracks a current page, optional total, start and completion states. Excerpts can be entered manually or drafted with local English OCR from an image; the photo is private. A newly saved manual excerpt is proofread by the configured AI path, unlike later edits and photo-backed excerpts. Notes and excerpts are owner-scoped. See `ROOT/api/book_progress.go`, `ROOT/api/library_excerpts.go`, and `ROOT/api/library_notes.go`.
- Per-user author suggestions and statistics use a normalized author registry maintained by database triggers for books, Audibles, and Virtuals, while original author strings remain on content. Generated courses are excluded. See `ROOT/AUTHORS.md` and `ROOT/api/authors.go`.

### Audio, cross-content links, ratings, and organization

- Audibles support uploaded audio and corresponding text, Tanjreen ZIP imports, narration from a public web link, and copies of completed Virtual narration. Audio is private and owner-authenticated; playback downloads the recording and records position and bookmarks. Supported format and upload details are in `ROOT/AUDIBLES.md`; implementations are `ROOT/api/audibles.go`, `ROOT/api/audible_link.go`, `ROOT/api/audible_narration.go`, `ROOT/api/audio_player.go`, and `ROOT/web/src/views/audibles/`.
- Star ratings and completion apply to books, courses, Virtuals, and Audibles. For linked owner-owned items, setting/clearing ratings or completion propagates across the group; progress positions do not. On linking, the latest rating and any completed state are reconciled. Collaborators' personal lesson state is separate. Editing a changed title, author, or subjects can propagate to eligible linked items, subject to validation; linking by itself does not overwrite metadata. A Course has no author. See `ROOT/REVIEWS.md` and `ROOT/LINKED_METADATA.md`.
- Subjects form a per-user hierarchy shared by books, lessons, and Audibles; book lists are separate flat collections. See `ROOT/internal/models/subjects.go`, `ROOT/api/auto_subjects.go`, `ROOT/web/src/views/organization/SubjectsView.jsx`, and `ROOT/web/src/components/shared/CategoryTree.jsx`.

### Sharing, collaboration, and notifications

- A lesson owner can create/revoke a public token, invite an existing user, or respond to a collaboration request from the shared page. Public sharing and accepted collaboration are different access paths. Accepted collaborators can read shared lessons and permitted assets; management actions are owner-restricted. User-specific progress, ratings, highlights, and other state must not be assumed to belong to the owner. See `ROOT/api/share.go`, `ROOT/api/collaborators.go`, `ROOT/api/collaboration_requests.go`, and `ROOT/internal/models/collaborators.go`.
- Notifications cover job outcomes, collaboration requests, and invitation lifecycle; some notification records are produced by MySQL triggers and emails have their own queue. UI: `ROOT/web/src/views/notifications/View.jsx`. Backend: `ROOT/api/notifications.go`, `ROOT/internal/db/migrations/mysql/0002_notification_triggers.sql`, and later migration `0026_creation_queue.sql`.

## 3. Architecture and source map

- **Browser:** React 19, React Router, Vite, Tailwind and local design-system components. Entry point `ROOT/web/src/main.jsx`; routes `ROOT/web/src/App.jsx`; app context `ROOT/web/src/views/context/`; shared widgets `ROOT/web/src/components/` and `ROOT/web/src/ds/`; API helpers `ROOT/web/src/utils/`. `ROOT/web/vite.config.js` defines aliases, port 5014, and development proxy. `ROOT/web/package.json` defines `dev`, `build`, `lint`, and `preview`.
- **Server:** Go `net/http`, standard `http.ServeMux`, MySQL `database/sql`, and hand-written SQL. `ROOT/cmd/main/main.go` connects to the database, checks migrations/backfill, injects the shared repository, starts workers, and serves on `LISTEN_ADDR` or `:8014`. `ROOT/api/router.go` is the authoritative route registry; constants for some older routes are in `ROOT/constants/constants.go`. `ROOT/api/` implements HTTP handlers and job orchestration; `ROOT/internal/models/` contains domain logic and persistence; `ROOT/internal/lib/` contains external-service clients; `ROOT/internal/utils/` contains path, attachment, and HTTP helpers. Shared dependencies are held in `ROOT/repo/repo.go`.
- **Database:** MySQL 8 in Compose, configured by `ROOT/internal/db/db_config.go`. SQL migrations are embedded from `ROOT/internal/db/migrations/mysql/` by `ROOT/internal/db/migrations.go`. `ROOT/internal/db/migrations/` outside the `mysql` subdirectory contains historical SQLite migrations, not the current runtime schema. `ROOT/data/app.db` is not evidence of the current deployed database.
- **External services:** OpenAI for research/chat, classification, images, and related AI tasks; Tanjreen/Tangereen for cleanup, narration and related audio workflows; Morah for image compression; SMTP for mail; Open Library for book-cover lookup. The server also invokes local PDF/OCR utilities and `ffprobe`; see `ROOT/Dockerfile` and `ROOT/internal/lib/`. External AI results and jobs can cost money and can fail independently of locally stored state.
- **Deployment:** `ROOT/docker-compose.yml` mounts MySQL, content, private attachments, creation uploads, and cleanup backups separately; MySQL host port defaults to loopback `3314` and app port to loopback `8014`. `ROOT/Dockerfile` builds frontend, server, migrators and runtime utilities; `ROOT/scripts/deploy.sh` handles deployment. Check actual runtime configuration rather than assuming defaults. Compose's `/app` bind mount and binary paths matter when choosing commands.

## 4. Data, security, and operations

1. **Schema lifecycle:** run `go run ./cmd/migrate` deliberately before starting a newer server. Startup verifies embedded migration checksums and the Audible text backfill; it does not automatically apply SQL. Migration filenames sort lexically (including the two `0018_...` files). MySQL DDL commits implicitly; the migrator uses an advisory lock and a dirty marker. Never edit an applied migration or blindly clear dirty state. See `ROOT/internal/db/migrations.go` and `ROOT/MYSQL_MIGRATION.md`.
2. **Storage is hybrid:** current chapter text and metadata live in MySQL. `CONTENT_DIR` contains course/Virtual images, narration and private image subtrees; `ATTACHMENT_DIR` contains private lesson files and Audible audio; `JOB_UPLOAD_DIR` stores pending private uploads; `VIRTUAL_CLEANUP_BACKUP_DIR` holds private original content. Back up the database and all relevant persistent directories together. Legacy file-backed lessons and image blobs can still require the explicit chapter/image migration tools. See `ROOT/CHAPTER_STORAGE.md`, `ROOT/IMAGE_STORAGE.md`, and `ROOT/LESSON_FILES.md`.
3. **Public media is not private:** `/data/` is an allowlisted compatibility endpoint for certain lesson images and narration; knowing an eligible media URL can grant access. It must not become a general file server. Book/attachment images, database files, Markdown and private attachments have different access boundaries. See `ROOT/SECURITY_STORAGE.md` and `ROOT/api/lesson_assets.go`.
4. **Authorization:** most routes use a JWT, but authorization is additionally resource- and ownership-specific; accepted collaborator access is not the same as ownership and public share access is narrower. The cleanup callback has its own per-job token. Review gating is also enforced on relevant mutation requests in `ROOT/internal/models/auth.go`. Verify each handler instead of assuming all resources share a rule.
5. **Secrets and build review:** configuration names include `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_SECRET`, `OPEN_AI`, `OPENAI_MODEL`, `OPENAI_IMAGE_MODEL`, `TANJREEN_API_URL`, `TANJREEN_API_KEY`, `MORAH_URL`, `MORAH_API_KEY`, SMTP settings, `BASE_URL`, `CONTENT_DIR`, `ATTACHMENT_DIR`, `JOB_UPLOAD_DIR`, `VIRTUAL_CLEANUP_BACKUP_DIR`, `STATIC_PATH`, `LISTEN_ADDR`, and `CORS_ORIGIN`; inspect `ROOT/.env.example` and code for the full configuration and defaults. Do not publish `.env` values. Notably, `ROOT/web/vite.config.js` explicitly defines `TANJREEN_API_KEY` for client-side builds and `ROOT/web/src/constants/index.js` references it; audit the actual built bundle and usage before claiming all Tanjreen credentials are server-only. `ROOT/Dockerfile` also copies `.env` into the image; treat images/build contexts accordingly.
6. **Working locally:** install the Go and Node versions from `ROOT/go.mod` and `ROOT/Dockerfile`; provision an isolated MySQL and required env vars; run the explicit migrator, then `go run ./cmd/main`. In `ROOT/web`, run `npm ci`, `npm run dev`, and `npm run build` as appropriate. No real external service should be assumed available. Schema migration, cleanup, import, AI, and worker commands may mutate data or incur charges; use isolated resources. Repository instructions in `ROOT/AGENTS.md` prohibit adding tests and emoji icons.

## 5. Database: how to read the catalog

The inventory below lists every table created by the checked-in MySQL migrations, plus the migration ledger created by Go. Exact baseline columns, types, keys, foreign keys, checks, defaults, and subsequent ALTERs are reproduced in §6 in chronological order per table. The DDL is an ordered migration history, not a single runnable consolidated `CREATE TABLE`; later changes override earlier definitions. Data backfills, indexes created separately, triggers, and other non-table statements must also be checked in the original SQL. `ROOT/internal/db/migrations/mysql/0035_authors.sql` adds author-maintenance triggers; `0002_notification_triggers.sql` and `0026_creation_queue.sql` govern notifications. Do not infer a foreign key where none is declared: some older ownership relationships are enforced in Go rather than by the schema.

### Accounts and organization

| Table | Purpose and relationships |
|---|---|
| `schema_migrations` | Migrator ledger: file name, checksum, dirty status and application time; created in `ROOT/internal/db/migrations.go`. |
| `users` | Accounts, password hash, verification/status, profile and timestamps. Usernames are case-insensitive after migration 0036. |
| `user_presence` | One last-seen timestamp per user, separate from other apps. |
| `user_content_filters` | Persisted filter text keyed by user and content type. |
| `authors` | Per-user case-insensitive author registry. Content retains author text; nullable owner-scoped `author_id` links support statistics. |
| `subjects` | User-owned colored subject tree, including migration pointer to an old book category; self-referencing owner-scoped parent. |
| `course_subjects` | Many-to-many lessons to subjects. |
| `book_subject_memberships` | Owner-scoped many-to-many books to shared subjects. |
| `audible_subject_memberships` | Owner-scoped many-to-many Audibles to shared subjects; the older `audibles.subject_id` also exists. |
| `book_lists` | User-owned flat named/icon lists for physical books. |
| `book_list_memberships` | Owner-checked join of books and lists. |
| `book_categories`, `book_category_memberships` | Retained legacy book-only hierarchy and memberships for recovery; migrated to shared subjects and no longer used as the active organization model. |

### Lessons, content, and personal state

| Table | Purpose and relationships |
|---|---|
| `courses` | The shared row for generated Courses and imported Virtuals; ownership, title, source, language, cover, share token, author, material type, cleanup and creation-review state. Source determines kind. |
| `course_documents` | One row per database-backed lesson, with bibliography and optional authoritative cleaned document. |
| `course_chapters` | Ordered Markdown chapter text, title, sources and import flag; belongs to `course_documents`. |
| `reading_progress` | Per-user, title-keyed course chapter read state, timestamps and started date; legacy title coupling matters on rename. |
| `virtual_checkpoints` | Per-user Virtual word position, source revision, word count and update time. |
| `virtual_start_dates` | Per-user, per-Virtual start timestamp, separate from revision-sensitive checkpoint. |
| `lesson_completions` | Earlier per-user lesson completion records; compare active code and `asset_read_status` before changing completion logic. |
| `asset_read_status` | Per-user completion timestamp for exactly one book, course/Virtual, or Audible; exclusive nullable targets and per-target uniqueness. |
| `content_reviews` | A user's 1–5 star rating for exactly one book, course/Virtual, or Audible; exclusive target check and uniqueness. |
| `highlights` | User-defined highlight categories/colors. |
| `course_highlights` | User's selected lesson text, chapter, category, optional note, and timestamps. |
| `notes` | Lesson notes attributed to a user, with body, optional color/comment and timestamps. |
| `chat_messages` | Lesson assistant message history by user, lesson, chapter and optional conversation ID; optional token count. |
| `lesson_files` | Private lesson attachment metadata; bytes live in the appropriate filesystem, not this table. |

### Books and audio

| Table | Purpose and relationships |
|---|---|
| `books` | Physical book catalog, metadata, original/reconstructed cover references, JSON chapter summaries, review/queue state, page progress, start time and author link. |
| `library_images` | Owner-scoped cover image metadata and legacy blob field; current images generally live in the private content filesystem. |
| `book_excerpts` | Owner-private excerpt text, optional page reference, highlight association and comment; associated photos live on disk. |
| `book_notes` | Owner-private book notes with color and comment. |
| `book_chat_messages` | Per-book, per-user conversation messages and token usage. |
| `audibles` | Owner's audio metadata, private storage key, optional source Virtual/audio revision, material type, cover, author and narration text. Audio bytes are not in MySQL. |
| `audible_narration_exclusions` | Remembers a deleted narration-derived Audible's Virtual/audio key to avoid recreating the same recording. |
| `audible_bookmarks`, `audible_progress` | Per-user bookmarks and position for an Audible recording, keyed by audio revision. Progress includes start time. |
| `audio_bookmarks`, `audio_progress` | Legacy Virtual/lesson narration player bookmark and progress tables, separately keyed by lesson and audio revision. Do not conflate with Audible-specific tables. |
| `content_links` | Owner's reciprocal group with nullable Book, Course, Virtual and Audible references; unique item references and SET NULL on item deletion. |

### Work, delivery, and collaboration

| Table | Purpose and relationships |
|---|---|
| `course_jobs` | Persistent Course, Virtual, and Book creation queue: source, input/checkpoint JSON, upload path, status, progress, result references, errors and review/retry bookkeeping. Generated active title supports duplicate protection. |
| `course_job_notifications` | Email delivery state, retry count and scheduling for a creation job. |
| `notifications` | Per-user in-app notification/invitation/job outcome state, read/archive times and denormalized display information. |
| `course_collaborators` | Course/Virtual invitations and status, associating a lesson, invited user and inviter. |
| `collaboration_requests` | User requests to join a shared lesson, keyed by lesson/user. |
| `collaboration_emails` | Queued collaboration-related email with recipient, actor, lesson title, retry state. |
| `virtual_cleanups` | Cleanup jobs, revision, hashed callback token, status, progress and active-slot uniqueness. |
| `virtual_narrations` | Virtual narration jobs, source revision, settings, status, output text/audio revision and active-slot uniqueness. |
| `audible_link_jobs` | Independent Tanjreen web-link narration jobs, progress, errors, warning, resulting Audible and dismissal state. |
| `audible_virtual_text_backfill` | Singleton marker for the migration-time Audible narration text backfill; startup requires it complete. |

### Relationship and integrity cautions

- A `courses.id` can mean an AI Course or a Virtual; classify using `source`, not table name. `content_links.course_id` and `.virtual_id` both point at `courses` but represent different product kinds. Book and Audible IDs inhabit separate namespaces.
- Owner-specific composite keys in library membership/cover/author tables enforce some cross-owner boundaries; older tables often rely on handler-level checks. Cascading deletion and SET NULL differ by relation. Inspect §6 before changing deletion or sharing.
- `courses.completed_at` is not interchangeable with a particular user's read-completion record; similarly generation review, cleanup status, read/listen progress, and ratings are independent concepts.
- `course_documents.cleaned_content` can supersede chapter text. Legacy filesystem lessons can lack a `course_documents` row. Backfill and migration state cannot be inferred merely from a table existing.
- `schema_migrations` records migration file checksums, not a complete guarantee against manual schema drift. Check the target database explicitly when exact deployed state matters.

## 6. Complete MySQL table DDL by table

The following appendix is derived from all checked-in MySQL `CREATE TABLE` and `ALTER TABLE` statements, in migration order for each table. Standalone indexes are listed with their table. Consult the named migration for trigger bodies, data changes, and operational prerequisites. A migration can add nullable columns or change a constraint after the original CREATE; read the entire subsection. The `schema_migrations` definition is created in Go and is included separately.
### `schema_migrations`

Created in `ROOT/internal/db/migrations.go`: name VARCHAR(255) PRIMARY KEY, checksum CHAR(64) NOT NULL, dirty BOOLEAN NOT NULL DEFAULT TRUE, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP; ENGINE=InnoDB.

### `users`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE users (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    first_name VARCHAR(255) NOT NULL,
    last_name VARCHAR(255) NOT NULL,
    username VARCHAR(255) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    avatar VARCHAR(255),
    status VARCHAR(10) NOT NULL DEFAULT 'pending',
    verification_code VARCHAR(10),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0036_case_insensitive_usernames.sql`

```sql
ALTER TABLE users MODIFY COLUMN username VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_ci NOT NULL;
```

### `subjects`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE subjects (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL DEFAULT 0,
    name VARCHAR(255) NOT NULL,
    description LONGTEXT,
    color VARCHAR(255) NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE(user_id, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0006_subject_hierarchy_completion.sql`

```sql
ALTER TABLE subjects DROP INDEX user_id, ADD COLUMN parent_id BIGINT NULL, ADD COLUMN legacy_book_category_id BIGINT NULL, ADD UNIQUE KEY subjects_legacy_category (legacy_book_category_id), ADD UNIQUE KEY subjects_owner_id (user_id, id);
```

Source: `ROOT/internal/db/migrations/mysql/0006_subject_hierarchy_completion.sql`

```sql
ALTER TABLE subjects ADD CONSTRAINT subjects_parent_owner FOREIGN KEY (user_id, parent_id) REFERENCES subjects(user_id, id);
```

### `courses`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE courses (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    title VARCHAR(255) NOT NULL,
    description LONGTEXT,
    cover_image_description LONGTEXT,
    cover_image_path VARCHAR(255),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    completed_at DATETIME(6),
    language VARCHAR(255),
    source VARCHAR(10) NOT NULL DEFAULT 'ai',
    share_token VARCHAR(64) UNIQUE,
    UNIQUE(user_id, title)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0016_virtual_material_type.sql`

```sql
ALTER TABLE courses
  ADD COLUMN material_type VARCHAR(10) NULL,
  ADD CONSTRAINT chk_virtual_material_type CHECK (material_type IS NULL OR (source IN ('doc', 'web') AND material_type IN ('book', 'article', 'essay', 'blog')));
```

Source: `ROOT/internal/db/migrations/mysql/0025_virtual_cleaned_status.sql`

```sql
ALTER TABLE courses ADD COLUMN text_cleaned BOOLEAN NOT NULL DEFAULT FALSE;
```

Source: `ROOT/internal/db/migrations/mysql/0027_creation_review.sql`

```sql
ALTER TABLE courses
    ADD COLUMN review_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN creation_job_id BIGINT NULL,
    ADD UNIQUE KEY courses_creation_job (creation_job_id);
```

Source: `ROOT/internal/db/migrations/mysql/0029_content_authors.sql`

```sql
ALTER TABLE courses ADD COLUMN author VARCHAR(500) NOT NULL DEFAULT '';
```

Source: `ROOT/internal/db/migrations/mysql/0035_authors.sql`

```sql
ALTER TABLE courses ADD COLUMN author_id BIGINT NULL, ADD CONSTRAINT virtual_author_fk FOREIGN KEY (user_id, author_id) REFERENCES authors(user_id, id);
```

### `course_subjects`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE course_subjects (
    course_id BIGINT NOT NULL,
    subject_id BIGINT NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY(course_id, subject_id),
    FOREIGN KEY(course_id) REFERENCES courses(id) ON DELETE CASCADE,
    FOREIGN KEY(subject_id) REFERENCES subjects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `chat_messages`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE chat_messages (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    course_id BIGINT NOT NULL,
    chapter LONGTEXT NOT NULL DEFAULT (''),
    role VARCHAR(32) NOT NULL,
    content LONGTEXT NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    FOREIGN KEY(course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0017_chat_conversations.sql`

```sql
ALTER TABLE chat_messages ADD COLUMN conversation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL;
```

Source: `ROOT/internal/db/migrations/mysql/0017_chat_conversations.sql`

```sql
CREATE INDEX idx_chat_conversation ON chat_messages (user_id, course_id, conversation_id, id);
```

Source: `ROOT/internal/db/migrations/mysql/0018_chat_token_usage.sql`

```sql
ALTER TABLE chat_messages ADD COLUMN total_tokens BIGINT NULL DEFAULT NULL;
```

### `highlights`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE highlights (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    label VARCHAR(255) NOT NULL,
    color VARCHAR(255) NOT NULL,
    description LONGTEXT,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `course_highlights`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE course_highlights (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    course_id BIGINT NOT NULL,
    highlight_id BIGINT NOT NULL,
    chapter VARCHAR(255) NOT NULL DEFAULT '',
    text LONGTEXT NOT NULL,
    note LONGTEXT,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    FOREIGN KEY(course_id) REFERENCES courses(id) ON DELETE CASCADE,
    FOREIGN KEY(highlight_id) REFERENCES highlights(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `reading_progress`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE reading_progress (
    user_id BIGINT NOT NULL,
    course_title VARCHAR(255) NOT NULL,
    chapter_index BIGINT NOT NULL DEFAULT 0,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY(user_id, course_title, chapter_index)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0038_content_start_dates.sql`

```sql
ALTER TABLE reading_progress ADD COLUMN started_at DATETIME(6) NULL;
```

### `notes`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE notes (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    course_id BIGINT NOT NULL,
    body LONGTEXT NOT NULL DEFAULT (''),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    FOREIGN KEY(course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0013_note_colors_comments.sql`

```sql
ALTER TABLE notes
    ADD COLUMN color VARCHAR(255) NOT NULL DEFAULT '',
    ADD COLUMN comment_text LONGTEXT NOT NULL DEFAULT ('');
```

### `course_collaborators`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE course_collaborators (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    course_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    invited_by BIGINT NOT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'pending',
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE(course_id, user_id),
    INDEX idx_course_collaborators_user_status(user_id, status),
    FOREIGN KEY(course_id) REFERENCES courses(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(invited_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `course_jobs`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE course_jobs (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    request_key VARCHAR(128) NOT NULL,
    source VARCHAR(10) NOT NULL,
    title VARCHAR(255) NOT NULL DEFAULT '',
    input_json LONGTEXT NOT NULL,
    upload_path LONGTEXT NOT NULL DEFAULT (''),
    status VARCHAR(32) NOT NULL DEFAULT 'queued',
    phase VARCHAR(64) NOT NULL DEFAULT 'queued',
    detail LONGTEXT NOT NULL DEFAULT (''),
    chapters_json LONGTEXT NOT NULL DEFAULT ('[]'),
    completed_json LONGTEXT NOT NULL DEFAULT ('[]'),
    warning LONGTEXT NOT NULL DEFAULT (''),
    error LONGTEXT NOT NULL DEFAULT (''),
    course_title VARCHAR(255) NOT NULL DEFAULT '',
    notify_email BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    active_title VARCHAR(255) COLLATE utf8mb4_0900_bin GENERATED ALWAYS AS
        (CASE WHEN status IN ('queued', 'running') AND title <> '' THEN LOWER(title) ELSE NULL END) STORED,
    UNIQUE(user_id, request_key),
    UNIQUE idx_course_jobs_active_title(user_id, active_title),
    INDEX idx_course_jobs_user(user_id, id DESC),
    INDEX idx_course_jobs_queue(status, id),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0026_creation_queue.sql`

```sql
ALTER TABLE course_jobs
    ADD COLUMN checkpoint_json LONGTEXT NOT NULL DEFAULT ('{}'),
    ADD COLUMN result_book_id BIGINT NULL,
    ADD COLUMN dismissed BOOLEAN NOT NULL DEFAULT FALSE,
    MODIFY COLUMN active_title VARCHAR(255) COLLATE utf8mb4_0900_bin GENERATED ALWAYS AS
        (CASE WHEN source <> 'book' AND status IN ('queued', 'running') AND title <> '' THEN LOWER(title) ELSE NULL END) STORED;
```

### `course_job_notifications`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE course_job_notifications (
    job_id BIGINT NOT NULL PRIMARY KEY,
    status VARCHAR(32) NOT NULL DEFAULT 'pending',
    attempts BIGINT NOT NULL DEFAULT 0,
    next_attempt_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    last_error LONGTEXT NOT NULL DEFAULT (''),
    INDEX idx_course_notifications_queue(status, next_attempt_at, job_id),
    FOREIGN KEY(job_id) REFERENCES course_jobs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `notifications`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE notifications (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    type VARCHAR(32) NOT NULL CHECK(type IN ('invitation','course_succeeded','course_failed','course_interrupted')),
    job_id BIGINT UNIQUE,
    invitation_id BIGINT,
    course_id BIGINT,
    course_title VARCHAR(255) NOT NULL DEFAULT '',
    actor_username VARCHAR(255) NOT NULL DEFAULT '',
    invitation_status VARCHAR(16) NOT NULL DEFAULT '',
    read_at DATETIME(6),
    archived_at DATETIME(6),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX idx_notifications_inbox(user_id, archived_at, id DESC),
    INDEX idx_notifications_unread(user_id, read_at, archived_at),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0009_collaboration_requests.sql`

```sql
ALTER TABLE notifications DROP CHECK notifications_chk_1;
```

Source: `ROOT/internal/db/migrations/mysql/0009_collaboration_requests.sql`

```sql
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN ('invitation','collaboration_request','course_succeeded','course_failed','course_interrupted'));
```

### `virtual_checkpoints`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE virtual_checkpoints (
    user_id BIGINT NOT NULL,
    course_id BIGINT NOT NULL,
    revision VARCHAR(128) NOT NULL,
    word_index BIGINT NOT NULL CHECK(word_index >= 0),
    word_count BIGINT NOT NULL,
    CHECK(word_count > word_index),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY(user_id, course_id),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `virtual_cleanups`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE virtual_cleanups (
    id VARCHAR(128) NOT NULL PRIMARY KEY,
    course_id BIGINT NOT NULL,
    revision VARCHAR(128) NOT NULL,
    token_hash VARCHAR(128) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'running',
    error LONGTEXT NOT NULL DEFAULT (''),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    progress BIGINT NOT NULL DEFAULT 0,
    phase VARCHAR(64) NOT NULL DEFAULT 'queued',
    remaining_seconds BIGINT,
    active_slot TINYINT GENERATED ALWAYS AS (CASE WHEN status = 'running' THEN 1 ELSE NULL END) STORED,
    UNIQUE(course_id, active_slot),
    FOREIGN KEY(course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `virtual_narrations`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE virtual_narrations (
    id VARCHAR(128) NOT NULL PRIMARY KEY,
    course_id BIGINT NOT NULL,
    revision VARCHAR(128) NOT NULL,
    content LONGTEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'running',
    phase VARCHAR(64) NOT NULL DEFAULT 'queued',
    progress BIGINT NOT NULL DEFAULT 0,
    remaining_seconds BIGINT,
    error LONGTEXT NOT NULL DEFAULT (''),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    voice VARCHAR(64) NOT NULL DEFAULT 'echo',
    language VARCHAR(255) NOT NULL DEFAULT '',
    sanitize BOOLEAN NOT NULL DEFAULT FALSE,
    active_slot TINYINT GENERATED ALWAYS AS (CASE WHEN status = 'running' THEN 1 ELSE NULL END) STORED,
    UNIQUE(course_id, active_slot),
    FOREIGN KEY(course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0031_narration_queue.sql`

```sql
ALTER TABLE virtual_narrations ADD COLUMN dismissed BOOLEAN NOT NULL DEFAULT FALSE;
```

Source: `ROOT/internal/db/migrations/mysql/0033_audible_narrated_text.sql`

```sql
ALTER TABLE virtual_narrations ADD COLUMN narrated_text LONGTEXT NULL, ADD COLUMN installed_audio_key VARCHAR(255) NULL;
```

### `audio_bookmarks`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE audio_bookmarks (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    course_id BIGINT NOT NULL,
    audio_key VARCHAR(255) NOT NULL,
    position_seconds DOUBLE NOT NULL CHECK(position_seconds >= 0),
    label LONGTEXT NOT NULL DEFAULT (''),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX audio_bookmarks_lookup(user_id, course_id, audio_key, position_seconds),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `audio_progress`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE audio_progress (
    user_id BIGINT NOT NULL,
    course_id BIGINT NOT NULL,
    audio_key VARCHAR(255) NOT NULL,
    position_seconds DOUBLE NOT NULL CHECK(position_seconds >= 0),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY(user_id, course_id, audio_key),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `lesson_completions`

Source: `ROOT/internal/db/migrations/mysql/0001_baseline.sql`

```sql
CREATE TABLE lesson_completions (
    user_id BIGINT NOT NULL,
    course_id BIGINT NOT NULL,
    completed_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY(user_id, course_id),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `lesson_files`

Source: `ROOT/internal/db/migrations/mysql/0003_lesson_files.sql`

```sql
CREATE TABLE lesson_files (
    id CHAR(32) NOT NULL PRIMARY KEY,
    course_id BIGINT NOT NULL,
    uploaded_by BIGINT NOT NULL,
    name VARCHAR(255) NOT NULL,
    extension VARCHAR(10) NOT NULL,
    size_bytes BIGINT NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX lesson_files_course (course_id, created_at),
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
    FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `library_images`

Source: `ROOT/internal/db/migrations/mysql/0004_library.sql`

```sql
CREATE TABLE library_images (
    id CHAR(32) NOT NULL PRIMARY KEY,
    user_id BIGINT NOT NULL,
    kind VARCHAR(20) NOT NULL,
    image_data MEDIUMBLOB NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE (user_id, id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0011_library_image_files.sql`

```sql
ALTER TABLE library_images ADD COLUMN size_bytes BIGINT NOT NULL DEFAULT 0;
```

### `books`

Source: `ROOT/internal/db/migrations/mysql/0004_library.sql`

```sql
CREATE TABLE books (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    title VARCHAR(500) NOT NULL,
    author VARCHAR(500) NOT NULL,
    description TEXT NOT NULL,
    isbn VARCHAR(20) NOT NULL DEFAULT '',
    publication_date VARCHAR(10) NOT NULL DEFAULT '',
    location VARCHAR(500) NOT NULL DEFAULT '',
    cover_image_id CHAR(32),
    original_image_id CHAR(32),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE (user_id, id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, cover_image_id) REFERENCES library_images(user_id, id),
    FOREIGN KEY (user_id, original_image_id) REFERENCES library_images(user_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0007_book_chapter_summaries.sql`

```sql
ALTER TABLE books ADD COLUMN chapter_summaries JSON NULL;
```

Source: `ROOT/internal/db/migrations/mysql/0010_book_review.sql`

```sql
ALTER TABLE books ADD COLUMN review_required BOOLEAN NOT NULL DEFAULT FALSE, ADD COLUMN review_warning TEXT NULL, ADD COLUMN batch_key CHAR(36) NULL, ADD UNIQUE KEY books_batch_key (user_id, batch_key);
```

Source: `ROOT/internal/db/migrations/mysql/0021_book_reading_progress.sql`

```sql
ALTER TABLE books ADD COLUMN reading_started BOOLEAN NOT NULL DEFAULT FALSE, ADD COLUMN current_page INT NOT NULL DEFAULT 0, ADD COLUMN total_pages INT NULL;
```

Source: `ROOT/internal/db/migrations/mysql/0035_authors.sql`

```sql
ALTER TABLE books ADD COLUMN author_id BIGINT NULL, ADD CONSTRAINT book_author_fk FOREIGN KEY (user_id, author_id) REFERENCES authors(user_id, id);
```

Source: `ROOT/internal/db/migrations/mysql/0038_content_start_dates.sql`

```sql
ALTER TABLE books ADD COLUMN started_at DATETIME(6) NULL;
```

### `book_categories`

Source: `ROOT/internal/db/migrations/mysql/0004_library.sql`

```sql
CREATE TABLE book_categories (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    color CHAR(7) NOT NULL,
    parent_id BIGINT,
    UNIQUE (user_id, id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, parent_id) REFERENCES book_categories(user_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `book_lists`

Source: `ROOT/internal/db/migrations/mysql/0004_library.sql`

```sql
CREATE TABLE book_lists (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    icon VARCHAR(64) NOT NULL,
    UNIQUE (user_id, id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `book_category_memberships`

Source: `ROOT/internal/db/migrations/mysql/0004_library.sql`

```sql
CREATE TABLE book_category_memberships (
    user_id BIGINT NOT NULL,
    book_id BIGINT NOT NULL,
    category_id BIGINT NOT NULL,
    PRIMARY KEY (book_id, category_id),
    FOREIGN KEY (user_id, book_id) REFERENCES books(user_id, id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, category_id) REFERENCES book_categories(user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `book_list_memberships`

Source: `ROOT/internal/db/migrations/mysql/0004_library.sql`

```sql
CREATE TABLE book_list_memberships (
    user_id BIGINT NOT NULL,
    book_id BIGINT NOT NULL,
    list_id BIGINT NOT NULL,
    PRIMARY KEY (book_id, list_id),
    FOREIGN KEY (user_id, book_id) REFERENCES books(user_id, id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, list_id) REFERENCES book_lists(user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `content_reviews`

Source: `ROOT/internal/db/migrations/mysql/0005_content_reviews.sql`

```sql
CREATE TABLE content_reviews (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    book_id BIGINT,
    course_id BIGINT,
    rating DECIMAL(2,1) NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    CONSTRAINT review_rating_range CHECK (rating >= 1.0 AND rating <= 5.0),
    CONSTRAINT review_single_target CHECK ((book_id IS NOT NULL AND course_id IS NULL) OR (book_id IS NULL AND course_id IS NOT NULL)),
    UNIQUE (user_id, book_id),
    UNIQUE (user_id, course_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0018_audibles.sql`

```sql
ALTER TABLE content_reviews DROP CHECK review_single_target, ADD COLUMN audible_id BIGINT NULL, ADD CONSTRAINT review_single_target CHECK ((book_id IS NOT NULL) + (course_id IS NOT NULL) + (audible_id IS NOT NULL) = 1), ADD UNIQUE KEY review_audible (user_id,audible_id), ADD CONSTRAINT review_audible_fk FOREIGN KEY (audible_id) REFERENCES audibles(id) ON DELETE CASCADE;
```

### `book_subject_memberships`

Source: `ROOT/internal/db/migrations/mysql/0006_subject_hierarchy_completion.sql`

```sql
CREATE TABLE book_subject_memberships (
    user_id BIGINT NOT NULL,
    book_id BIGINT NOT NULL,
    subject_id BIGINT NOT NULL,
    PRIMARY KEY (book_id, subject_id),
    FOREIGN KEY (user_id, book_id) REFERENCES books(user_id, id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, subject_id) REFERENCES subjects(user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `asset_read_status`

Source: `ROOT/internal/db/migrations/mysql/0006_subject_hierarchy_completion.sql`

```sql
CREATE TABLE asset_read_status (
    user_id BIGINT NOT NULL,
    book_id BIGINT NULL,
    course_id BIGINT NULL,
    completed_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE KEY read_book (user_id, book_id),
    UNIQUE KEY read_course (user_id, course_id),
    CONSTRAINT read_single_asset CHECK ((book_id IS NULL) <> (course_id IS NULL)),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0018_audibles.sql`

```sql
ALTER TABLE asset_read_status DROP CHECK read_single_asset, ADD COLUMN audible_id BIGINT NULL, ADD CONSTRAINT read_single_asset CHECK ((book_id IS NOT NULL) + (course_id IS NOT NULL) + (audible_id IS NOT NULL) = 1), ADD UNIQUE KEY read_audible (user_id,audible_id), ADD CONSTRAINT read_audible_fk FOREIGN KEY (audible_id) REFERENCES audibles(id) ON DELETE CASCADE;
```

### `book_excerpts`

Source: `ROOT/internal/db/migrations/mysql/0008_book_excerpts.sql`

```sql
CREATE TABLE book_excerpts (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    book_id BIGINT NOT NULL,
    content TEXT NOT NULL,
    page_reference VARCHAR(100) NOT NULL DEFAULT '',
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    INDEX (user_id, book_id, id),
    FOREIGN KEY (user_id, book_id) REFERENCES books(user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0015_excerpt_highlights_comments.sql`

```sql
ALTER TABLE book_excerpts
    ADD COLUMN highlight_id BIGINT NULL,
    ADD COLUMN comment_text LONGTEXT NOT NULL DEFAULT (''),
    ADD CONSTRAINT fk_book_excerpt_highlight FOREIGN KEY (highlight_id) REFERENCES highlights(id) ON DELETE SET NULL;
```

### `collaboration_requests`

Source: `ROOT/internal/db/migrations/mysql/0009_collaboration_requests.sql`

```sql
CREATE TABLE collaboration_requests (
    course_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (course_id, user_id),
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `collaboration_emails`

Source: `ROOT/internal/db/migrations/mysql/0009_collaboration_requests.sql`

```sql
CREATE TABLE collaboration_emails (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    kind VARCHAR(16) NOT NULL,
    actor_username VARCHAR(255) NOT NULL,
    course_title VARCHAR(255) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    attempts INT NOT NULL DEFAULT 0,
    next_attempt_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    last_error LONGTEXT NOT NULL DEFAULT (''),
    INDEX idx_collaboration_emails_queue (status, next_attempt_at, id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `course_documents`

Source: `ROOT/internal/db/migrations/mysql/0012_course_chapter_text.sql`

```sql
CREATE TABLE course_documents (
    course_id BIGINT NOT NULL PRIMARY KEY,
    bibliography LONGTEXT,
    cleaned_content LONGTEXT,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `course_chapters`

Source: `ROOT/internal/db/migrations/mysql/0012_course_chapter_text.sql`

```sql
CREATE TABLE course_chapters (
    course_id BIGINT NOT NULL,
    chapter_index INT NOT NULL,
    title LONGTEXT NOT NULL,
    content LONGTEXT,
    sources LONGTEXT,
    imported BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (course_id, chapter_index),
    FOREIGN KEY (course_id) REFERENCES course_documents(course_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `book_notes`

Source: `ROOT/internal/db/migrations/mysql/0014_book_notes.sql`

```sql
CREATE TABLE book_notes (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    book_id BIGINT NOT NULL,
    body LONGTEXT NOT NULL DEFAULT (''),
    color VARCHAR(255) NOT NULL DEFAULT '',
    comment_text LONGTEXT NOT NULL DEFAULT (''),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    INDEX (user_id, book_id, updated_at),
    FOREIGN KEY (user_id, book_id) REFERENCES books(user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `audibles`

Source: `ROOT/internal/db/migrations/mysql/0018_audibles.sql`

```sql
CREATE TABLE audibles (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    title VARCHAR(500) NOT NULL,
    material_type VARCHAR(10) NULL,
    subject_id BIGINT NULL,
    source_virtual_id BIGINT NULL,
    source_audio_key VARCHAR(255) NULL,
    storage_key CHAR(32) NOT NULL,
    media_type VARCHAR(100) NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    CONSTRAINT audible_type CHECK (material_type IN ('book','article','blog')),
    UNIQUE KEY audible_storage (storage_key),
    UNIQUE KEY audible_source_virtual (source_virtual_id),
    UNIQUE KEY audible_owner_id (user_id,id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, subject_id) REFERENCES subjects(user_id, id),
    FOREIGN KEY (source_virtual_id) REFERENCES courses(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0022_audible_covers.sql`

```sql
ALTER TABLE audibles ADD COLUMN cover_image_path VARCHAR(255) NULL;
```

Source: `ROOT/internal/db/migrations/mysql/0029_content_authors.sql`

```sql
ALTER TABLE audibles ADD COLUMN author VARCHAR(500) NOT NULL DEFAULT '';
```

Source: `ROOT/internal/db/migrations/mysql/0033_audible_narrated_text.sql`

```sql
ALTER TABLE audibles ADD COLUMN narrated_text LONGTEXT NULL;
```

Source: `ROOT/internal/db/migrations/mysql/0035_authors.sql`

```sql
ALTER TABLE audibles ADD COLUMN author_id BIGINT NULL, ADD CONSTRAINT audible_author_fk FOREIGN KEY (user_id, author_id) REFERENCES authors(user_id, id);
```

### `audible_narration_exclusions`

Source: `ROOT/internal/db/migrations/mysql/0018_audibles.sql`

```sql
CREATE TABLE audible_narration_exclusions (
    virtual_id BIGINT NOT NULL PRIMARY KEY,
    audio_key VARCHAR(255) NOT NULL,
    FOREIGN KEY (virtual_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `content_links`

Source: `ROOT/internal/db/migrations/mysql/0019_content_links.sql`

```sql
CREATE TABLE content_links (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    book_id BIGINT NULL,
    course_id BIGINT NULL,
    virtual_id BIGINT NULL,
    audible_id BIGINT NULL,
    UNIQUE KEY link_book (book_id),
    UNIQUE KEY link_course (course_id),
    UNIQUE KEY link_virtual (virtual_id),
    UNIQUE KEY link_audible (audible_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE SET NULL,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL,
    FOREIGN KEY (virtual_id) REFERENCES courses(id) ON DELETE SET NULL,
    FOREIGN KEY (audible_id) REFERENCES audibles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `audible_bookmarks`

Source: `ROOT/internal/db/migrations/mysql/0020_audible_player.sql`

```sql
CREATE TABLE audible_bookmarks (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    audible_id BIGINT NOT NULL,
    audio_key VARCHAR(255) NOT NULL,
    position_seconds DOUBLE NOT NULL CHECK (position_seconds >= 0),
    label LONGTEXT NOT NULL DEFAULT (''),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX audible_bookmarks_lookup (user_id, audible_id, audio_key, position_seconds),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (audible_id) REFERENCES audibles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `audible_progress`

Source: `ROOT/internal/db/migrations/mysql/0020_audible_player.sql`

```sql
CREATE TABLE audible_progress (
    user_id BIGINT NOT NULL,
    audible_id BIGINT NOT NULL,
    audio_key VARCHAR(255) NOT NULL,
    position_seconds DOUBLE NOT NULL CHECK (position_seconds >= 0),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (user_id, audible_id, audio_key),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (audible_id) REFERENCES audibles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

Source: `ROOT/internal/db/migrations/mysql/0038_content_start_dates.sql`

```sql
ALTER TABLE audible_progress ADD COLUMN started_at DATETIME(6) NULL;
```

### `audible_subject_memberships`

Source: `ROOT/internal/db/migrations/mysql/0023_audible_subjects.sql`

```sql
CREATE TABLE audible_subject_memberships (
    user_id BIGINT NOT NULL,
    audible_id BIGINT NOT NULL,
    subject_id BIGINT NOT NULL,
    PRIMARY KEY (audible_id, subject_id),
    FOREIGN KEY (user_id, audible_id) REFERENCES audibles(user_id, id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, subject_id) REFERENCES subjects(user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `user_presence`

Source: `ROOT/internal/db/migrations/mysql/0024_user_presence.sql`

```sql
CREATE TABLE user_presence (
    user_id BIGINT NOT NULL PRIMARY KEY,
    last_seen DATETIME NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `user_content_filters`

Source: `ROOT/internal/db/migrations/mysql/0028_content_filters.sql`

```sql
CREATE TABLE user_content_filters (
    user_id BIGINT NOT NULL,
    content_type VARCHAR(32) NOT NULL,
    filters JSON NOT NULL,
    PRIMARY KEY (user_id, content_type),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `audible_link_jobs`

Source: `ROOT/internal/db/migrations/mysql/0032_audible_link_jobs.sql`

```sql
CREATE TABLE audible_link_jobs (
    id CHAR(32) NOT NULL PRIMARY KEY,
    user_id BIGINT NOT NULL,
    url VARCHAR(4096) NOT NULL,
    title VARCHAR(500) NOT NULL DEFAULT '',
    author VARCHAR(500) NOT NULL DEFAULT '',
    status VARCHAR(32) NOT NULL DEFAULT 'running',
    phase VARCHAR(64) NOT NULL DEFAULT 'queued',
    progress INT NOT NULL DEFAULT 0,
    remaining_seconds BIGINT NULL,
    error TEXT NOT NULL,
    warning TEXT NOT NULL,
    audible_id BIGINT NULL,
    dismissed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX (user_id, dismissed, created_at),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (audible_id) REFERENCES audibles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `audible_virtual_text_backfill`

Source: `ROOT/internal/db/migrations/mysql/0034_audible_virtual_text_backfill.sql`

```sql
CREATE TABLE audible_virtual_text_backfill (
    id TINYINT NOT NULL PRIMARY KEY,
    completed BOOLEAN NOT NULL DEFAULT FALSE,
    completed_at DATETIME(6) NULL,
    CONSTRAINT audible_virtual_text_backfill_singleton CHECK (id = 1)
) ENGINE=InnoDB;
```

### `authors`

Source: `ROOT/internal/db/migrations/mysql/0035_authors.sql`

```sql
CREATE TABLE authors (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    name VARCHAR(500) COLLATE utf8mb4_0900_as_ci NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE KEY author_name (user_id, name),
    UNIQUE KEY author_owner_id (user_id, id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `book_chat_messages`

Source: `ROOT/internal/db/migrations/mysql/0037_book_chat_messages.sql`

```sql
CREATE TABLE book_chat_messages (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    book_id BIGINT NOT NULL,
    conversation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL,
    role VARCHAR(20) NOT NULL,
    content LONGTEXT NOT NULL,
    total_tokens BIGINT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX idx_book_chat_conversation (user_id, book_id, conversation_id, id),
    FOREIGN KEY (user_id, book_id) REFERENCES books(user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```

### `virtual_start_dates`

Source: `ROOT/internal/db/migrations/mysql/0038_content_start_dates.sql`

```sql
CREATE TABLE virtual_start_dates (
    user_id BIGINT NOT NULL,
    course_id BIGINT NOT NULL,
    started_at DATETIME(6) NULL,
    PRIMARY KEY (user_id, course_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
```
