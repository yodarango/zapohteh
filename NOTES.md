# Course and book notes

Course notes can use any of the current user's highlight colors, or the default
surface color. The selected color is stored on the note, so changing or deleting
the highlight style does not alter existing notes. The note's author can change
its color and add or edit an optional footer comment. Body and comment changes
autosave after a short pause. Other course participants and visitors to a shared
lesson can read the color and comment but cannot edit the author's note.

Book pages provide the same notes panel in the left navigation. Book notes are
private to the book owner, are included in `@n` search, and are deleted when the
book is deleted. Books awaiting batch review must be marked reviewed first.

Apply MySQL migration `0013_note_colors_comments.sql` with `go run ./cmd/migrate`
along with `0014_book_notes.sql` before restarting the updated backend. Existing
notes remain uncolored and have empty comments. Back up the database before migrating.