import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useMatch, useNavigate, useSearchParams } from "react-router-dom";
import { ROUTE_CREATE, ROUTE_LIBRARY_BOOKS, ROUTE_LIBRARY_LISTS, ROUTE_LIBRARY_SHELVES, bookPath } from "@constants";
import { Button } from "@ds";
import { CompletionButton, ContentRating, ContentCardBadge, ContentCardLinks, ContentDuration, ContentProgress, useContentCardLinks, useContentSelection } from "@components/shared";
import { GroupForm } from "./GroupForm";
import { ShelfForm } from "./ShelfForm";
import { BookEditDialog } from "./BookEditDialog";
import { LibraryDialog } from "./LibraryDialog";
import { LibraryImage } from "./LibraryImage";
import { bookLocationLabel, libraryRequest } from "./libraryApi";
import { useAppContext } from "@views/context/appContextProvider";
import { useContentFilters } from "../useContentFilters";
import { FilterSyncStatus } from "../FilterSyncStatus";
import { ContentFilters, ContentTabs } from "../ContentFilters";
import { BulkActions } from "../BulkActions";
import { STATUS_OPTIONS, matchesContentFilters, parseContentFilters, parseContentSorts, sortContentItems } from "../contentFilterUtils";
import { bulkStatusPatch, revertPatch } from "../bulkChanges";

const empty = { books: [], categories: [], lists: [], shelves: [], icons: [] };
const BOOK_STATUS_OPTIONS = [...STATUS_OPTIONS, "Review"];
const bookProgressPercent = (book) => (book.isRead ? 100 : book.totalPages > 0 ? Math.round((100 * book.currentPage) / book.totalPages) : 0);
const cardIconButton = "inline-flex h-9 w-9 items-center justify-center rounded-lg text-dr-accent hover:bg-dr-accent-light";
const cardDeleteButton = "inline-flex h-9 w-9 items-center justify-center rounded-lg text-dr-danger hover:bg-dr-danger/10";

export function LibraryView() {
  const navigate = useNavigate();
  const { showToast } = useAppContext();
  const linkGroups = useContentCardLinks();
  const [searchParams, setSearchParams] = useSearchParams();
  const listsMatch = useMatch(ROUTE_LIBRARY_LISTS);
  const shelvesMatch = useMatch(ROUTE_LIBRARY_SHELVES);
  const tab = listsMatch ? "lists" : shelvesMatch ? "shelves" : "books";
  const { values: filters, update: updateFilter, ready: filtersReady, error: filterError, retry: retryFilters } = useContentFilters("books", { query: "", sort: "recent" });
  const selection = useContentSelection();
  const listParam = searchParams.get("list");
  const list = listParam ?? "";
  const setList = (value) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set("list", value);
      return next;
    });
  };
  const shelfParam = searchParams.get("shelf");
  const shelf = shelfParam ?? "";
  const setShelf = (value) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set("shelf", value);
      else next.delete("shelf");
      return next;
    });
  };
  const [data, setData] = useState(empty);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { query, sort } = filters;
  const setQuery = (value) => updateFilter("query", value);
  const [editor, setEditor] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [copying, setCopying] = useState(null);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [reviewing, setReviewing] = useState(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState("");

  const load = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    try {
      setData(await libraryRequest("", { signal }));
    } catch (err) {
      if (err.name !== "AbortError") setError(err.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    const sync = (event) => {
      if (event.detail.kind !== "book") return;
      const { id, completed, started, currentPage, totalPages, firstCompletion } = event.detail;
      setData((current) => ({ ...current, books: current.books.map((book) => String(book.id) === String(id) ? { ...book, isRead: completed, finishedAt: completed ? (book.finishedAt || (firstCompletion ? new Date().toISOString() : null)) : null, startedAt: started && !book.readingStarted ? new Date().toISOString() : book.startedAt, readingStarted: started ?? book.readingStarted, currentPage: currentPage ?? book.currentPage, totalPages: totalPages === undefined ? book.totalPages : totalPages } : book) }));
    };
    window.addEventListener("asset-completion-saved", sync);
    return () => window.removeEventListener("asset-completion-saved", sync);
  }, []);

  const saved = () => {
    setEditor(null);
    setNotice("Saved to My Library.");
    load();
  };
  // Applies a bulk action optimistically to the local list and returns an undo function.
  const applyBookOptimistic = (item, change) => {
    const id = String(item.id);
    if (change.action === "delete") {
      setData((current) => ({ ...current, books: current.books.filter((book) => String(book.id) !== id) }));
      return () => setData((current) => (current.books.some((book) => String(book.id) === id) ? current : { ...current, books: [item, ...current.books] }));
    }
    const patch = change.action === "status" ? bulkStatusPatch(item, change.status, "readingStarted")
      : change.action === "subjects" ? { categoryIds: change.subjectIds }
        : change.action === "lists" ? { listIds: change.listIds }
          : change.action === "shelf" ? { shelfId: change.shelfId, shelfSectionId: change.shelfSectionId }
            : null;
    if (!patch) return undefined;
    setData((current) => ({ ...current, books: current.books.map((book) => (String(book.id) === id ? { ...book, ...patch } : book)) }));
    const restore = revertPatch(item, patch);
    return () => setData((current) => ({ ...current, books: current.books.map((book) => (String(book.id) === id ? { ...book, ...restore } : book)) }));
  };
  const parsedFilters = useMemo(() => parseContentFilters(query), [query]);
  const sortClauses = useMemo(() => parseContentSorts(parsedFilters), [parsedFilters]);
  const filteredByQuery = useMemo(
    () =>
      data.books.filter(
        (book) =>
          (!shelf || String(book.shelfId) === shelf) &&
          matchesContentFilters(
            { ...book, subjectIds: book.categoryIds, started: book.readingStarted },
            parsedFilters,
            data.categories,
            { allowSort: true, shelves: data.shelves },
          ),
      ),
    [data, parsedFilters, shelf],
  );
  const filtered = useMemo(() => {
    const matching = filteredByQuery.filter((book) => !list || book.listIds.includes(Number(list)));
    if (sortClauses.some((clause) => clause.field)) return sortContentItems(matching.map((book) => ({ ...book, name: book.title })), sortClauses);
    return [...matching].sort((a, b) =>
      sort === "title"
        ? a.title.localeCompare(b.title)
        : sort === "author"
          ? a.author.localeCompare(b.author)
          : b.id - a.id,
    );
  }, [filteredByQuery, list, sort, sortClauses]);
  const listCounts = useMemo(
    () => Object.fromEntries(data.lists.map((item) => [String(item.id), filteredByQuery.filter((book) => book.listIds.includes(item.id)).length])),
    [data.lists, filteredByQuery],
  );

  const remove = async () => {
    if (busy || !deleting) return;
    setBusy(true);
    setDeleteError("");
    try {
      await libraryRequest(
        deleting.kind === "books"
          ? `/books/${deleting.item.id}`
          : `/groups/${deleting.kind}/${deleting.item.id}`,
        { method: "DELETE" },
      );
      if (deleting.kind === "lists" && list === String(deleting.item.id))
        setList("");
      if (deleting.kind === "shelves" && shelf === String(deleting.item.id))
        setShelf("");
      setDeleting(null);
      setNotice(
        deleting.kind === "books"
          ? "Book deleted."
          : deleting.kind === "shelves"
            ? "Shelf deleted. Books are preserved; their shelf assignment is cleared."
            : "Deleted. Books are preserved when a list is removed.",
      );
      load();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const askDelete = (kind, item) => {
    setDeleteError("");
    setDeleting({ kind, item });
  };

  const copyShelf = async (item) => {
    if (copying) return;
    setCopying(item.id);
    try {
      await libraryRequest("/groups/shelves", {
        method: "POST",
        body: JSON.stringify({
          name: `${item.name} copy`,
          description: item.description,
          icon: item.icon,
          color: item.color,
          sections: (item.sections || []).map((section) => ({ name: section.name })),
        }),
      });
      setNotice("Shelf copied.");
      load();
    } catch (err) {
      showToast({ type: "danger", message: err.message });
    } finally {
      setCopying(null);
    }
  };

  const approveReview = async () => {
    if (!reviewing || reviewBusy) return;
    setReviewBusy(true);
    setReviewError("");
    try {
      await libraryRequest(`/books/${reviewing.id}/review`, { method: "POST" });
      setData((current) => ({ ...current, books: current.books.map((book) => book.id === reviewing.id ? { ...book, reviewRequired: false, reviewWarning: "" } : book) }));
      setReviewing(null);
      showToast({ type: "success", message: "Book marked as reviewed." });
    } catch (err) {
      setReviewError(err.message);
    } finally {
      setReviewBusy(false);
    }
  };

  if (!filtersReady) return filterError ? <FilterSyncStatus error={filterError} retry={retryFilters} /> : <p role='status' className='py-12 text-center text-dr-text-muted'>Loading saved filters…</p>;

  return (
    <div className='space-y-6'>
      <header className='flex flex-wrap items-start justify-between gap-4'>
        <div>
          <div className='flex items-center gap-2'>
            <h1 className='text-3xl font-bold text-dr-text'>My Library</h1>
            <Link
              to={`${ROUTE_CREATE}/books`}
              aria-label='Add book'
              title='Add book'
              className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-accent hover:bg-dr-accent-light'
            >
              <ion-icon
                name='add-outline'
                className='text-2xl'
                aria-hidden='true'
              />
            </Link>
            {selection.selecting && selection.selected.size > 0 && <BulkActions entity='books' items={data.books.filter((book) => selection.selected.has(String(book.id)))} subjects={data.categories} lists={data.lists} shelves={data.shelves} onOptimisticChange={applyBookOptimistic} onComplete={() => selection.finish()} />}
          </div>
        </div>
      </header>
      <FilterSyncStatus error={filterError} retry={retryFilters} />
      {error && (
        <div
          role='alert'
          className='rounded-xl bg-dr-danger/10 p-4 text-sm text-dr-danger'
        >
          {error}
          <button
            type='button'
            onClick={() => load()}
            className='ml-3 underline'
          >
            Retry
          </button>
        </div>
      )}
      {notice && (
        <p
          role='status'
          className='flex items-center justify-between gap-3 rounded-xl bg-dr-accent-light p-3 text-sm'
        >
          {notice}
          <button
            type='button'
            aria-label='Dismiss notice'
            onClick={() => setNotice("")}
          >
            <ion-icon name='close-outline' aria-hidden='true' />
          </button>
        </p>
      )}
      {loading ? (
        <p role='status' className='py-12 text-center text-dr-text-muted'>
          Loading your library…
        </p>
      ) : tab === "books" ? (
        <div>
          <section className='min-w-0 space-y-4'>
            <ContentTabs
              label='Book lists'
              value={list}
              onChange={setList}
              options={[
                { value: "", label: `All (${filteredByQuery.length})`, icon: "library-outline" },
                ...data.lists.map((item) => ({
                  value: String(item.id),
                  label: `${item.name} (${listCounts[String(item.id)] ?? 0})`,
                  icon: item.icon,
                  color: item.color || "#2f6bff",
                })),
              ]}
            />
            <ContentFilters label='Filter books' value={query} onChange={setQuery} subjects={data.categories} shelves={data.shelves} statusOptions={BOOK_STATUS_OPTIONS} allowSort selectionPhase={selection.phase} onCycleSelecting={() => selection.cycleSelecting(filtered.map((book) => book.id))} />
            <p className='text-xs text-dr-text-muted'>
              {filtered.length} {filtered.length === 1 ? "book" : "books"} shown
            </p>
            <div className='grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6' onClickCapture={selection.selectCapture}>
              {filtered.map((book) => (
                <article key={book.id} data-select-id={book.id} className={selection.cardClass(book.id, "flex min-w-0 flex-col rounded-xl")}>
                  <div className='relative'>
                    <Link
                      to={bookPath(book)}
                      aria-label={`View details for ${book.title} by ${book.author}`}
                      className='block w-full rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-dr-accent focus-visible:ring-offset-2'
                    >
                      <LibraryImage
                        id={book.coverImageId}
                        alt={`Cover of ${book.title}`}
                        className='aspect-[2/3] w-full rounded-lg bg-dr-surface shadow-md'
                      />
                    </Link>
                    {book.reviewRequired ? <button type='button' onClick={() => { setReviewError(""); setReviewing(book); }} aria-label={`Review ${book.title}`} className='absolute right-2 top-2 z-10 rounded-lg bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dr-accent'>Review</button> : <CompletionButton
                      kind='book'
                      id={book.id}
                      className='absolute right-2 top-2 z-10'
                    />}
                    {!book.reviewRequired && <button type='button' onClick={() => setEditor({ kind: "books", item: book })} aria-label={`Edit ${book.title}`} title='Edit book' className='absolute right-14 top-2 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white text-dr-accent shadow-sm transition-colors hover:bg-dr-accent-light focus-visible:outline-2 focus-visible:outline-dr-accent'><ion-icon name='create-outline' className='text-xl' aria-hidden='true' /></button>}
                    <ContentCardBadge label='Book' className='right-2 top-14' />
                  </div>
                  <Link
                    to={bookPath(book)}
                    className='mt-2 block w-full min-w-0 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-dr-accent'
                  >
                    <h2 title={book.title} className='truncate font-semibold text-dr-text'>
                      {book.title}
                    </h2>
                    <p title={book.author} className='truncate text-sm text-dr-text-muted'>
                      {book.author}
                    </p>
                  </Link>
                  {!book.reviewRequired && (
                    <ContentProgress label='Reading progress' percent={bookProgressPercent(book)} />
                  )}
                  {bookLocationLabel(book, data.shelves) && (
                    <p title={bookLocationLabel(book, data.shelves)} className='mt-1 flex min-w-0 items-center gap-1 text-xs text-dr-text-muted'>
                      <ion-icon name='location-outline' className='shrink-0' aria-hidden='true' />
                      <span className='truncate'>{bookLocationLabel(book, data.shelves)}</span>
                    </p>
                  )}
                  {!book.reviewRequired && (
                    <div className='mt-2'>
                      <ContentRating contentType='book' contentId={book.id} label={`Your rating for ${book.title}`} />
                    </div>
                  )}
                  <div className='mt-auto flex items-center justify-start gap-1 pt-2'>
                    <ContentCardLinks kind='book' id={book.id} title={book.title} groups={linkGroups} />
                    <button type='button' className='flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-dr-danger shadow-none focus-visible:outline-2 focus-visible:outline-dr-danger' onClick={() => askDelete("books", book)} aria-label={`Delete ${book.title}`} title={`Delete ${book.title}`}><ion-icon name='trash-outline' className='text-lg' aria-hidden='true' /></button>
                    <ContentDuration minutes={book.totalPages > 0 ? book.totalPages * 250 / 238 : null} estimated />
                  </div>
                </article>
              ))}
            </div>
            {!filtered.length && (
              <div className='rounded-2xl border border-dashed border-dr-border px-6 py-16 text-center'>
                <ion-icon
                  name='book-outline'
                  className='text-4xl text-dr-accent'
                  aria-hidden='true'
                />
                <h2 className='mt-4 text-lg font-semibold'>
                  {data.books.length
                    ? "No matching books"
                    : "Your shelves start here"}
                </h2>
                <p className='mx-auto mt-2 max-w-md text-sm text-dr-text-muted'>
                  {data.books.length
                    ? "Try another search or clear your filters."
                    : "Add a book manually, from a reference, or by photographing its cover. Organize your physical library with locations, nested subjects, and personal lists."}
                </p>
              </div>
            )}
          </section>
        </div>
      ) : tab === "shelves" ? (
        <section className='space-y-4'>
          <header className='flex items-center justify-between gap-4'>
            <p className='max-w-xl text-sm text-dr-text-muted'>
              Create physical shelves with an icon, description, and as many
              sections as you need. Each book can be assigned one fixed shelf
              location.
            </p>
            <Button
              secondary
              type='button'
              onClick={() => setEditor({ kind: "shelves" })}
            >
              New shelf
            </Button>
          </header>
          <div className='grid gap-4 md:grid-cols-2'>
            {[...data.shelves]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((item) => (
                <article
                  key={item.id}
                  className='rounded-2xl border border-dr-border bg-dr-surface p-5'
                >
                  <div className='flex items-start gap-3'>
                    <ion-icon
                      name={item.icon}
                      style={{ color: item.color || "#2f6bff" }}
                      className='mt-0.5 shrink-0 text-xl'
                      aria-hidden='true'
                    />
                    <div className='min-w-0 flex-1'>
                      <h2 className='break-words font-semibold'>{item.name}</h2>
                      <p className='mt-2 whitespace-pre-wrap break-words text-sm text-dr-text-muted'>
                        {item.description || "No description yet."}
                      </p>
                      <div className='mt-3'>
                        <h3 className='text-xs font-semibold uppercase tracking-wide text-dr-text-muted'>Sections</h3>
                        {(item.sections || []).length ? (
                          <ul className='mt-1 flex flex-wrap gap-1.5'>
                            {(item.sections || []).map((section) => (
                              <li
                                key={section.id}
                                title={section.name}
                                className='flex h-[30px] w-[30px] items-center justify-center rounded-md bg-dr-bg text-[20px] font-bold uppercase leading-none text-dr-text'
                              >
                                {Array.from(section.name.trim()).slice(0, 2).join("").toUpperCase()}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className='mt-1 text-xs text-dr-text-muted'>No sections yet.</p>
                        )}
                      </div>
                    </div>
                  </div>
                  <footer className='mt-4 flex flex-wrap justify-end gap-2'>
                    <button
                      type='button'
                      aria-label={`Copy ${item.name}`}
                      title='Copy shelf'
                      disabled={!!copying}
                      onClick={() => copyShelf(item)}
                      className={`${cardIconButton} disabled:opacity-40`}
                    >
                      <ion-icon name={copying === item.id ? "sync-outline" : "copy-outline"} className={copying === item.id ? "animate-spin text-lg" : "text-lg"} aria-hidden='true' />
                    </button>
                    <button
                      type='button'
                      aria-label={`View books in ${item.name}`}
                      title='View books'
                      onClick={() => {
                        navigate(`${ROUTE_LIBRARY_BOOKS}?shelf=${encodeURIComponent(item.id)}`);
                      }}
                      className={cardIconButton}
                    >
                      <ion-icon name='eye-outline' className='text-lg' aria-hidden='true' />
                    </button>
                    <button
                      type='button'
                      aria-label={`Edit ${item.name}`}
                      title='Edit shelf'
                      onClick={() => setEditor({ kind: "shelves", item })}
                      className={cardIconButton}
                    >
                      <ion-icon name='create-outline' className='text-lg' aria-hidden='true' />
                    </button>
                    <button
                      type='button'
                      aria-label={`Delete ${item.name}`}
                      title='Delete shelf'
                      onClick={() => askDelete("shelves", item)}
                      className={cardDeleteButton}
                    >
                      <ion-icon name='trash-outline' className='text-lg' aria-hidden='true' />
                    </button>
                  </footer>
                </article>
              ))}
          </div>
          {!data.shelves.length && (
            <p className='rounded-2xl border border-dashed border-dr-border py-16 text-center text-dr-text-muted'>
              No shelves yet. Create your first one above.
            </p>
          )}
        </section>
      ) : (
        <section className='space-y-4'>
          <header className='flex items-center justify-between gap-4'>
            <p className='max-w-xl text-sm text-dr-text-muted'>
              Create flexible, icon-based lists such as Favorites or To Buy. A
              book can belong to any number of lists.
            </p>
            <Button
              secondary
              type='button'
              onClick={() => setEditor({ kind: "lists" })}
            >
              New list
            </Button>
          </header>
          <div className='grid gap-4 md:grid-cols-2'>
            {[...data.lists]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((item) => (
                <article
                  key={item.id}
                  className='rounded-2xl border border-dr-border bg-dr-surface p-5'
                >
                  <div className='flex items-start gap-3'>
                    <ion-icon
                      name={item.icon}
                      style={{ color: item.color || "#2f6bff" }}
                      className='mt-0.5 shrink-0 text-xl'
                      aria-hidden='true'
                    />
                    <div className='min-w-0 flex-1'>
                      <h2 className='break-words font-semibold'>{item.name}</h2>
                      <p className='mt-2 whitespace-pre-wrap break-words text-sm text-dr-text-muted'>
                        {item.description || "No description yet."}
                      </p>
                    </div>
                  </div>
                  <footer className='mt-4 flex flex-wrap justify-end gap-2'>
                    <button
                      type='button'
                      aria-label={`View books in ${item.name}`}
                      title='View books'
                      onClick={() => {
                        navigate(`${ROUTE_LIBRARY_BOOKS}?list=${encodeURIComponent(item.id)}`);
                      }}
                      className={cardIconButton}
                    >
                      <ion-icon name='eye-outline' className='text-lg' aria-hidden='true' />
                    </button>
                    <button
                      type='button'
                      aria-label={`Edit ${item.name}`}
                      title='Edit list'
                      onClick={() => setEditor({ kind: "lists", item })}
                      className={cardIconButton}
                    >
                      <ion-icon name='create-outline' className='text-lg' aria-hidden='true' />
                    </button>
                    <button
                      type='button'
                      aria-label={`Delete ${item.name}`}
                      title='Delete list'
                      onClick={() => askDelete("lists", item)}
                      className={cardDeleteButton}
                    >
                      <ion-icon name='trash-outline' className='text-lg' aria-hidden='true' />
                    </button>
                  </footer>
                </article>
              ))}
          </div>
          {!data.lists.length && (
            <p className='rounded-2xl border border-dashed border-dr-border py-16 text-center text-dr-text-muted'>
              No lists yet. Create your first one above.
            </p>
          )}
        </section>
      )}

      {reviewing && (
        <LibraryDialog title={`Review ${reviewing.title}`} busy={reviewBusy} onClose={() => setReviewing(null)}>
          <div className='space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900'>
            <p>Review the book information and chapter summaries before continuing. Other actions are unavailable until you review this book.</p>
            {reviewing.reviewWarning && <p className='whitespace-pre-wrap break-words'>{reviewing.reviewWarning}</p>}
            {reviewError && <p role='alert' className='text-dr-danger'>{reviewError}</p>}
            <Button primary type='button' disabled={reviewBusy} onClick={approveReview}>{reviewBusy ? "Saving…" : "Mark as reviewed"}</Button>
          </div>
        </LibraryDialog>
      )}
      {editor?.kind === "books" && (
        <BookEditDialog
          key={editor.item.id}
          book={data.books.find((item) => item.id === editor.item.id) || editor.item}
          categories={data.categories}
          lists={data.lists}
          shelves={data.shelves}
          onClose={() => setEditor(null)}
          onSaved={(updated) => setData((current) => ({ ...current, books: current.books.map((item) => item.id === updated.id ? updated : item) }))}
          onDelete={() => { setEditor(null); askDelete("books", editor.item); }}
        />
      )}
      {editor?.kind === "shelves" && (
        <ShelfForm
          shelf={editor.item}
          icons={data.icons}
          onClose={() => setEditor(null)}
          onSaved={saved}
          onChanged={load}
        />
      )}
      {editor && editor.kind !== "books" && editor.kind !== "shelves" && (
        <GroupForm
          kind={editor.kind}
          group={editor.item}
          categories={data.categories}
          icons={data.icons}
          onClose={() => setEditor(null)}
          onSaved={saved}
        />
      )}
      {deleting && (
        <LibraryDialog
          title={`Delete ${deleting.kind === "books" ? "book" : deleting.kind === "shelves" ? "shelf" : "list"}?`}
          busy={busy}
          onClose={() => setDeleting(null)}
          layer='confirmation'
        >
          <p className='text-sm'>
            Delete “{deleting.item.title || deleting.item.name}”?{" "}
            {deleting.kind === "books"
              ? deleting.item.reviewRequired ? "This permanently removes its catalog record and stored images." : "This removes the catalog record, not your physical book."
              : deleting.kind === "shelves"
                ? "Books will remain in your library and their shelf assignment will be cleared."
                : "Books will remain in your library."}
          </p>
          {deleteError && (
            <p role='alert' className='mt-4 text-sm text-dr-danger'>
              {deleteError}
            </p>
          )}
          <footer className='mt-6 flex justify-end gap-3'>
            <Button
              secondary
              type='button'
              disabled={busy}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </Button>
            <Button danger type='button' disabled={busy} onClick={remove}>
              {busy ? "Deleting…" : "Delete"}
            </Button>
          </footer>
        </LibraryDialog>
      )}
    </div>
  );
}
