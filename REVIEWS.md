# Star reviews

Books, courses, and virtuals support personal star reviews without text. Each
user has one current rating per item; saving again updates that rating. Clearing
it deletes the review. Accepted collaborators can independently rate shared
lessons. Ratings are not public averages and do not appear on public share pages.

## Storage and deployment

Run `go run ./cmd/migrate` before restarting the updated backend, and rebuild the
frontend with `npm run build` from the `web` directory. Migration
`0005_content_reviews.sql` adds `content_reviews` without changing existing content.

Ratings use `DECIMAL(2,1)` with a database range check of 1.0–5.0. The API rejects
out-of-range values and values with more than one decimal place. Nullable book
and course foreign keys, an exclusive-target check, and per-user unique keys
ensure a review targets exactly one real item. Virtuals reference their existing
course row. Content deletion cascades to reviews; renaming preserves reviews.

Authenticated routes:

- `GET /api/reviews/{book|course|virtual}/{databaseId}` returns the current user's
  `{ "rating": 2.5 }`, or `{ "rating": null }` for an unrated item.
- `PUT` to the same route with `{ "rating": 2.5 }` creates or updates the review.
- `DELETE` clears it.
- Title-based lesson-reader routes may use `?byTitle=1` with a URL-encoded title;
  the backend resolves access and stores the stable numeric foreign key.

Books are owner-only. Lessons permit the owner and accepted collaborators, with
each user restricted to their own review. Incorrect content types are rejected.

For owner-linked books, courses, virtuals, and audibles, saving or clearing a
rating applies to every item in the group. Marking any item finished or unread
likewise updates the whole group; checkpoints and audio positions stay separate.
On linking existing items, the most recently updated rating is retained and any
finished item makes the group finished. Unlinking leaves each item's current
rating and status in place. Collaborators' ratings and completion remain personal
and do not propagate to the owner's linked items. Existing links are reconciled
when their links are saved again or when a rating or completion is changed.

## Shared components

`web/src/components/shared/StarRating.jsx` is a controlled, API-independent input
and display, exported from `@components/shared` and `@components`. Props:

- `value`: number or `null` for unrated.
- `onChange`: callback receiving a numeric draft (or null for an empty input).
- `readOnly`, `disabled`, `label`, `className`.

Five Ionicons stars each have a neutral base and a gold overlay clipped per star.
For 2.5, overlays are 100%, 100%, 50%, 0%, 0%; for 3.7 they are 100%, 100%,
100%, 70%, 0%. Read-only mode omits editing controls. The inline stars open a
rating modal with a custom 1–5 slider; pointer dragging and arrow keys adjust by
a tenth, and Home/End select 1/5. The numeric rating beside the stars omits `/5`.

`ContentRating.jsx` handles loading, Clear, validation, errors, and persistence.
Drafts update the star fill immediately and autosave after a short pause.
It is used on book/course/virtual cards, book details, and authenticated lesson
readers. Mounted views for the same API target synchronize on save.