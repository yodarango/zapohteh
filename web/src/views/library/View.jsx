import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useMatch, useNavigate, useSearchParams } from "react-router-dom";
import { ROUTE_CREATE, ROUTE_LIBRARY_BOOKS, ROUTE_LIBRARY_LISTS, ROUTE_LIBRARY_SHELVES, bookPath } from "@constants";
import { Button, PopupMenu, PopupMenuItem, PopupMenuDivider } from "@ds";
import { CompletionButton, ContentRating, ContentCardBadge, ContentCardLinks, ContentDuration, ContentProgress, useContentSelection } from "@components/shared";
import { GroupForm } from "./GroupForm";
import { ShelfForm } from "./ShelfForm";
import { BookEditDialog } from "./BookEditDialog";
import { LibraryDialog } from "./LibraryDialog";
import { LibraryImage } from "./LibraryImage";
import { bookLocationLabel, libraryRequest } from "./libraryApi";
import { useAppContext } from "@views/context/appContextProvider";
import { usePreserveScroll } from "@utils";
import { useContentFilters } from "../useContentFilters";
import { FilterSyncStatus } from "../FilterSyncStatus";
import { ContentFilters, ContentTabs } from "../ContentFilters";
import { BulkActions } from "../BulkActions";
import { STATUS_OPTIONS } from "../contentFilterUtils";
import { bulkStatusPatch, revertPatch } from "../bulkChanges";

const emptyMeta = { categories: [], lists: [], shelves: [], icons: [] };
const PAGE_SIZE = 20;
const BOOK_STATUS_OPTIONS = [...STATUS_OPTIONS, "Review"];
const bookProgressPercent = (book) => (book.isRead ? 100 : book.totalPages > 0 ? Math.round((100 * book.currentPage) / book.totalPages) : 0);
const filledIcon = (name) => String(name || "").replace(/-outline$/, "");

export function LibraryView() {
  const navigate = useNavigate();
  const { showToast } = useAppContext();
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
  const [meta, setMeta] = useState(emptyMeta);
  const [subjectsLoading, setSubjectsLoading] = useState(false);
  const [shelvesLoading, setShelvesLoading] = useState(false);
  const loadedPartsRef = useRef({});
  const loadingPartsRef = useRef(new Set());
  const [books, setBooks] = useState([]);
  const [total, setTotal] = useState(0);
  const [filteredTotal, setFilteredTotal] = useState(0);
  const [libraryTotal, setLibraryTotal] = useState(0);
  const [listCounts, setListCounts] = useState({});
  const [hasMore, setHasMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { query, sort } = filters;
  // Library results come from a server fetch, so restore the viewport when the
  // fetch finishes and the grid re-renders (not while typing or paging).
  usePreserveScroll(loading);
  const setQuery = (value) => updateFilter("query", value);
  const [editor, setEditor] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [copying, setCopying] = useState(null);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [reviewing, setReviewing] = useState(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState("");

  // Fetch a single meta part on demand and cache it. Parts are re-requested only
  // after a mutation forces a refresh.
  const loadMetaPart = useCallback(async (part, { force = false } = {}) => {
    if (!force && loadedPartsRef.current[part]) return;
    if (loadingPartsRef.current.has(part)) return;
    loadingPartsRef.current.add(part);
    if (part === "categories") setSubjectsLoading(true);
    if (part === "shelves") setShelvesLoading(true);
    try {
      const result = await libraryRequest(`?parts=${part}`);
      setMeta((current) => ({ ...current, [part]: result[part] || [] }));
      loadedPartsRef.current[part] = true;
    } catch (err) {
      if (err.name !== "AbortError") setError(err.message);
    } finally {
      loadingPartsRef.current.delete(part);
      if (part === "categories") setSubjectsLoading(false);
      if (part === "shelves") setShelvesLoading(false);
    }
  }, []);

  const refreshMetaPart = useCallback((part) => loadMetaPart(part, { force: true }), [loadMetaPart]);
  const handleNeedSubjects = useCallback(() => loadMetaPart("categories"), [loadMetaPart]);
  const handleNeedShelves = useCallback(() => loadMetaPart("shelves"), [loadMetaPart]);

  const booksPath = useCallback((pageOffset) => {
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(pageOffset) });
    if (list) params.set("list", list);
    if (shelf) params.set("shelf", shelf);
    if (query) params.set("query", query);
    if (sort) params.set("sort", sort);
    return `/books?${params.toString()}`;
  }, [list, shelf, query, sort]);

  const fetchBooks = useCallback(async (pageOffset, { append = false, signal } = {}) => {
    const result = await libraryRequest(booksPath(pageOffset), { signal });
    const next = result.books || [];
    setBooks((current) => (append ? [...current, ...next] : next));
    setTotal(result.total ?? 0);
    setFilteredTotal(result.filteredTotal ?? 0);
    setLibraryTotal(result.libraryTotal ?? 0);
    setListCounts(result.listCounts ?? {});
    setOffset(pageOffset + next.length);
    setHasMore(!!result.hasMore);
  }, [booksPath]);

  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);
  const quietRequestRef = useRef(null);
  // Re-fetch the first page without flipping the full-screen loading state, so a
  // saved edit can re-apply server-side filters (e.g. @shelf: None) in place.
  const refreshQuietly = useCallback(async () => {
    quietRequestRef.current?.abort();
    const controller = new AbortController();
    quietRequestRef.current = controller;
    try {
      await fetchBooks(0, { signal: controller.signal });
    } catch (err) {
      if (err.name !== "AbortError") setError(err.message);
    } finally {
      if (quietRequestRef.current === controller) quietRequestRef.current = null;
    }
  }, [fetchBooks]);

  useEffect(() => {
    if (tab === "books") loadMetaPart("lists");
    else if (tab === "shelves") loadMetaPart("shelves");
    else if (tab === "lists") loadMetaPart("lists");
  }, [tab, loadMetaPart]);

  useEffect(() => {
    if (editor?.kind === "books") {
      loadMetaPart("categories");
      loadMetaPart("shelves");
      loadMetaPart("lists");
    } else if (editor?.kind === "shelves" || editor?.kind === "lists") {
      loadMetaPart("icons");
    }
    if (selection.selecting) {
      loadMetaPart("categories");
      loadMetaPart("shelves");
      loadMetaPart("lists");
    }
  }, [editor?.kind, selection.selecting, loadMetaPart]);

  useEffect(() => {
    if (!filtersReady) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetchBooks(0, { signal: controller.signal })
      .catch((err) => {
        if (err.name !== "AbortError") setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [filtersReady, fetchBooks, refreshKey]);

  const loadMore = useCallback(async () => {
    if (loading || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      await fetchBooks(offset, { append: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingMore(false);
    }
  }, [loading, loadingMore, hasMore, offset, fetchBooks]);

  const sentinelRef = useRef(null);
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) loadMore();
    }, { rootMargin: "400px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadMore]);

  useEffect(() => {
    const sync = (event) => {
      if (event.detail.kind !== "book") return;
      const { id, completed, started, currentPage, totalPages, firstCompletion } = event.detail;
      setBooks((current) => current.map((book) => String(book.id) === String(id) ? { ...book, isRead: completed, finishedAt: completed ? (book.finishedAt || (firstCompletion ? new Date().toISOString() : null)) : null, startedAt: started && !book.readingStarted ? new Date().toISOString() : book.startedAt, readingStarted: started ?? book.readingStarted, currentPage: currentPage ?? book.currentPage, totalPages: totalPages === undefined ? book.totalPages : totalPages } : book));
    };
    window.addEventListener("asset-completion-saved", sync);
    return () => window.removeEventListener("asset-completion-saved", sync);
  }, []);

  const saved = (part) => {
    setEditor(null);
    setNotice("Saved to My Library.");
    refreshMetaPart(part);
    refresh();
  };
  // Applies a bulk action optimistically to the local list and returns an undo function.
  const applyBookOptimistic = (item, change) => {
    const id = String(item.id);
    if (change.action === "delete") {
      setBooks((current) => current.filter((book) => String(book.id) !== id));
      return () => setBooks((current) => (current.some((book) => String(book.id) === id) ? current : [item, ...current]));
    }
    const patch = change.action === "status" ? bulkStatusPatch(item, change.status, "readingStarted")
      : change.action === "subjects" ? { categoryIds: change.subjectIds }
        : change.action === "lists" ? { listIds: change.listIds }
          : change.action === "shelf" ? { shelfId: change.shelfId, shelfSectionId: change.shelfSectionId }
            : null;
    if (!patch) return undefined;
    setBooks((current) => current.map((book) => (String(book.id) === id ? { ...book, ...patch } : book)));
    const restore = revertPatch(item, patch);
    return () => setBooks((current) => current.map((book) => (String(book.id) === id ? { ...book, ...restore } : book)));
  };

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
      if (deleting.kind === "shelves") refreshMetaPart("shelves");
      else if (deleting.kind === "lists") refreshMetaPart("lists");
      refresh();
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
      refreshMetaPart("shelves");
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
      setBooks((current) => current.map((book) => book.id === reviewing.id ? { ...book, reviewRequired: false, reviewWarning: "" } : book));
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
      <div className={selection.selecting ? "sticky top-[72px] z-20 bg-dr-bg pb-3 space-y-6" : "space-y-6"}>
        <header className='flex flex-wrap items-start justify-between gap-4'>
        <div>
          <div className='flex items-center gap-2'>
            <h1 className='text-3xl font-bold text-dr-text'>My Library</h1>
            {tab === "books" ? (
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
            ) : (
              <button
                type='button'
                onClick={() => setEditor({ kind: tab })}
                aria-label={tab === "shelves" ? "Add shelf" : "Add list"}
                title={tab === "shelves" ? "Add shelf" : "Add list"}
                className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-accent hover:bg-dr-accent-light'
              >
                <ion-icon
                  name='add-outline'
                  className='text-2xl'
                  aria-hidden='true'
                />
              </button>
            )}
            {selection.selecting && selection.selected.size > 0 && <BulkActions entity='books' items={books.filter((book) => selection.selected.has(String(book.id)))} subjects={meta.categories} lists={meta.lists} shelves={meta.shelves} onOptimisticChange={applyBookOptimistic} onComplete={() => selection.finish()} />}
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
            onClick={() => { refresh(); refreshMetaPart(tab === "shelves" ? "shelves" : "lists"); }}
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
      {tab === "books" && (
        <section className='min-w-0 space-y-4'>
          <ContentTabs
            label='Book lists'
            value={list}
            onChange={setList}
            options={[
              { value: "", label: `All (${filteredTotal})`, icon: "library-outline" },
              ...meta.lists.map((item) => ({
                value: String(item.id),
                label: `${item.name} (${listCounts[String(item.id)] ?? 0})`,
                icon: item.icon,
                color: item.color || "#2f6bff",
              })),
            ]}
          />
          <ContentFilters label='Filter books' value={query} onChange={setQuery} subjects={meta.categories} shelves={meta.shelves} subjectsLoading={subjectsLoading} shelvesLoading={shelvesLoading} onNeedSubjects={handleNeedSubjects} onNeedShelves={handleNeedShelves} statusOptions={BOOK_STATUS_OPTIONS} allowSort selectionPhase={selection.phase} onCycleSelecting={() => selection.cycleSelecting(books.map((book) => book.id))} />
        </section>
      )}
      </div>
      {tab === "books" ? (
        <div>
          <section className='min-w-0 space-y-4'>
            {loading ? (
              <p role='status' className='py-12 text-center text-dr-text-muted'>
                Loading your library…
              </p>
            ) : (
              <>
            <p className='text-xs text-dr-text-muted'>
              {total} {total === 1 ? "book" : "books"} shown
            </p>
            <div className='grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6' onClickCapture={selection.selectCapture}>
              {books.map((book) => (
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
                      initialCompleted={book.isRead}
                      initialStarted={book.readingStarted}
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
                  {bookLocationLabel(book, meta.shelves) && (
                    <p title={bookLocationLabel(book, meta.shelves)} className='mt-1 flex min-w-0 items-center gap-1 text-xs text-dr-text-muted'>
                      <ion-icon name='location-outline' className='shrink-0' aria-hidden='true' />
                      <span className='truncate'>{bookLocationLabel(book, meta.shelves)}</span>
                    </p>
                  )}
                  {!book.reviewRequired && (
                    <div className='mt-2'>
                      <ContentRating contentType='book' contentId={book.id} label={`Your rating for ${book.title}`} initialRating={book.rating} />
                    </div>
                  )}
                  <div className='mt-auto flex items-center justify-start gap-1 pt-2'>
                    <ContentCardLinks kind='book' id={book.id} title={book.title} links={book.links} />
                    <button type='button' className='flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-dr-danger shadow-none focus-visible:outline-2 focus-visible:outline-dr-danger' onClick={() => askDelete("books", book)} aria-label={`Delete ${book.title}`} title={`Delete ${book.title}`}><ion-icon name='trash-outline' className='text-lg' aria-hidden='true' /></button>
                    <ContentDuration minutes={book.totalPages > 0 ? book.totalPages * 250 / 238 : null} estimated />
                  </div>
                </article>
              ))}
            </div>
            <div ref={sentinelRef} aria-hidden='true' className='h-px' />
            {loadingMore && (
              <p role='status' className='py-6 text-center text-sm text-dr-text-muted'>
                Loading more books…
              </p>
            )}
            {!books.length && (
              <div className='rounded-2xl border border-dashed border-dr-border px-6 py-16 text-center'>
                <ion-icon
                  name='book-outline'
                  className='text-4xl text-dr-accent'
                  aria-hidden='true'
                />
                <h2 className='mt-4 text-lg font-semibold'>
                  {libraryTotal
                    ? "No matching books"
                    : "Your shelves start here"}
                </h2>
                <p className='mx-auto mt-2 max-w-md text-sm text-dr-text-muted'>
                  {libraryTotal
                    ? "Try another search or clear your filters."
                    : "Add a book manually, from a reference, or by photographing its cover. Organize your physical library with locations, nested subjects, and personal lists."}
                </p>
              </div>
            )}
              </>
            )}
          </section>
        </div>
      ) : tab === "shelves" ? (
        <section className='space-y-4'>
          <div className='grid gap-4 md:grid-cols-2'>
            {[...meta.shelves]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((item) => (
                <article
                  key={item.id}
                  className='rounded-2xl border border-dr-border bg-dr-surface p-5'
                >
                  <div className='flex items-start gap-3'>
                    <ion-icon
                      name={filledIcon(item.icon)}
                      style={{ color: item.color || "#2f6bff" }}
                      className='mt-0.5 shrink-0 text-[25px]'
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
                    <PopupMenu
                      trigger={
                        <button
                          type='button'
                          aria-label={`Actions for ${item.name}`}
                          title='Actions'
                          className='-mr-2 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-dr-text-muted hover:bg-dr-surface-light hover:text-dr-text'
                        >
                          <ion-icon name='ellipsis-vertical' className='text-lg' aria-hidden='true' />
                        </button>
                      }
                    >
                      <PopupMenuItem icon={<ion-icon name='copy-outline' className='text-lg' aria-hidden='true' />} onClick={() => copyShelf(item)} disabled={!!copying}>{copying === item.id ? "Copying…" : "Copy shelf"}</PopupMenuItem>
                      <PopupMenuItem icon={<ion-icon name='eye-outline' className='text-lg' aria-hidden='true' />} onClick={() => navigate(`${ROUTE_LIBRARY_BOOKS}?shelf=${encodeURIComponent(item.id)}`)}>View books</PopupMenuItem>
                      <PopupMenuItem icon={<ion-icon name='create-outline' className='text-lg' aria-hidden='true' />} onClick={() => setEditor({ kind: "shelves", item })}>Edit shelf</PopupMenuItem>
                      <PopupMenuDivider />
                      <PopupMenuItem danger icon={<ion-icon name='trash-outline' className='text-lg' aria-hidden='true' />} onClick={() => askDelete("shelves", item)}>Delete shelf</PopupMenuItem>
                    </PopupMenu>
                  </div>
                </article>
              ))}
          </div>
          {!meta.shelves.length && (
            <p className='rounded-2xl border border-dashed border-dr-border py-16 text-center text-dr-text-muted'>
              No shelves yet. Use the + button to create your first shelf.
            </p>
          )}
        </section>
      ) : (
        <section className='space-y-4'>
          <div className='grid gap-4 md:grid-cols-2'>
            {[...meta.lists]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((item) => (
                <article
                  key={item.id}
                  className='rounded-2xl border border-dr-border bg-dr-surface p-5'
                >
                  <div className='flex items-start gap-3'>
                    <ion-icon
                      name={filledIcon(item.icon)}
                      style={{ color: item.color || "#2f6bff" }}
                      className='mt-0.5 shrink-0 text-[25px]'
                      aria-hidden='true'
                    />
                    <div className='min-w-0 flex-1'>
                      <h2 className='break-words font-semibold'>{item.name}</h2>
                      <p className='mt-2 whitespace-pre-wrap break-words text-sm text-dr-text-muted'>
                        {item.description || "No description yet."}
                      </p>
                    </div>
                    <PopupMenu
                      trigger={
                        <button
                          type='button'
                          aria-label={`Actions for ${item.name}`}
                          title='Actions'
                          className='-mr-2 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-dr-text-muted hover:bg-dr-surface-light hover:text-dr-text'
                        >
                          <ion-icon name='ellipsis-vertical' className='text-lg' aria-hidden='true' />
                        </button>
                      }
                    >
                      <PopupMenuItem icon={<ion-icon name='eye-outline' className='text-lg' aria-hidden='true' />} onClick={() => navigate(`${ROUTE_LIBRARY_BOOKS}?list=${encodeURIComponent(item.id)}`)}>View books</PopupMenuItem>
                      <PopupMenuItem icon={<ion-icon name='create-outline' className='text-lg' aria-hidden='true' />} onClick={() => setEditor({ kind: "lists", item })}>Edit list</PopupMenuItem>
                      <PopupMenuDivider />
                      <PopupMenuItem danger icon={<ion-icon name='trash-outline' className='text-lg' aria-hidden='true' />} onClick={() => askDelete("lists", item)}>Delete list</PopupMenuItem>
                    </PopupMenu>
                  </div>
                </article>
              ))}
          </div>
          {!meta.lists.length && (
            <p className='rounded-2xl border border-dashed border-dr-border py-16 text-center text-dr-text-muted'>
              No lists yet. Use the + button to create your first list.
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
          book={books.find((item) => item.id === editor.item.id) || editor.item}
          categories={meta.categories}
          lists={meta.lists}
          shelves={meta.shelves}
          onClose={() => setEditor(null)}
          onSaved={(updated) => {
            setBooks((current) => current.map((item) => item.id === updated.id ? { ...item, ...updated } : item));
            refreshQuietly();
          }}
          onDelete={() => { setEditor(null); askDelete("books", editor.item); }}
        />
      )}
      {editor?.kind === "shelves" && (
        <ShelfForm
          shelf={editor.item}
          icons={meta.icons}
          onClose={() => setEditor(null)}
          onSaved={() => saved("shelves")}
          onChanged={() => { refreshMetaPart("shelves"); refresh(); }}
        />
      )}
      {editor && editor.kind !== "books" && editor.kind !== "shelves" && (
        <GroupForm
          kind={editor.kind}
          group={editor.item}
          categories={meta.categories}
          icons={meta.icons}
          onClose={() => setEditor(null)}
          onSaved={() => saved("lists")}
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
