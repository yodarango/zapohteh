# Creation queue

Run `go run ./cmd/migrate` before starting the updated backend. Migrations 0026–0027
extend the creation queue and content review state; back
up MySQL and drain running creation jobs before deploying. Run only one application
instance: the existing startup recovery marks running jobs interrupted and is not
safe for rolling multi-instance deployments.

The Create page shows the signed-in user's course, Virtual, book, Virtual narration,
and Audible-from-link jobs across
browser tabs and devices. Jobs are claimed in submission order per user, with at
most one running job per user and three workers globally. A Virtual waiting for
external cleanup occupies its user's slot until the callback arrives or times out.
The panel polls every five seconds. Finished history is currently not paginated.
Virtual narrations retain their independent workers and run immediately rather than
waiting for a creation worker slot. Their existing progress and errors appear in the
panel; open the Virtual to retry a failed narration. Dismiss hides a finished narration
entry without deleting its audio. Migration 0031 adds narration history dismissal.
Audible link narrations also run independently, report progress, and can be dismissed
after completion or failure. Submit the link again to retry a failed job.

Book cover photos and references use the same backend workflow. Oversized JPEG/PNG
cover photos are compressed locally in the browser before upload; the server still
limits each uploaded photo to 10 MiB. Uploads must finish before navigating away;
accepted jobs continue on the server. In the queue, book jobs submitted from a cover
photo show a small thumbnail of the submitted picture (preserving its ratio), while
reference-based jobs show their reference text so each item is recognizable. Manual
books can also
be submitted through the queue. Successfully completed jobs unlock their content;
content from failed or interrupted jobs is flagged for review. After a successful
retry, the review lock remains until explicitly cleared. External AI
results can be inaccurate. An interrupted external call may be repeated and incur
additional cost. Cancel applies to queued jobs, not running work, and dismissing a
job does not delete its content.

Course and Virtual checkpoints retain individual step states, errors and extracted
text. Retrying a single failed step or all failed steps skips successful steps and
resumes blocked dependent steps. PDF
extraction is required before cleanup, translation, content, and cover work; cleanup
failure does not prevent cover generation or subject selection. Course chapter text
is saved chapter by chapter. Book metadata, chapters, subjects and cover checkpoints
are reused; chapter and subject failures do not prevent cover processing. A reviewed
item cannot be retried, preventing later jobs from overwriting user changes. Failed
uploads are retained until the job is dismissed. Jobs created by older versions may
lack enough checkpoints to resume safely. If extraction fails before any content is
reserved, only the queue entry is available for retry; there is no item to review.

Book jobs are paused in the queue when the identified book matches an earlier
library book (or another active, paused, failed, or interrupted book job) of the
same user on ISBN, or on title, author, and publication year. The paused entry
shows the possible duplicate and waits for the user to choose Proceed anyway or
Cancel; book jobs are not otherwise deduplicated by title. Retrying a job that
was paused after proceeding reuses the saved confirmation.

Private cover uploads use the persistent `JOB_UPLOAD_DIR`, outside `CONTENT_DIR`,
and are retained for failed or interrupted book jobs until dismissal. Users may
retain up to 100 queued or failed cover uploads, each at most 10 MiB. Canceled,
completed, and dismissed failed uploads are removed by the periodic cleanup.
Back up both MySQL and the private upload directory. Existing library image quotas
and cleanup apply; active book-job checkpoint images are protected from expiry.

Manual Audible creation, Tanjreen ZIP imports and existing-content cleanup
still use their existing separate workflows and do not yet appear in this queue.
The optional Virtual created by a Tanjreen import uses the existing course-job queue
and therefore is visible here.