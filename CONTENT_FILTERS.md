# Content filters

Books, courses, Virtuals, and Audibles share the same comma-separated filter input.
Examples: `status: in progress, author: a`, `subject: science`, and
`date created: 2026-12`. Date filters accept a year, month, or day in
`YYYY`, `YYYY-MM`, or `YYYY-MM-DD` format, in the viewer's local timezone.
Author and title filters match text within their respective fields. Subject filters include
subsubjects. Supported statuses include `not started`, `in progress`, `complete`,
and `incomplete`; Books also accept `review` for books that still need review.
For books, `shelf: none` matches books without an assigned shelf. Unqualified text
searches titles and authors.
Filter keys are suggested as you type; select one with the mouse or with the
arrow keys and Enter or Tab. Filter values remain free-form.

Courses and Virtuals also accept repeatable sort clauses such as
`sort: date asc, sort: name:desc`. Clauses are applied from left to right:
the first sort is primary, and later sorts break ties. Supported fields are
`name` (or `title`), `author`, `date` (or `date created`), `date started`,
`date finished`, and `last read`; use `asc` or `desc` after a space or colon.
Items missing a sort value appear last. Sorting applies to All and Shared.

Filter text is stored per user and content type through the existing MySQL
preferences endpoint. Book list and Virtual type tabs are separate from filters;
book list links continue to select the corresponding tab.

Migration `0038_content_start_dates.sql` adds start-date tracking. Back up MySQL
and run `go run ./cmd/migrate` before restarting the application. Start dates
not recorded before this migration remain unknown; they are not reconstructed
from last-modified timestamps. Completion dates use current completion records.