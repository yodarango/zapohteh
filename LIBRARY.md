# My Library

My Library (`/my-library`) catalogs physical books independently of courses and
virtuals. Books have a required title and author, description, optional ISBN,
optional publication date (year, year/month, or full date), optional cover, and
optional free-text shelf location. Books share the subjects used by courses and
Virtuals and may belong to multiple nested subjects and multiple flat lists.
Manage subject hierarchy in Organization. Parent filters include descendants.
List icons use Ionicons; subjects have colors and optional parents.

## Deployment

Apply the new MySQL migration before restarting the updated backend:

```sh
go run ./cmd/migrate
```

Migration `0006_subject_hierarchy_completion.sql` copies existing book categories
and memberships into shared subjects. A uniquely matching top-level book category
and subject are merged; other same-name categories are retained separately. Legacy
tables are retained for recovery, but are no longer used by the application. Back up
MySQL before migrating; migrations are not automatically reversible. Read status
is tracked per user separately from checkpoints and chapter progress.

Build the frontend with `npm run build` from the `web` directory. No new dependency
or storage volume is required.

Library covers are verified, re-encoded PNGs stored in MySQL's `library_images`
table, not the publicly served content directory. Database backups therefore
include book records and covers. Fetching images requires the same bearer
authentication and owner checks as editing a book; credentials never appear in
image URLs. Foreign keys also enforce owner consistency for covers and memberships.

Uploads accept JPEG/PNG up to 10 MB and 20 megapixels. Export HEIC or WebP photos to
JPEG/PNG first. Image storage is limited to 500 MB per user. Unreferenced image
previews older than 24 hours are pruned on the user's next image upload/generation;
images referenced as a saved book's thumbnail or original photograph are retained.
Deleting a subject/list removes memberships, never books. A subject with children
must have those children moved or deleted before it can be removed.

## AI setup and behavior

The default creation tab accepts a cover photo, then performs two separate steps:

1. Identify metadata using the existing server-side OpenAI Responses integration
   with image input and a strict JSON schema.
2. Reconstruct a portrait PNG using the original photo as input to image editing.

The user reviews and edits the result before saving. ISBN checksums and date
formats are validated; unknown or invalid AI edition data stays blank. Edition
identity and generated artwork are not guaranteed correct. The UI labels AI
reconstructions/artistic covers and preserves the uploaded photograph. A separate,
explicit checkbox permits original artistic cover artwork for old books without
an illustrated cover. Generation failures do not discard identified metadata.

Use the existing `OPEN_AI`, `OPENAI_MODEL`, `OPENAI_IMAGE_MODEL`,
`OPENAI_RESPONSES_URL`, and `OPENAI_IMAGE_URL` configuration. The configured text
model must support image input and structured outputs; the image model must support
reference-image editing, PNG output, and portrait `1024x1536` images. Optionally set
`OPENAI_IMAGE_EDIT_URL` to override the edit endpoint; otherwise it is derived from
the existing generation endpoint by replacing `/generations` with `/edits`.
API keys remain server-side. Photos are sent to the configured AI provider only
when the user chooses identification or cover generation.

AI requests are limited to one concurrent library request per user per server
process and have a four-minute timeout per step. These are foreground requests:
keep the dialog open until processing finishes. Manual creation never requires AI.

## API

All routes are authenticated and owner-scoped:

- `GET /api/library`: books, shared subjects (in `categories`), memberships, lists, allowed list icons.
- `POST /api/library/books`; `PUT`/`DELETE /api/library/books/{id}`.
- `POST /api/library/groups/lists` and `PUT`/`DELETE /api/library/groups/lists/{id}`.
- `POST /api/library/images`: multipart `file`; `GET /api/library/images/{id}`.
- `POST /api/library/ai/identify`: JSON `{ "imageId": "..." }`.
- `POST /api/library/ai/cover`: JSON `imageId`, `title`, `author`, `artistic`.

Hierarchy and membership edits serialize on the owner row to prevent concurrent
subject moves introducing cycles. Subject filtering includes descendants.