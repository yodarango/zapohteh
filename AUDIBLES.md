# Audibles and linked content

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