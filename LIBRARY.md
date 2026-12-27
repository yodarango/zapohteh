# Book reading progress

Migration `0048_book_reading_time.sql` adds per-book reading timer sessions; back
up MySQL and run `go run ./cmd/migrate` before restarting the backend. Reading
mode starts the timer automatically and offers a pause/resume button. Time is
checkpointed periodically, on pause and when leaving the page. The timer counts
while reading mode remains open, including in a background tab; pause it to stop
counting. Pending checkpoints are retried on return if a save fails. The time is
shown only in reading mode and is independent of page and completion status.

Run `go run ./cmd/migrate` before restarting the backend after upgrading. Migration
0021 adds per-book reading progress; existing read statuses are preserved.
The book status button cycles from not started to in progress to finished and
back to not started. Resetting clears the current page but keeps the total.
On the book page, set the total number of pages in Other details and drag the
progress bar in the main content to set the current page. Progress saves after
two seconds; other details save after three seconds. If the total is unknown,
the bar uses 800 pages and saves that total when progress is changed.
The library's edit dialog still uses its Save changes button.
Changing the current page starts the book. Reaching the last page marks it
finished, including linked content. Moving progress back before the last page
returns it to in progress and clears linked finished status. The library filter
can show not-started, in-progress, or finished books separately.

Migration `0044_content_status.sql` adds a stored `status` column to `books`,
`courses` (which also stores Virtuals), and `audibles` with the values
`awaiting review`, `not started`, `in progress`, and `complete`. Existing rows are
backfilled from their current state, and triggers keep the column synchronized with
review gates, reading/listening progress, and `asset_read_status` completion.

# My Library

For the current create-page queue and deployment instructions, see
`CREATION_QUEUE.md`. The older browser-batch descriptions below describe the
previous workflow; cover and reference creation on the Create page now run as
server-side jobs.

My Library catalogs physical books independently of courses and
virtuals. Books have a required title and author, description, optional ISBN,
optional publication date (year, year/month, or full date), optional cover, and
an optional fixed shelf location. Shelves represent physical shelves or
bookcases and are managed under My Library → Shelves; each shelf has a label,
searchable Ionicons icon, description, and any number of ordered sections.
A book's location is chosen from the custom shelf/section selector and points at
one shelf plus an optional section of that shelf. Deleting a shelf or section
never deletes books; their location assignment is cleared. Migration
`0042_book_shelves.sql` (run `go run ./cmd/migrate` before restarting) adds
`book_shelves`, `book_shelf_sections`, and nullable `books.shelf_id` /
`books.shelf_section_id`. Legacy free-text `books.location` values are retained
read-only and still shown when no shelf is assigned. Books share the subjects
used by courses and Virtuals and may belong to multiple nested subjects and
multiple flat lists. Manage subject hierarchy in Organization. Parent filters
include descendants. List and shelf icons use the searchable Ionicons 7.1.0
catalog and each list or shelf stores an icon color; subjects have colors and
optional parents. Migration `0043_list_shelf_colors.sql` (run
`go run ./cmd/migrate` before restarting) adds the `color` columns to
`book_lists` and `book_shelves` with a default of `#2f6bff`.
The My Library navigation expands to Books (`/my-library/books`), Lists
(`/my-library/lists`), and Shelves (`/my-library/shelves`); older `/my-library`
links redirect to Books.
Each book opens on its own `/my-library/{id}-{title}` page, with chapter summaries
and a details panel. Book URLs use the ID for lookup, so duplicate or renamed titles
do not collide. Chapter summaries can be edited or added manually; no chapter reading
progress is tracked.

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
Migration `0007_book_chapter_summaries.sql` adds optional chapter summaries; existing
books remain unchanged and can generate or add summaries from their edit form.
Migration `0008_book_excerpts.sql` adds private, per-book excerpts; deleting a book
also deletes its excerpts. Include MySQL in regular backups.

Migration `0010_book_review.sql` adds the review state used by opt-in batch
processing. Run `go run ./cmd/migrate` before starting the updated backend. On the
book creation page, enable Batch processing to queue JPEG/PNG covers. Processing is
sequential in the browser; keep the page open until all items finish. Failed items
retain their photo and completed steps for retry while the page remains open. Leaving
or refreshing loses unfinished queue entries. AI requests and image compression may
incur costs even when an item is retried or discarded.

Successfully processed books are saved automatically with a Review badge. Open a
book to inspect its proposed metadata, cover, warnings and chapter summaries; mark
it reviewed to unlock editing, excerpts, ratings and read status, or discard it to
delete the book and its unshared stored cover and original image. Existing books and
the default single-photo workflow are unchanged.

New books offer automatic AI chapter research, enabled by default for manual,
single-cover, cover-batch and reference creation. Turn the switch off before
starting to skip it. Existing chapter entries are preserved rather than replaced.
Single-book creation still saves the book if research fails; queued items can be
retried. Research may return no chapters when the edition cannot be verified.

New books, courses and Virtuals offer automatic subject selection, enabled by
default. After a book is saved, its title, author, description, ISBN, publication
date, existing subject IDs, and the complete subject hierarchy are sent together
to the configured AI provider. AI suggestions are limited to leaf subjects, at
most three subjects total including manual selections, and no siblings (including
root subjects). Existing manual selections are preserved, even if they already
exceed the limit or violate those rules; no conflicting suggestions are added.
Course and Virtual classification still traverses one level at a time and chooses
at most five leaves in addition to manual selections. AI suggestions may be
inaccurate and can be edited afterward. Book classification runs in a separate
request; keep the creation page open until it finishes. Batch photos are
classified sequentially while their queue remains open. Classification failure
does not delete the created item; choose subjects manually if it fails. AI calls
may incur costs.

Build the frontend with `npm run build` from the `web` directory. Photo-to-text uses
the local `tesseract` executable and its English (`eng`) language data, the same OCR
engine as the PDF import fallback. Install both for local Go development; the Docker
runtime installs them when rebuilt. Excerpt photos use the private image directory
under `CONTENT_DIR`; back up both content and MySQL.

Migration `0015_excerpt_highlights_comments.sql` adds an optional highlight
category and Markdown footer comment to each excerpt. Apply it with
`go run ./cmd/migrate` before restarting the backend. The excerpt inherits the
highlight's current color; deleting the highlight clears the association without
deleting the excerpt or comment. Footer edits require Save.

On a book page, the Excerpts tab supports manual entry, editing, deletion, and an
optional page reference. A JPEG/PNG photo can fill
the draft using local English OCR; review and correct the text before saving. The
photo is processed locally for OCR, not sent to an AI provider. When a new manually
entered excerpt is saved, its text is sent to OpenAI's `gpt-6-luna` for corrections
to grammar, sentence structure and coherence before storage. The AI may rephrase
the excerpt for clarity. Photo-backed excerpts and later edits are saved without an AI pass.
AI can make mistakes; review the result and edit it if needed. If proofreading fails,
the excerpt is not saved and the draft remains available to retry. Proofreading requires
`OPEN_AI` and access to the model and may incur API costs. When saved, the photo is verified
and sent to the configured Morah service for WebP compression under
`CONTENT_DIR/user_<id>/images/private/book_<id>/excerpts/<excerpt id>.webp`.
This private subtree is not served by the public media route. Cancelling the draft does not save the photo. Removing an excerpt
or book removes its photo files on a best-effort basis; storage errors are logged.
Photos discarded before this feature cannot be recovered. Other languages are not
supported by this OCR configuration. If OCR is unavailable, manual entry still works.

Library cover photographs and AI-generated covers are verified, compressed WebP images stored under
`CONTENT_DIR/user_<id>/images/private/library/`. MySQL stores image metadata, not
new image bytes. Back up both the database and content directory. Fetching images requires the same bearer
authentication and owner checks as editing a book; credentials never appear in
image URLs. Foreign keys also enforce owner consistency for covers and memberships.

Book cover and excerpt uploads accept JPEG/PNG. Photos exceeding 4 MiB, 2 megapixels,
or 4096 pixels on either side are resized and encoded as JPEG in the browser before
upload, including photos whose original file size is below the server limit. Smaller
photos are sent unchanged. The server validates uploads up to 10 MiB and
20 megapixels. Uploaded book covers are sent directly to the compression service
in their validated JPEG or PNG format, without an intermediate PNG conversion.
Excerpt OCR and other workflows that use PNG resize it if necessary to fit their
10 MiB processing limit.
Export HEIC or WebP photos to JPEG/PNG first. Image storage is limited to 500 MB per user. Unreferenced image
previews older than 24 hours are pruned on the user's next image upload/generation;
images referenced as a saved book's thumbnail or original photograph are retained.
Deleting a subject/list removes memberships, never books. A subject with children
must have those children moved or deleted before it can be removed.

## AI setup and behavior

The From reference tab accepts one or more Chicago, Turabian, APA, MLA or other
references, one per line; blank lines are ignored. References can contain just a
title and author. Each is sent to the configured AI provider for identification,
then saved for review, optionally classified, and supplied with a likely cover from
Open Library. The ISBN is tried first; otherwise search results must match the title
and author and may represent another edition. The cover is compressed and sent to
the AI provider for reconstruction. The original and reconstructed covers are
retained, and results must be reviewed. The queue runs sequentially in the browser;
keep the page open. Failed items can be retried from their last completed stage or
removed; already saved books remain in the library. AI requests may incur costs.

The default creation tab accepts a cover photo, then performs three separate steps:

1. Identify metadata using the existing server-side OpenAI Responses integration
   with image input and a strict JSON schema. Identification also requests a page
   count: it prefers the photographed or referenced edition, and when that edition's
   page count is unavailable it uses the most recent edition of the same book with a
   reliable count, noting the substitution in the warning. The page count is proposed
   as `pageCount` and stored in the book's `total_pages` field.
2. Research chapter summaries using the title, author and available edition details.
3. Reconstruct a portrait PNG using the original photo as input to image editing.

The user reviews and edits the result before saving. ISBN checksums and date
formats are validated; unknown or invalid AI edition data stays blank. Edition
identity and generated artwork are not guaranteed correct. The UI labels AI
reconstructions/artistic covers and retains a compressed copy of the uploaded photograph. A separate,
explicit checkbox permits original artistic cover artwork for old books with
classical art, statues, or illustrations that cannot be copied safely. On an existing
book, selecting “Allow artistic AI cover” also enables cover generation without a
reference photo. The title and author are sent to the image provider, and the result
is original artwork, not an authenticated historical cover. When a reference photo
exists it remains the input to image editing. Only when “Allow artistic AI cover” is
selected may the prompt ask the provider to clothe or drape classical nudity,
reinterpret copyrighted artwork, or retry without the photo using the title and author.
Without that option, reconstruction uses the original faithful prompt and does not
substitute invented artwork. Generation failures do not discard identified metadata. Queued books are still saved for review
when online identification finds no matching title or author: the filename or
reference becomes the provisional title, the author becomes “Unknown author,” and
the review warning says the book was not found online. Photo queues still generate a
cover from the source photo; reference queues generate an original AI cover when no
web cover exists.
Chapter summaries are AI suggestions, not verified book text: they may be inaccurate
or unavailable, and should be reviewed against the actual edition. The model is
instructed to leave them empty when it cannot identify the chapters reliably. Users
can generate, edit, or add chapters for existing and manually created books. Chapter
research sends the catalog metadata to the AI provider and uses web search; it does
not send the cover photo or book text for that step.

Newly generated summaries request an in-depth explanation, a main idea, and two
clearly identified real-life examples per chapter. Each summary can contain up to
8,000 characters. On an existing book page, generated summaries are saved automatically together
with other pending book edits. If saving fails, correct any invalid fields and
retry before leaving.
New book drafts must still be saved. Existing summaries are unchanged unless regenerated.
Depth depends on reliable information
available for the edition, and generation may take longer for books with many chapters.

Use the existing `OPEN_AI`, `OPENAI_MODEL`, `OPENAI_IMAGE_MODEL`,
`OPENAI_RESPONSES_URL`, and `OPENAI_IMAGE_URL` configuration. The configured text
model must support image input, web search and structured outputs; the image model must support
reference-image editing and text-to-image generation, PNG output, and portrait `1024x1536` images. Optionally set
`OPENAI_IMAGE_EDIT_URL` to override the edit endpoint; otherwise it is derived from
the existing generation endpoint by replacing `/generations` with `/edits`.
API keys remain server-side. Photos are sent to the configured AI provider only
when the user chooses identification or cover generation.

AI requests are limited to one concurrent library request per user per server
process and have a four-minute timeout per step. These are foreground requests:
keep the dialog open until processing finishes. Manual creation never requires AI.

## API

All routes are authenticated and owner-scoped:

- `GET /api/library`: books, shared subjects (in `categories`), memberships, lists, shelves (with nested `sections`), allowed list/shelf icons.
- `POST /api/library/books`; `PUT`/`DELETE /api/library/books/{id}`.
- `POST /api/library/books/{id}/web-cover` and `POST /api/library/books/{id}/reconstructed-cover` attach a catalog cover and its reconstruction to a book awaiting review.
- `PUT /api/library/books/{id}/chapters`: replace only that book's chapter summaries.
- `GET`/`POST /api/library/books/{id}/excerpts`; `PUT`/`DELETE /api/library/books/{id}/excerpts/{excerptId}`. POST accepts JSON for manual entries or multipart `file`, `content`, and `pageReference` for a photo-backed entry.
- `POST /api/library/books/{id}/excerpts/ocr`: multipart `file`, returns editable OCR text without saving an excerpt.
- `POST /api/library/groups/lists` and `PUT`/`DELETE /api/library/groups/lists/{id}`.
- `POST /api/library/groups/shelves` and `PUT`/`DELETE /api/library/groups/shelves/{id}`. Shelf saves accept `name`, `description`, `icon`, `color`, and `sections` (`{ id, name }` entries; omitted IDs create sections, missing IDs are removed while books keep their shelf) and return the saved shelf with its current sections. In the shelf form, new sections are appended from a single input (Enter or the + button) and saved immediately with a success or error toast, so closing the dialog keeps them.
- `POST /api/library/images`: multipart `file`; `GET /api/library/images/{id}`.
- `POST /api/library/ai/identify`: JSON `{ "imageId": "..." }`.
- `POST /api/library/ai/reference`: JSON `{ "reference": "..." }` (up to 10,000 characters).
- `POST /api/library/ai/cover`: JSON `imageId`, `title`, `author`, `artistic`.
- `POST /api/library/ai/chapters`: JSON `title`, `author`, optional `isbn` and `publicationDate`.

Hierarchy and membership edits serialize on the owner row to prevent concurrent
subject moves introducing cycles. Subject filtering includes descendants.