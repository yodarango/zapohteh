# Audibles and linked content

Back up MySQL and the content directory, stop app instances and workers, and run
`go run ./cmd/migrate` with the app's `CONTENT_DIR` before starting
this version. Deploy the updated Tanjreen narration API first: new link and Virtual
narrations require its authenticated finished-text endpoint. Each new Audible stores
its own narration text in MySQL, independent of any linked Virtual. Download it from
the player. For sanitized or translated narration, this is the TTS input. ZIP imports
require the exported matching text; manual uploads require a UTF-8 text file (25 MiB
maximum). Migration 0034 backfills missing Audible text from the current linked
Virtual (including legacy file-backed Virtuals), without overwriting existing text.
It prefers explicit links, then the narration source Virtual. This is a snapshot of
the current Virtual, not necessarily the text used for the original recording; old
audio cannot reliably reconstruct its original text. Missing or unreadable linked
Virtual content causes migration to stop; restore the files or correct `CONTENT_DIR`
and rerun it. Unlinked Audibles remain unchanged. The server refuses to start until
the backfill succeeds. The migration is an explicit deployment command, not automatic
on server startup.
Virtual narrations predating this upgrade can still be copied as Audibles, but their
text remains unavailable when it cannot be verified. Narrate again to create or update
the Audible with matching text. Ensure MySQL `max_allowed_packet` is at least 32 MiB
to support the maximum text size.

Migration 0029 adds authors to Audibles and Virtuals. Back up MySQL and apply
`go run ./cmd/migrate` before restarting the backend. Existing linked book authors
are copied where available. Missing authors are marked **To review** until entered;
this is separate from a failed-creation review and does not block playback or reading.
Virtual imports use an explicit author when supplied, otherwise a web byline or PDF
author metadata when available. Narrated Audibles inherit the Virtual author when
created; Tanjreen imports allow an author to be entered. Verify extracted metadata.

Migration 0023 adds multiple subjects to Audibles and copies their existing
subject assignments. Back up MySQL and run `go run ./cmd/migrate` before
restarting the backend. Choose subjects in the searchable tree when creating
or editing an Audible; filtering by a parent also includes its subsubjects.
New narrated Audibles inherit all subjects from their source Virtual.

Run `go run ./cmd/migrate` before restarting the backend, then rebuild the web app.
Migrations 0018–0020 add audibles, player progress and bookmarks, review/read-status targets, and reciprocal
content groups. Back up the database and private attachment storage first.

Audio uploads are limited to 100 MiB and use private `ATTACHMENT_DIR` storage.
MP3, WAV, Ogg, FLAC, and supported M4A files are recognized by file signature.
The audio endpoint requires the owner's bearer token. The Audible player provides
per-user bookmarks and a listening position keyed to the recording. The browser
downloads the entire private audio file before playback.
When playback reaches the end, the Audible and its eligible linked content are
marked complete. If saving fails, the player offers a retry.

Content cards show estimated duration at the bottom right. Courses and Virtuals
use their saved text at 238 words per minute; physical books use 250 estimated words
per recorded page at the same speed. Books without a page count show a dash instead
of a made-up estimate. Audible durations use `ffprobe` on the private audio file;
the Docker images include it, and local backend installations must provide `ffprobe`
on PATH. Unavailable or unsupported audio also shows a dash. Durations under an hour
are rounded to minutes and longer durations to one decimal hour.

After startup, a background pass discovers existing virtual narrations and repeats
approximately once a minute. It copies each recording to private storage and creates
an audible linked to its virtual; a new recording replaces that audible's copy.
The original Virtual narration is not removed. Copies can be as large as the
existing narration limit and require equivalent free disk space. Existing virtuals
with no subject or with a missing/unsupported type (such as essay) produce audibles
with those fields unset; choose the missing values in Edit. If a virtual is already
linked to another audible, the new narration remains unlinked rather than replacing
that relationship. Deleting a narration-derived audible suppresses recreation until
the recording changes.

Links are managed from each content item's editor. They apply to owner-owned items
only, are saved separately from the surrounding form, and reject targets already in
another group. Deleting an item clears its reference without deleting its reciprocals.

## Tanjreen imports

### From link

The **From link** tab sends a public HTTP(S) web page to Tanjreen's narration API;
Tanjreen extracts its readable text and returns progress and the finished MP3.
The creation queue tracks the job across devices and restarts. Successful jobs save
an Article Audible with the page title (or the optional supplied title) and optional
author. Choose subjects or change its type in the Audible editor. The queue warns if
Tanjreen truncated the page at 100,000 characters. URLs are restricted to public IPv4
destinations and are retained for failed jobs so they can be diagnosed. Narration
uses Tanjreen's default voice and incurs its normal TTS charges. Configure
`TANJREEN_API_URL` and `TANJREEN_API_KEY`, deploy both updated apps, back up MySQL,
and run `go run ./cmd/migrate` for migration 0032 before restarting Zapohteh.

### From Tanjreen ZIP

Back up the database before running `go run ./cmd/migrate` for migration 0022,
then restart the backend and rebuild the web app. The From Tanjreen tab accepts a
finished folder ZIP exported by Tanjreen, up to 150 MiB. It expects the audio,
`<name>.txt`, `<name>.jpg`, and `<name>.description.txt` to share a basename.
Tanjreen creates the cover and description during Audiobookshelf enrichment, so
wait for that process to finish before downloading. Audio is limited to 100 MiB,
cover to 10 MiB, and Virtual text to 25 MiB. The description and subject names
are sent to the configured AI provider; the first matching subject is assigned
to the audible, whose type is Book. Create subjects first.

The optional Virtual is queued after the audible is saved. Its job appears on
the Virtual import page; it uses the audible's title, subject, and cover without
generating another cover or selecting subjects again. Tanjreen's exported text
may already have been sanitized or translated, depending on its settings; it is
not necessarily the unprocessed source. Covers are served as public image URLs,
like existing Virtual covers. If queuing fails, the audible remains saved and
the page reports that the Virtual must be imported separately.