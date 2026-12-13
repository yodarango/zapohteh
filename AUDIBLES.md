# Audibles and linked content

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
The audio endpoint requires the owner's bearer token. Audibles use the same player
as Virtuals, with separate per-user bookmarks and listening position keyed to the
recording. The browser downloads the entire private audio file before playback.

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