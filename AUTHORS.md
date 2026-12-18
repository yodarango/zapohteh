# Authors

Back up MySQL, stop application instances and workers, and run `go run ./cmd/migrate`
before starting this version. Migration `0035_authors.sql` adds a per-user author
registry, backfills existing books, Audibles and Virtuals, and installs MySQL triggers.
The migration account needs permission to create triggers. Existing author text is
preserved; nullable `author_id` columns link content to the registry for statistics.
Generated courses are excluded, even though Virtuals share their database table.

Names are trimmed and compared case-insensitively but accent-sensitively. The first
stored spelling is used in suggestions. Each user's authors are separate, and blank
authors are not registered. Editing an author updates the content's link; unused
author records are retained. Automatic imports and background jobs use the same
database triggers as manual creation and editing.