# Content filters

Books, courses, Virtuals, and Audibles share the same comma-separated filter input.
Examples: `status: in progress, author: a`, `subject: science`, and
`date created: 2026-12`. Date filters accept a year, month, or day in
`YYYY`, `YYYY-MM`, or `YYYY-MM-DD` format, in the viewer's local timezone.
Author filters match the start of the author's name. Subject filters include
subsubjects. Supported statuses include `not started`, `in progress`, `complete`,
and `incomplete`. Unqualified text searches titles and authors.

Filter text is stored per user and content type through the existing MySQL
preferences endpoint. Book list and Virtual type tabs are separate from filters;
book list links continue to select the corresponding tab.

Migration `0038_content_start_dates.sql` adds start-date tracking. Back up MySQL
and run `go run ./cmd/migrate` before restarting the application. Start dates
not recorded before this migration remain unknown; they are not reconstructed
from last-modified timestamps. Completion dates use current completion records.