-- Adds an optional is_private flag to note-like content created by users.
-- Public (FALSE) is the default.
ALTER TABLE notes
    ADD COLUMN is_private BOOLEAN NOT NULL DEFAULT FALSE;
-- statement-breakpoint
ALTER TABLE book_notes
    ADD COLUMN is_private BOOLEAN NOT NULL DEFAULT FALSE;
-- statement-breakpoint
ALTER TABLE course_highlights
    ADD COLUMN is_private BOOLEAN NOT NULL DEFAULT FALSE;
-- statement-breakpoint
ALTER TABLE book_excerpts
    ADD COLUMN is_private BOOLEAN NOT NULL DEFAULT FALSE;
