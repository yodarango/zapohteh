# Creation queue

Run `go run ./cmd/migrate` before starting the updated backend. Migration 0026
extends the existing course-job table and updates its notification trigger; back
up MySQL and drain running creation jobs before deploying. Run only one application
instance: the existing startup recovery marks running jobs interrupted and is not
safe for rolling multi-instance deployments.

The Create page shows the signed-in user's course, Virtual, and book jobs across
browser tabs and devices. Jobs are claimed in submission order per user, with at
most one running job per user and three workers globally. A Virtual waiting for
external cleanup occupies its user's slot until the callback arrives or times out.
The panel polls every five seconds. Finished history is currently not paginated.

Book cover photos and references use the same backend workflow. Uploads must finish
before navigating away; accepted jobs continue on the server. Manual books can also
be submitted through the queue. AI-generated books are saved for review and the
original and reconstructed covers can be inaccurate. Manual books are saved without
the review requirement. Book jobs preserve completed stages for retry, but an
interrupted external AI call may be repeated and can incur additional cost. An
interrupted course or Virtual job is not automatically retried; partial content may
remain. Cancel applies to queued jobs, not running work, and dismissing a job does
not delete its content.

Private cover uploads use the persistent `JOB_UPLOAD_DIR`, outside `CONTENT_DIR`,
and are retained for failed or interrupted book jobs until dismissal. Users may
retain up to 50 queued or failed cover uploads, each at most 10 MiB. Canceled,
completed, and dismissed failed uploads are removed by the periodic cleanup.
Back up both MySQL and the private upload directory. Existing library image quotas
and cleanup apply; active book-job checkpoint images are protected from expiry.

Audible creation, Tanjreen imports, Virtual narration and existing-content cleanup
still use their existing separate workflows and do not yet appear in this queue.
The optional Virtual created by a Tanjreen import uses the existing course-job queue
and therefore is visible here.