# Linked content metadata

Editing a title, author, or subject selection propagates that changed field to the
owner's linked Book, Audible, Virtual, and Course. Courses have no authors. Only
changed fields propagate: saving an unrelated field does not replace existing
metadata. Creating a link does not overwrite either item's metadata. Automated book
subject selection and the separate course-subject endpoint also propagate changes.

Course and Virtual titles determine content folders and must satisfy the existing
lesson filename rules (letters, numbers, spaces, hyphens and underscores; maximum
100 bytes). A linked Book cannot have an empty author. If a title or path collides,
or a linked item cannot accept a value, the edit is rejected rather than partially
saved. In particular, a linked Course and Virtual cannot currently share the same
title because both use the same uniquely keyed courses table and title-based routes.
Review-locked items retain the existing linked-status protection and are not changed.

Lesson folder moves, image references, and reading progress are updated during a
rename. File moves and rewritten Markdown are rolled back if a save fails. Like any
filesystem/database operation, an abrupt process or machine failure during a rename
may require restoring from backup. No migration or automatic metadata backfill is
introduced by linked metadata synchronization.