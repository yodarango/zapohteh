import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useMatch, useNavigate, useSearchParams } from "react-router-dom";
import { ROUTE_CREATE, ROUTE_LIBRARY_BOOKS, ROUTE_LIBRARY_LISTS, bookPath } from "@constants";
import { Button, Select } from "@ds";
import { CompletionButton, ContentRating, ContentCardBadge, ContentCardLinks, ContentDuration, useContentCardLinks } from "@components/shared";
import { SubjectFilter } from "@components/shared/SubjectFilter";
import { GroupForm } from "./GroupForm";
import { BookEditDialog } from "./BookEditDialog";
import { LibraryDialog, libraryControl } from "./LibraryDialog";
import { LibraryImage } from "./LibraryImage";
import { descendantIds, libraryRequest } from "./libraryApi";
import { useAppContext } from "@views/context/appContextProvider";
import { useContentFilters } from "../useContentFilters";
import { FilterSyncStatus } from "../FilterSyncStatus";

const empty = { books: [], categories: [], lists: [], icons: [] };

export function LibraryView() {
  const navigate = useNavigate();
  const { showToast } = useAppContext();
  const linkGroups = useContentCardLinks();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = useMatch(ROUTE_LIBRARY_LISTS) ? "lists" : "books";
  const { values: filters, update: updateFilter, ready: filtersReady, error: filterError, retry: retryFilters } = useContentFilters("books", { query: "", category: "", list: "", location: "", readingState: "all", sort: "recent" });
  const listParam = searchParams.get("list");
  const list = listParam ?? filters.list;
  const setList = (value) => {
    updateFilter("list", value);
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set("list", value);
      else next.delete("list");
      return next;
    });
  };
  useEffect(() => {
    if (filtersReady && listParam !== null && listParam !== filters.list) updateFilter("list", listParam);
  }, [filtersReady, listParam, filters.list, updateFilter]);
  const [data, setData] = useState(empty);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { query, category, location, readingState, sort } = filters;
  const setQuery = (value) => updateFilter("query", value);
  const setCategory = (value) => updateFilter("category", value);
  const setLocation = (value) => updateFilter("location", value);
  const setReadingState = (value) => updateFilter("readingState", value);
  const setSort = (value) => updateFilter("sort", value);
  const [editor, setEditor] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [reviewing, setReviewing] = useState(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const completionTimers = useRef(new Map());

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
    const timers = completionTimers.current;
    const sync = (event) => {
      if (event.detail.kind !== "book") return;
      const { id, completed, started, currentPage, totalPages } = event.detail;
      clearTimeout(timers.get(id));
      const apply = () => {
        timers.delete(id);
        setData((current) => ({ ...current, books: current.books.map((book) => String(book.id) === String(id) ? { ...book, isRead: completed, readingStarted: started ?? book.readingStarted, currentPage: currentPage ?? book.currentPage, totalPages: totalPages === undefined ? book.totalPages : totalPages } : book) }));
      };
      if (completed && readingState === "in-progress" && event.detail.firstCompletion) timers.set(id, setTimeout(apply, 3500));
      else apply();
    };
    window.addEventListener("asset-completion-saved", sync);
    return () => window.removeEventListener("asset-completion-saved", sync);
  }, [readingState]);
  useEffect(() => {
    const timers = completionTimers.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  const saved = () => {
    setEditor(null);
    setNotice("Saved to My Library.");
    load();
  };
  const hasFilters = Boolean(query || category || list || location || readingState !== "all");
  const locations = [
    ...new Set(data.books.map((book) => book.location).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));
  const filtered = useMemo(() => {
    const descendants = category
      ? descendantIds(category, data.categories)
      : null;
    const search = query.trim().toLocaleLowerCase();
    return data.books
      .filter(
        (book) =>
          (!search ||
            [
              book.title,
              book.author,
              book.description,
              book.isbn,
              book.location,
            ].some((value) => value.toLocaleLowerCase().includes(search))) &&
          (!descendants ||
            book.categoryIds.some((id) => descendants.has(id))) &&
          (!list || book.listIds.includes(Number(list))) &&
          (readingState === "all" || (book.isRead ? "finished" : book.readingStarted ? "in-progress" : "not-started") === readingState) &&
          (!location ||
            (location === "__none__"
              ? !book.location
              : book.location === location)),
      )
      .sort((a, b) =>
        sort === "title"
          ? a.title.localeCompare(b.title)
          : sort === "author"
            ? a.author.localeCompare(b.author)
            : b.id - a.id,
      );
  }, [data, query, category, list, location, sort, readingState]);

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
      setDeleting(null);
      setNotice(deleting.kind === "books" ? "Book deleted." : "Deleted. Books are preserved when a list is removed.");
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
              to={`${ROUTE_CREATE}?type=books`}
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
          </div>
          <p className='mt-2 text-sm text-dr-text-muted'>
            {data.books.length} {data.books.length === 1 ? "book" : "books"}{" "}
            cataloged · A place for every book, and every book in its place.
          </p>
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
            <div className='flex flex-wrap gap-3'>
              <input
                type='search'
                aria-label='Search books'
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder='Search title, author, ISBN, description…'
                className={`${libraryControl} min-w-0`}
              />
              <SubjectFilter
                subjects={data.categories}
                selectedIds={category ? [Number(category)] : []}
                onChange={(ids) => setCategory(ids.size ? String([...ids][0]) : "")}
                multiple={false}
                className='sm:w-48'
              />
              <Select
                aria-label='Filter by lists'
                placeholder='Lists'
                value={list}
                onChange={setList}
                options={[
                  { value: "", label: "All lists" },
                  ...data.lists.map((item) => ({
                    value: String(item.id),
                    label: item.name,
                    icon: item.icon,
                  })),
                ]}
                className='sm:w-48'
              />
              <Select
                aria-label='Filter by physical location'
                value={location}
                onChange={setLocation}
                options={[
                  { value: "", label: "All locations" },
                  { value: "__none__", label: "No location" },
                  ...locations.map((item) => ({ value: item, label: item })),
                ]}
                className='sm:w-48'
              />
              <Select
                aria-label='Filter by read status'
                value={readingState}
                onChange={setReadingState}
                options={[
                  { value: "all", label: "All reading states" },
                  { value: "not-started", label: "Not started" },
                  { value: "in-progress", label: "In progress" },
                  { value: "finished", label: "Finished" },
                ]}
                className='sm:w-48'
              />
              <Select
                aria-label='Sort books'
                value={sort}
                onChange={setSort}
                options={[
                  { value: "recent", label: "Recently added" },
                  { value: "title", label: "Title A–Z" },
                  { value: "author", label: "Author A–Z" },
                ]}
                className='sm:w-40'
              />
              {hasFilters && <button type='button' onClick={() => { setQuery(""); setCategory(""); setList(""); setLocation(""); setReadingState("all"); }} className='inline-flex cursor-pointer items-center gap-1 self-center border-0 bg-transparent p-0 text-sm font-medium text-dr-accent shadow-none hover:border-0 hover:bg-transparent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dr-accent'><ion-icon name='close-outline' aria-hidden='true' className='text-lg' />Clear</button>}
            </div>
            <p className='text-xs text-dr-text-muted'>
              {filtered.length} {filtered.length === 1 ? "book" : "books"} shown
            </p>
            <div className='grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'>
              {filtered.map((book) => (
                <article key={book.id} className='flex min-w-0 flex-col'>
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
                      className='mt-0.5 shrink-0 text-xl text-dr-accent'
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
                      onClick={() => {
                        setCategory("");
                        navigate(`${ROUTE_LIBRARY_BOOKS}?list=${encodeURIComponent(item.id)}`);
                      }}
                      className='rounded-lg px-3 py-2 text-sm text-dr-accent'
                    >
                      View books
                    </button>
                    <button
                      type='button'
                      onClick={() => setEditor({ kind: "lists", item })}
                      className='rounded-lg px-3 py-2 text-sm text-dr-accent'
                    >
                      Edit
                    </button>
                    <button
                      type='button'
                      aria-label={`Delete ${item.name}`}
                      onClick={() => askDelete("lists", item)}
                      className='rounded-lg p-2 text-dr-text-muted hover:text-dr-danger'
                    >
                      <ion-icon name='trash-outline' aria-hidden='true' />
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
          onClose={() => setEditor(null)}
          onSaved={(updated) => setData((current) => ({ ...current, books: current.books.map((item) => item.id === updated.id ? updated : item) }))}
          onDelete={() => { setEditor(null); askDelete("books", editor.item); }}
        />
      )}
      {editor && editor.kind !== "books" && (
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
          title={`Delete ${deleting.kind === "books" ? "book" : "list"}?`}
          busy={busy}
          onClose={() => setDeleting(null)}
        >
          <p className='text-sm'>
            Delete “{deleting.item.title || deleting.item.name}”?{" "}
            {deleting.kind === "books"
              ? deleting.item.reviewRequired ? "This permanently removes its catalog record and stored images." : "This removes the catalog record, not your physical book."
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
