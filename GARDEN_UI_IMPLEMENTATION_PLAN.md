# Zapohteh: Garden @-reference picker and tagged-note interface

**Status: implementation plan, not implemented.** Companion plan:
`/Users/vps/repos/bennana/GARDEN_UI_IMPLEMENTATION_PLAN.md`. Implement these as
one coordinated feature with the same API and semantics. This plan supersedes
the earlier Garden brief's deliberate exclusion of a picker and authenticated
graph-facing endpoints; its data ownership, privacy and durability rules remain.

## 1. Goal and visible behavior

In an eligible, author-owned Zapohteh note or commentary, typing `@` opens a
keyboard- and touch-accessible picker for the current user's eligible resources
from **both** apps. Search by name or relevant text and optionally filter using
`@book`, `@course`, `@virtual`, `@audible`, `@note`, `@highlight`, or `@verse`.
Choose a resource and, if applicable, its `whole`, `body`, `quote`, or
`commentary` part. Insert a clearly labeled, recognizable reference at the
caret; selecting is explicit, not inferred merely from matching text.

The saved value remains the existing Garden marker, e.g. `@[103|commentary]`.
In the owner view and editing surface, present a human-readable inline tag,
not just an unexplained numeric marker. Keep a reversible, accessible plain-text
fallback that displays the actual marker if rich editing or label lookup fails.
Clicking a valid tag opens an authorized destination, with clear unavailable and
cross-app navigation states. Never allow a label, title, user name, array index,
or URL to become the identity. Renames update the displayed label on subsequent
authorized resolution without rewriting the note.

**Scope of originating text:** lesson-note body and commentary; book-note body
and commentary; lesson-highlight commentary; book-excerpt commentary. A target
can be any eligible Garden resource below. Do not add mentions to quote text,
book descriptions, generated chapters, chat, metadata, or other arbitrary fields
without a separate graph-adapter/privacy design. The Garden source is the note
or highlight, not its parent book or lesson. A resource can link to itself;
cyclic references require no recursive traversal.

## 2. Current system and worktree hazards

Read `/Users/vps/repos/zapohteh/AGENTS.md`,
`/Users/vps/repos/garden/README.md`, `/Users/vps/repos/garden/garden.md` §§5–8,
and `/Users/vps/repos/garden/HANDOFF.md` first. The handoff's production update
reports Garden migration `0039_garden.sql` and initial registration deployed on
December 19, 2026. It is a snapshot: recheck live state; do not rerun initial
registration or recreate graph IDs. The existing Go graph package is internal,
not an HTTP picker API; a frontend alone cannot look up a graph ID.

**Concurrent Pineapple work:** both app checkouts and canonical Garden have
uncommitted runtime changes, and Zapohteh has untracked
`internal/db/migrations/mysql/0040_pineapple_notes.sql`. At planning time those
changes are not the deployed Garden release. Inspect fresh Git status, commits,
upstreams and active work before implementing. Preserve and coordinate them;
do not reset, stash, overwrite, commit somebody else's changes, hand-edit
`internal/garden`, or accidentally apply 0040 by building the live tree.
Pineapple is **not** a promised target for this two-app release unless its
separate integration and schema have been reviewed, tested and deployed.

Zapohteh prohibits adding test files anywhere in its repository and prohibits
emoji icons. Keep test fixtures/harnesses in `/Users/vps/repos/garden`; use the
existing icon system. Preserve current user edits and deployment configuration.

## 3. Data layout and exact save behavior

Both applications use the same MySQL database and `users.id`. The source apps'
native rows and files remain authoritative; Garden does not duplicate content.
`/Users/vps/repos/zapohteh/internal/db/migrations/mysql/0039_garden.sql` defines:

* `garden_neurons`: global `id` (signed BIGINT graph ID), `user_id`, `app`,
  `source_type`, stable `source_key`, timestamps and nullable `deleted_at`.
  `(user_id, app, source_type, source_key)` is unique. A numeric source key is
  the positive canonical decimal native primary key, **not** the graph ID.
* `garden_synapses`: owner, `source_id`, `source_field`, `target_id`,
  `target_part`, timestamp. One row represents one distinct target/part per
  source field, not each textual occurrence. Composite foreign keys enforce
  common ownership, but do not replace native access checks. The incoming index
  supports reverse lookup. Timestamps and IDs are durable application data.
* Deleting a source retires its neuron and removes outgoing edges; incoming edges
  remain so that a previously saved reference can become unavailable. Never
  recycle, rebuild or reseed graph IDs, silently revive retired identities, or
  replace a target based on its title.

All IDs sent to JavaScript by the **new** API must be canonical decimal strings:
Go/MySQL signed BIGINT values exceed JavaScript's safe integer range. Validate
positive int64 on the server; never `Number(id)`, use arithmetic on an ID, or
emit graph IDs as JSON numbers. Existing native app responses may use numbers;
do not silently change their existing contract as part of this work.

| Owner app / native source | Graph type | Origins parsed by Garden | Eligible target parts |
|---|---|---|---|
| Zapohteh `books` | `book` | none | `whole` |
| Zapohteh `courses` | `lesson` | none | `whole`; `ai` is course, `doc`/`web` virtual |
| Zapohteh `audibles` | `audible` | none | `whole` |
| Zapohteh `notes` | `lesson_note` | `body`, `comment_text` | `whole`, nonblank `body`, nonblank `commentary` |
| Zapohteh `book_notes` | `book_note` | `body`, `comment_text` | same |
| Zapohteh `course_highlights` | `lesson_highlight` | `note` | `whole`, nonblank `quote` (`text`), nonblank `commentary` (`note`) |
| Zapohteh `book_excerpts` | `book_excerpt` | `comment_text` | `whole`, nonblank `quote` (`content`), nonblank `commentary` |
| Bennana `bennana_notes` | `annotation` | `note` | `whole`, nonblank `quote` (`text`), nonblank `commentary` (`note`) |
| Bennana logical Scripture address | `passage` | none | `whole` |

`whole` does not mean permission to reveal content. Owners and access are
rechecked from native rows. A collaborator's annotation is owned by its author,
not automatically by the parent lesson owner. For a lesson annotation/highlight,
also require current parent access and review eligibility. Reference syntax is
exactly `@[<positive canonical int64>|<lowercase part>]`; odd consecutive
backslashes immediately before `@` escape it, even ones do not. Invalid IDs,
unknown parts, malformed tokens, emails, ordinary `@note` and native Scripture
`@(John 3:16)` remain text. Match `/Users/vps/repos/garden/graph/mentions.go`
byte-for-byte, including overflow and escapes; JavaScript selection positions
are UTF-16 offsets, whereas Go parser offsets are bytes.

When a user saves, the **existing native write endpoint** receives the complete
raw field including markers, not HTML or a list of graph IDs. Its transaction
locks the native row, calls `EnsureSource` and `SyncField`, validates newly
introduced targets, updates graph edges and commits everything together.
Repeated occurrences give one edge; fields and parts remain distinct. Removing
the last occurrence removes just that field/target/part edge. Unchanged broken
links may survive an unrelated edit. The client must not POST synapses directly,
trust old client-supplied edges, or rewrite historic prose. Display updates are
not a substitute for saving a native field.

Relevant backend code: `internal/garden/{mentions,registry,store}.go` (exported
copies), `internal/models/notes.go`, `api/library_notes.go`,
`internal/models/research.go` (`WriteHighlights`), and
`api/library_excerpts.go` (`LibraryExcerptCommentHandler`). Zapohteh `NoteUpdate`
uses optional JSON `body`, `comment`, `color`; omitted fields are preserved.
Book note JSON `comment` maps to DB `comment_text`. Highlight saves submit the
whole highlight collection and must preserve server-confirmed IDs and unrelated
highlights. An excerpt's quoted `content` is not an origin field.

## 4. One cross-app API contract — implement in both backends

These are **proposed new endpoints**, not currently implemented. Both app
servers expose the same paths, request/response semantics and string IDs so
either frontend searches the shared DB through its own origin and auth token;
do not make one app's browser call the other app's API using its token. Define
the versioned fixtures/contract in Garden before parallel implementation.
Register handlers with `models.Authenticate` in each `api/router.go`, derive
owner exclusively from the authenticated context, and follow each app's usual
`{success,data,errors}` wrapper while checking both HTTP status and `success`.
Set `Cache-Control: no-store`; never log bodies, search terms, snippets, markers,
tokens, or private titles. Bound request size, query length, result count and
rate, validate all types, and return generic unavailable errors for foreign,
missing, retired and inaccessible items. Surface actual DB failures as errors,
not as missing objects. Do not use user input as a SQL identifier or URL.

1. `POST /api/garden/search` body `{ "query":"...", "kind":"all", "cursor":null, "limit":20 }`.
   Read-only; `limit` 1–50, bounded query, cursor scoped to query/filter and
   owner. Return `{items:[{id:"103",app:"bennana",type:"annotation",
   label:"Romans 13:1",context:"Commentary",parts:["whole","commentary"]}],
   next_cursor:null}` in `data`. Examples are synthetic. Empty query may return
   a bounded recent list; stable total ordering must include a tie-breaker.
   Implement `all`, `book`, `course`, `virtual`, `audible`, `note`, `highlight`,
   `verse` from an explicit allowlist; filter/validate **before** paging, not
   after a fixed six-result global-search page. `@note` includes meaningful
   annotation/commentary choices; `@highlight` offers quote choices; omit
   unavailable/blank parts. Never return other users' rows or public/followed
   content. `api/global_search.go` is useful for conventions only: it currently
   returns native IDs, redacted snippets and limited results, not Garden IDs.
   For `verse`, also return explicitly distinguished, server-validated
   `passage_candidate` entries with `{type:"passage_candidate",label,book,
   chapter,verse,end_verse}` and **no ID** when a typed canonical address is
   valid but has not yet been registered. Search itself remains read-only.
   On explicit selection call passages/ensure and insert only its returned ID;
   existing registered passages use the normal `{id,app,type,parts}` shape.
   Offer an explicit reference-entry flow if there is no existing passage;
   without this, a search of registered neurons alone cannot meet the
   passage-without-annotation requirement.
2. `POST /api/garden/resolve` body `{ "targets":[{"id":"103","part":"commentary"}] }`.
   Bounded batch (e.g. 100), deduplicate, perform fixed owner-scoped lookups,
   revalidate native access and each part, return each requested pair in order
   as either `{id,part,available:true,label,app,type,destination}` or the same
   generic `{id,part,available:false}`. No reason/title for unavailable items;
   an authenticated caller only learns the IDs they already submitted. The
   destination is structured app-specific data, not an arbitrary external URL.
   A missing response or DB failure is an error, not evidence of deletion.
3. `POST /api/garden/passages/ensure` body `{ "book":"romans", "chapter":13,
   "verse":1, "end_verse":0 }`; return `{id:"...",part:"whole",label:"..."}`.
   Use only after explicit selection/confirmation, not on search/keystrokes.
   Reuse an exact canonical 66-book mapping, server-side chapter and verified
   verse/range validation, Garden `PassageKey`, and `EnsureSource` in one
   owner-bound transaction. Identity is `v1/<canonical-book-id>/<chapter>/
   <chapter|verse|first-last>` with `url.PathEscape` once; verse 0 is chapter
   context and a same-chapter range has end > start. No translation file or
   annotation is needed. The current Bennana adapter checks book/chapter and
   range ordering but **per-chapter verse upper bounds are not established**:
   add/verify a reliable canonical bound source or explicitly refuse unsupported
   coordinates, do not guess or create translation files. No cross-chapter or
   multi-reference conversion. A user can cancel after ensure, leaving a valid
   unreferenced passage neuron; this is not an error and must not be purged.
4. `POST /api/garden/backlinks` body `{ "id":"103", "cursor":null,
   "limit":20 }` returns authorized source references, fields, selected target
   parts and a continuation. Implement after picker/resolve, using existing
   `Backlinks` semantics (the anchor itself must remain accessible). Scope and
   revalidate both endpoints; never expose another owner's source. If using the
   existing offset-based function, document concurrent-write pagination and
   test its filtered offset; don't promise snapshot/keyset semantics it lacks.
5. `POST /api/garden/identities/lookup` body `{ "items":[{"app":"zapohteh",
   "type":"book", "key":"42"}] }` maps an authenticated owner's existing
   native identity to its existing graph ID for “Referenced by” displays.
   Return ordered `{app,type,key,available:true,id:"103"}` or a generic
   `{app,type,key,available:false}`. Limit/deduplicate the batch, validate the
   namespace and canonical keys against the registry, and verify native
   ownership and current access before returning an ID. This is read-only;
   never register a missing graph row or identify by title. Do not expose this
   mapping for foreign resources, including collaborator-authored notes. The
   item may disappear between lookup and backlink read; treat that as a normal
   unavailable race.

Build search/resolve from fixed SQL queries and owner predicates mirroring
`targetQueries` and each app's native access gates; labels are assembled only
after authorization and must be rendered as text, not HTML. Return only the
minimum context needed to distinguish search results. `LIKE` terms must be
parameterized/escaped; handle Unicode consistently. Batch native lookups and
profile realistic cardinality; use existing indexes or justify a migration.
Do not search a foreign source first and merely filter its data on the client.
For canonical shared implementation, coordinate changes to
`/Users/vps/repos/garden/graph/` and `cmd/syncgarden`, export both app copies
with their manifests, and account for the in-progress third destination. Avoid
duplicating complex authorization logic that can drift. If keeping API
adapters app-local, explicitly cross-test equivalent results; never manually
edit managed Garden files. Bennana must use its narrow physical-table bridge,
not pass cross-app graph SQL through its user SQL rewriter.

## 5. Zapohteh UI integration

1. Inventory all entry/edit/read sites before coding. At minimum wire:
   * `web/src/views/learn/NotesPanel.jsx`: the `NoteCard` body textarea and
     commentary textarea, for both lessons and books. Preserve `isOwn`; never
     open a picker or allow saving for another author's redacted note. Keep
     temporary IDs, 3-second `scheduleSave`, serialized `savesRef`, creation
     resolution and guarded rollback. Inserting a tag must call the same draft
     and schedule-save pipeline as typing. Prevent picker mouse/touch interaction
     from causing the existing blur handler to collapse the editor prematurely.
   * `web/src/views/learn/View.jsx`: the `highlightNote` textarea (not the
     selected highlight quote). Keep the whole-list save queue, confirmed IDs,
     validation and optimistic replay. Identify an edited highlight by stable
     `id`, not an ambiguous text/style/chapter tuple; investigate and fix that
     existing matching risk without collapsing duplicate identical highlights.
     Escape should close the picker first, rather than also closing the popup.
   * `web/src/views/library/BookExcerpts.jsx`: `ExcerptCard`'s comment editor
     and its `PUT .../comment` save; **not** the quote/content field, which is
     treated differently and can be sent to AI. Preserve save/cancel, error
     feedback and rollback. Re-render labels in `commentBlocks` safely.
   * Find any additional editable copy of these same fields, including dialogs,
     search results and mobile layouts; either wire the common component or
     document why the surface is read-only. Verify the actual running revision.
2. Add a reusable component under `web/src/components/` and pure helpers under
   `web/src/utils/`. React 19, Vite, `marked` and the existing design system are
   already installed; do not assume a rich-editor/test library. The existing
   `ds/TextArea/TextArea.jsx` owns its internal DOM ref: explicitly add safe ref
   forwarding/composition if it is reused; do not break autogrow, limits,
   selection or existing callers.
3. Preserve one canonical raw string in application state. Use a reversible
   editor model (text nodes plus noneditable reference tokens carrying the raw
   marker) or a rigorously tested equivalent; serialize back to exactly the
   original raw string before every save. Do not persist generated HTML or
   labels. Manage beforeinput/input, selection replacement, paste, cut, undo,
   redo, caret restoration, IME composition and multi-byte text. Newline/Markdown
   behavior must survive round-trip. Partial token editing must not silently
   turn one ID into another; delete a token atomically or enter an explicit raw
   mode. An accessible plain textarea raw-mode fallback is mandatory. Browser
   labels are display-only; failed resolution must never erase markers.
4. Trigger at the active caret, not simply the last `@` anywhere in the text.
   Do not trigger inside emails, escaped markers, existing markers or a closed
   native `@(...)` callout. Define command-vs-query parsing consistently with
   Bennana: `@` opens all; `@book `, etc. set a filter; `@search` searches all.
   Selecting an item with multiple parts shows choices; a one-part item inserts
   immediately. If no selection is made, the typed text remains literal. Do
   not use client-generated graph IDs or silently choose a similarly named item.
   Check character limits against **serialized raw text**, and do not truncate a
   marker mid-token.
5. Debounce search around 200–300 ms; cancel obsolete requests and guard late
   responses against changed draft, caret, owner and unmount. Provide loading,
   empty, error/retry and pagination states; no background graph writes on hover.
   Use combobox/listbox ARIA, active descendant, arrow keys, Enter selection,
   Escape dismissal, normal Tab/focus behavior and screen-reader status.
   Position the picker in/above modals and sidebars without clipping; support
   viewport resize, scrolling, touch, zoom and reduced motion.
6. Batch-resolve markers for owner read views, cache only in memory keyed by
   authenticated owner + ID + part, clear on logout/account change, and
   revalidate on focus/navigation as appropriate. Render tags as React nodes,
   never interpolate private labels into `dangerouslySetInnerHTML` or a Markdown
   attribute. `NotesPanel` currently uses `marked.parse` plus
   `dangerouslySetInnerHTML`; replace/refactor the relevant rendering safely,
   preserving Markdown without treating generated label text as trusted markup.
   Existing foreign/redacted views must never call resolve using the owner's
   markers or render stored raw IDs. Retired/missing/cleared-part tags show a
   neutral unavailable label while retaining original raw bytes in owner edits.
7. Define authorized navigation per source type. Use existing `bookPath`,
   lesson/virtual and search-selection routes where they can select the exact
   stable native item; build destinations only on the server from allowlisted
   types and IDs. For Bennana targets, use a configured known Bennana origin and
   supported route, not a text-derived URL. Cross-app navigation opens the other
   app and requires its own authenticated session; do not send JWTs in URLs or
   assume the two browser sessions share credentials. If exact destination or
   session is unavailable, offer a safe clear fallback rather than a guessed
   redirect. Do not trigger AI, translation generation, jobs or emails merely
   to preview a tag.
8. Add an owner-only “Referenced by” disclosure on the supported resource and
   note detail surfaces. Resolve the native resource through the new identity
   lookup, then fetch a page via backlinks; distinguish no references from
   loading, failures, and unavailable anchor. Each result shows its source
   kind, field and target part and navigates through the same safe resolver;
   paginate and revalidate on open. Do not show this control for other authors'
   shared notes. Inventory resource details and document any source types that
   lack an exact navigable location rather than inventing a link.

## 6. Privacy, compatibility and testing gates

* Owner-only lookup/resolve/backlinks; reject forged foreign IDs with the same
  unavailable result as missing IDs. Test a collaborator with revoked lesson
  access and a different account with matching native numeric IDs. No title,
  marker ID, part or label in collaborator, public-token, share, follower, search
  preview, notification, export-for-others, or error/log response. Reaudit all
  serializers; existing redaction sites are not proof of complete coverage.
  Never save a redacted copy over the author's original. Do not send private
  markers, target text or labels to AI/proofreading, OCR, telemetry or analytics.
* Unit-test grammar including escapes, max int64, malformed markers, native
  `@(...)`, Unicode/UTF-16 offsets, pasted and repeated tokens, two fields and
  parts, caret, IME, undo/redo, selection, failed resolution and stale responses.
  Test DOM injection with adversarial titles and Markdown. Keep Zapohteh tests
  **outside its repository** in `/Users/vps/repos/garden` harnesses.
* On disposable isolated MySQL with synthetic users, test lookup/resolve for
  every type/part, access revocation, empty fields, deletion/retirement, error
  rollback, duplicate and concurrent saves, pagination and cross-owner SQL
  isolation. Test real Zapohteh book-note → Bennana commentary and real Bennana
  annotation → Zapohteh Virtual in one same-owner fixture, then backlinks.
  Verify committed native text and exact `garden_synapses` rows, including
  unchanged unavailable links; never point test binaries at production.
* Exercise every listed editor via browser: creation, autosave, edit, failure,
  reload, deletion, copy/paste, mobile and keyboard; other-author read-only
  flows; exact routes; login expiry and cross-app independently authenticated
  navigation. Run `npm run build`, relevant lint/checks, Go compile/vet and
  isolated integration harness. There is no existing frontend test runner in
  `web/package.json`; set up a Garden-only permitted harness or use a documented
  browser test setup rather than assuming Jest/Vitest/Playwright is installed.
* Rehearse backups/restore including existing IDs and links; do not run tests
  using personal production notes or send paid/outbound calls. Build from clean
  reviewed contexts using the deployed runtime contract. Deploy backend routes
  before or atomically with their frontend; older clients continue to use raw
  text and native writes. Keep images/backup for rollback, but older writers can
  expose markers or fail to maintain edges, so never casually roll back after
  marker-bearing writes. Do not run unrelated `0040` or Pineapple changes as
  part of this release. Verify authenticated real-user reads when authorized,
  record exact versions and untested cases, and preserve any preexisting edits.

## 7. Definition of done

Both plans' common API contract is implemented consistently; every eligible
Zapohteh editor listed above can select and display a same-owner cross-app target;
save/reload yields the exact marker and expected field-specific edge; backlinks
work for accessible targets; unavailable links remain safe; all privacy and
browser/isolated DB gates pass; both app builds deploy independently without
accidentally including concurrent work. Only then report the picker complete.