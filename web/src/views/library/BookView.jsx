/* eslint-disable react/prop-types */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useOutletContext,
  useParams,
} from "react-router-dom";
import { ROUTE_LIBRARY_BOOKS } from "@constants";
import { Button } from "@ds";
import { CompletionButton, ContentRating } from "@components/shared";
import { ChatWidget } from "../learn/ChatWidget";
import { BookPageDetails } from "./BookPageDetails";
import { BookProgressEditor } from "./BookProgressEditor";
import { BookListPicker, InlineBookField, iconButton, useBookPageEditor } from "./BookPageEditor";
import { BookExcerpts } from "./BookExcerpts";
import { ReadingMode } from "./ReadingMode";
import { LibraryDialog } from "./LibraryDialog";
import { categoryPath, libraryRequest } from "./libraryApi";
import { GardenBacklinks } from "../../components/GardenBacklinks";

function ChapterAccordion({ chapter, index }) {
  const [open, setOpen] = useState(false);
  return (
    <li className='border-b border-dr-border pb-4'>
      <button
        type='button'
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={`chapter-summary-${index}`}
        className='flex w-full items-start justify-between gap-3 text-left'
      >
        <span className='min-w-0'>
          <span className='block text-xs font-semibold uppercase tracking-wide text-dr-text-muted'>
            Chapter {index + 1}
          </span>
          <span className='mt-1 block break-words font-semibold text-dr-text'>
            {chapter.title}
          </span>
        </span>
        <ion-icon
          name={open ? "chevron-up-outline" : "chevron-down-outline"}
          className='mt-1 shrink-0 text-lg text-dr-text-muted'
          aria-hidden='true'
        />
      </button>
      {open && (
        <p
          id={`chapter-summary-${index}`}
          className='mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-dr-text-muted'
        >
          {chapter.summary}
        </p>
      )}
    </li>
  );
}

export function LibraryBookView() {
  const { bookName = "" } = useParams();
  const id = /^([1-9]\d*)-/.exec(bookName)?.[1];
  const navigate = useNavigate();
  const location = useLocation();
  const outletContext = useOutletContext();
  const setReadingProgress = outletContext?.setReadingProgress;
  const setContentHeader = outletContext?.setContentHeader;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [readingModeOpen, setReadingModeOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [tab, setTab] = useState("summary");
  const [excerptEntry, setExcerptEntry] = useState({ bookId: null, mode: "" });
  const [chapterStatus, setChapterStatus] = useState("");
  const [chapterSaving, setChapterSaving] = useState(false);
  const [unsavedChapters, setUnsavedChapters] = useState(null);
  const excerptsRef = useRef(null);
  const detailsRef = useRef(null);
  const loadedMetaRef = useRef({});
  const loadingMetaRef = useRef(new Set());
  const [metaLoading, setMetaLoading] = useState({});
  const [metaError, setMetaError] = useState("");

  const load = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    try {
      const book = await libraryRequest(`/books/${id}`, { signal });
      setData((current) => ({
        categories: current?.categories || [],
        lists: current?.lists || [],
        shelves: current?.shelves || [],
        books: book?.book ? [book.book] : [],
      }));
    } catch (err) {
      if (err.name !== "AbortError") setError(err.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [id]);

  // Lazily load a single library meta part (categories, lists, or shelves) the
  // first time the matching edit UI needs it, and cache it for the rest of the
  // session. The book page never needs the icons catalog.
  const loadMetaPart = useCallback(async (part) => {
    if (loadedMetaRef.current[part] || loadingMetaRef.current.has(part)) return;
    loadingMetaRef.current.add(part);
    setMetaLoading((current) => ({ ...current, [part]: true }));
    try {
      const result = await libraryRequest(`?parts=${part}`);
      setData((current) => (current ? { ...current, [part]: result[part] || [] } : current));
      loadedMetaRef.current[part] = true;
    } catch (err) {
      if (err.name !== "AbortError") setMetaError(err.message);
    } finally {
      loadingMetaRef.current.delete(part);
      setMetaLoading((current) => ({ ...current, [part]: false }));
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);
  useEffect(() => {
    if (location.state?.searchExcerptId) setTab("excerpts");
  }, [location.key, location.state]);
  useEffect(() => {
    const sync = (event) => {
      if (event.detail.kind !== "book" || String(event.detail.id) !== id)
        return;
      const { completed, started, currentPage, totalPages } = event.detail;
      setData(
        (current) =>
          current && {
            ...current,
            books: current.books.map((item) =>
              String(item.id) === id
                ? {
                    ...item,
                    isRead: completed,
                    readingStarted: started ?? item.readingStarted,
                    currentPage: currentPage ?? item.currentPage,
                    totalPages:
                      totalPages === undefined ? item.totalPages : totalPages,
                  }
                : item,
            ),
          },
      );
    };
    window.addEventListener("asset-completion-saved", sync);
    return () => window.removeEventListener("asset-completion-saved", sync);
  }, [id]);

  const book = data?.books.find((item) => String(item.id) === id);
  const editor = useBookPageEditor(book, (updated) => {
    setData((current) => ({ ...current, books: current.books.map((item) => item.id === updated.id ? updated : item) }));
  });
  useEffect(() => {
    if (book?.reviewRequired) setReviewOpen(true);
  }, [book?.id, book?.reviewRequired]);

  const handleReadingPage = (page) => {
    if (!Number.isInteger(page) || page < 0) return;
    const total = book.totalPages > 0 ? book.totalPages : 800;
    const next = Math.max(0, Math.min(total, page));
    editor.change(
      { currentPage: next, ...(book.totalPages > 0 ? {} : { totalPages: total }) },
      false,
      2000,
    );
  };

  // Report the book title/author to the header so it can render them with an
  // inline edit affordance next to the search bar.
  useEffect(() => {
    if (!book) { setContentHeader?.(null); return; }
    setContentHeader?.({
      kind: "book",
      title: editor.draft?.title ?? book.title,
      author: editor.draft?.author ?? book.author,
      editable: !book.reviewRequired,
      onSaveTitle: (title) => editor.change({ title }, true),
      onSaveAuthor: (author) => editor.change({ author }, true),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, editor.draft?.title, editor.draft?.author, setContentHeader]);
  const hasBook = !!book;
  const currentPage = book?.currentPage ?? 0;
  const totalPages = book?.totalPages;
  const isRead = book?.isRead;
  useEffect(() => {
    if (!setReadingProgress || loading || error || !hasBook) return;
    const percent = isRead
      ? 100
      : totalPages
        ? Math.round((100 * currentPage) / totalPages)
        : 0;
    const description = isRead
      ? "Marked as read (100%)"
      : totalPages
        ? `${currentPage} of ${totalPages} pages read (${percent}%)`
        : "No reading progress";
    setReadingProgress({
      pathname: location.pathname,
      value: percent,
      label: "Book reading progress",
      description,
    });
    return () => setReadingProgress(null);
  }, [
    setReadingProgress,
    loading,
    error,
    hasBook,
    currentPage,
    totalPages,
    isRead,
    location.pathname,
  ]);
  const activeTab = book?.reviewRequired ? "summary" : tab;
  const excerptEntryMode =
    excerptEntry.bookId === book?.id ? excerptEntry.mode : "";
  const saveChapters = async (chapters, warning = "") => {
    setChapterSaving(true);
    setChapterStatus("Saving chapter summaries…");
    try {
      await libraryRequest(`/books/${book.id}/chapters`, {
        method: "PUT",
        body: JSON.stringify({ chapters }),
      });
      setUnsavedChapters(null);
      setChapterStatus(
        `Chapter summaries saved.${warning ? ` ${warning}` : ""}`,
      );
    } catch (err) {
      setUnsavedChapters({ chapters, warning });
      setChapterStatus(
        `Chapter summaries could not be saved: ${err.message} They are displayed but will be lost if you leave this page.`,
      );
    } finally {
      setChapterSaving(false);
    }
  };
  const showGeneratedChapters = async (chapters, warning) => {
    editor.change({ chapters });
    setUnsavedChapters(null);
    setChapterStatus(`Chapter summaries generated; saving automatically.${warning ? ` ${warning}` : ""}`);
    setTab("summary");
  };
  const remove = async () => {
    setBusy(true);
    setDeleteError("");
    try {
      await libraryRequest(`/books/${book.id}`, { method: "DELETE" });
      navigate(ROUTE_LIBRARY_BOOKS);
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const review = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await libraryRequest(`/books/${book.id}/review`, { method: "POST" });
      setData((current) => ({
        ...current,
        books: current.books.map((item) =>
          item.id === book.id ? { ...item, reviewRequired: false, reviewWarning: "" } : item,
        ),
      }));
      setReviewOpen(false);
    } catch (err) {
      window.alert(`Could not mark book reviewed: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  if (loading)
    return (
      <p role='status' className='py-12 text-center text-dr-text-muted'>
        Loading book…
      </p>
    );
  if (error)
    return (
      <div role='alert' className='space-y-3 text-dr-danger'>
        <p>{error}</p>
        <button type='button' onClick={() => load()} className='underline'>
          Retry
        </button>
      </div>
    );
  if (!book)
    return (
      <div className='space-y-4'>
        <p>Book not found in your library.</p>
        <Link to={ROUTE_LIBRARY_BOOKS} className='text-dr-accent'>
          Back to My Library
        </Link>
      </div>
    );

  return (
    <div className='flex h-full min-w-0 overflow-x-hidden'>
      <main className='h-[calc(100vh-72px)] min-w-0 flex-1 overflow-auto px-4 py-6 lg:px-8 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden'>
        <div className='mx-auto w-full max-w-[800px] space-y-6'>
          <header className='flex items-start justify-between gap-4'>
            <div className='min-w-0 flex-1'>
              <InlineBookField label='title' value={editor.draft?.title ?? book.title} onSave={(title) => editor.change({ title }, true)} disabled={book.reviewRequired} className='mt-2 text-3xl font-bold text-dr-text' />
              <InlineBookField label='author' value={editor.draft?.author ?? book.author} onSave={(author) => editor.change({ author }, true)} disabled={book.reviewRequired} className='mt-2 text-dr-text-muted' />
              <div className='mt-2 flex flex-wrap items-center gap-2'>
                <BookListPicker lists={data.lists} selectedIds={editor.draft?.listIds || book.listIds} disabled={book.reviewRequired} onChange={(listIds) => editor.change({ listIds }, true)} onOpen={() => loadMetaPart("lists")} loading={metaLoading.lists} />
                {(editor.draft?.categoryIds || book.categoryIds).map((id) => data.categories.find((category) => category.id === id)).filter(Boolean).map((category) => <span key={category.id} title={categoryPath(category, data.categories)} className='inline-flex items-center gap-1.5 text-xs'><span aria-hidden='true' className='h-2.5 w-2.5 shrink-0 rounded-full' style={{ backgroundColor: category.color }} /><span>{category.name}</span></span>)}
                {!book.reviewRequired && <button type='button' onClick={() => { loadMetaPart("categories"); detailsRef.current?.openSubjects(); }} aria-label='Edit subjects' title='Edit subjects' className={iconButton}><ion-icon name='pencil-outline' aria-hidden='true' /></button>}
              </div>
              {!book.reviewRequired && <BookProgressEditor key={book.id} currentPage={editor.draft?.currentPage ?? book.currentPage} totalPages={editor.draft ? editor.draft.totalPages : book.totalPages} onChange={(progress) => editor.change(progress, false, 2000)} />}
              {!book.reviewRequired && <div className='mt-2'><ContentRating contentType='book' contentId={book.id} label={`Your rating for ${book.title}`} initialRating={book.rating} /></div>}
              {!book.reviewRequired && <GardenBacklinks type='book' nativeId={book.id} />}
              {editor.error && <p role='alert' className='mt-2 text-sm text-dr-danger'>{editor.error} <button type='button' onClick={editor.save} className='underline'>Retry</button></p>}
            </div>
            {book.reviewRequired ? (
              <Button primary type='button' onClick={() => setReviewOpen(true)}>
                Review
              </Button>
            ) : (
              <div className='flex shrink-0 items-center gap-2'>
                <Button secondary type='button' onClick={() => setReadingModeOpen(true)}>
                  Reading mode
                </Button>
                <CompletionButton kind='book' id={book.id} initialCompleted={book.isRead} initialStarted={book.readingStarted} />
              </div>
            )}
          </header>
          {metaError && (
            <p role='alert' className='flex items-center justify-between gap-3 rounded-xl bg-dr-danger/10 p-3 text-sm text-dr-danger'>
              {metaError}
              <button type='button' aria-label='Dismiss' onClick={() => setMetaError("")} className={iconButton}><ion-icon name='close-outline' aria-hidden='true' /></button>
            </p>
          )}
          <div className='grid min-w-0 gap-5 sm:grid-cols-[8rem_minmax(0,1fr)]'>
            <div className='border-l border-dr-border'>
              <div
                role='tablist'
                aria-label='Book content'
                aria-orientation='vertical'
                className='flex flex-col gap-1'
              >
                {[
                  { id: "summary", label: "Summary" },
                  ...(!book.reviewRequired
                    ? [{ id: "excerpts", label: "Excerpts" }]
                    : []),
                ].map((item) => (
                  <button
                    key={item.id}
                    id={`book-content-tab-${item.id}`}
                    type='button'
                    role='tab'
                    aria-selected={activeTab === item.id}
                    aria-controls={`book-content-panel-${item.id}`}
                    tabIndex={activeTab === item.id ? 0 : -1}
                    onClick={() => setTab(item.id)}
                    onKeyDown={(event) => {
                      if (
                        book.reviewRequired ||
                        !["ArrowUp", "ArrowDown", "Home", "End"].includes(
                          event.key,
                        )
                      )
                        return;
                      event.preventDefault();
                      const next =
                        event.key === "Home"
                          ? "summary"
                          : event.key === "End"
                            ? "excerpts"
                            : tab === "summary"
                              ? "excerpts"
                              : "summary";
                      setTab(next);
                      document
                        .getElementById(`book-content-tab-${next}`)
                        ?.focus();
                    }}
                    className={`border-l-2 px-3 py-2 text-left text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-dr-accent ${tab === item.id ? "border-dr-accent text-dr-accent" : "border-transparent text-dr-text-muted hover:text-dr-text"}`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {activeTab === "excerpts" && (
                <div
                  aria-label='New excerpt'
                  className='flex flex-col gap-1 pb-1 pl-3'
                >
                  {[
                    { mode: "manual", label: "Manual" },
                    { mode: "automatic", label: "Automatic" },
                  ].map((item) => (
                    <button
                      key={item.mode}
                      type='button'
                      aria-controls='book-content-panel-excerpts'
                      aria-pressed={excerptEntryMode === item.mode}
                      onClick={() => excerptsRef.current?.startEntry(item.mode)}
                      className={`border-l-2 px-3 py-2 text-left text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-dr-accent ${excerptEntryMode === item.mode ? "border-dr-accent text-dr-accent" : "border-transparent text-dr-text-muted hover:text-dr-text"}`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className='min-w-0'>
              <section
                id='book-content-panel-summary'
                role='tabpanel'
                aria-labelledby='book-content-tab-summary'
                hidden={activeTab !== "summary"}
                className='space-y-4'
              >
                <div>
                  <h2
                    id='chapter-summaries-title'
                    className='text-xl font-bold'
                  >
                    Chapter summaries
                  </h2>
                  <p className='mt-1 text-sm text-dr-text-muted'>
                    AI-generated suggestions may be incomplete or inaccurate.
                    Verify them against your edition.
                  </p>
                </div>
                {chapterStatus && (
                  <div
                    role='status'
                    className='rounded-xl border border-dr-border p-3 text-sm text-dr-text-muted'
                  >
                    <p>{chapterStatus}</p>
                    {unsavedChapters && (
                      <button
                        type='button'
                        disabled={
                          chapterSaving ||
                          chapterStatus === "Researching chapter summaries…"
                        }
                        onClick={() =>
                          saveChapters(
                            unsavedChapters.chapters,
                            unsavedChapters.warning,
                          )
                        }
                        className='mt-2 font-semibold text-dr-accent disabled:opacity-40'
                      >
                        Retry saving
                      </button>
                    )}
                  </div>
                )}
                {(editor.draft?.chapters || book.chapters)?.length ? (
                  <ol className='space-y-4'>
                    {(editor.draft?.chapters || book.chapters).map((chapter, index) => (
                      <ChapterAccordion key={index} chapter={chapter} index={index} />
                    ))}
                  </ol>
                ) : (
                  <div className='rounded-xl border border-dashed border-dr-border p-5 text-sm text-dr-text-muted'>
                    <p>No chapter summaries yet.</p>
                    {!book.reviewRequired && (
                      <Button
                        primary
                        type='button'
                        disabled={
                          chapterSaving ||
                          chapterStatus === "Researching chapter summaries…"
                        }
                        onClick={() => detailsRef.current?.createSummary()}
                        className='mt-4'
                      >
                        Create summary
                      </Button>
                    )}
                  </div>
                )}
              </section>
              {activeTab === "excerpts" && !book.reviewRequired && (
                <div
                  id='book-content-panel-excerpts'
                  role='tabpanel'
                  aria-labelledby='book-content-tab-excerpts'
                >
                  <BookExcerpts
                    key={book.id}
                    ref={excerptsRef}
                    bookId={book.id}
                    entryMode={excerptEntryMode}
                    setEntryMode={(mode) =>
                      setExcerptEntry({ bookId: book.id, mode })
                    }
                    searchExcerptId={location.state?.searchExcerptId}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
      <ChatWidget key={book.id} bookId={book.id} />
      {readingModeOpen && !book.reviewRequired && (
        <ReadingMode
          book={book}
          onPageChange={handleReadingPage}
          onClose={() => setReadingModeOpen(false)}
        />
      )}
      {book.reviewRequired && reviewOpen && (
        <LibraryDialog title={`Review ${book.title}`} busy={busy} onClose={() => setReviewOpen(false)}>
          <div className='space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900'>
            <p>Review the book information before continuing. Other actions are unavailable until you review this book.</p>
            {book.reviewWarning && <p className='whitespace-pre-wrap break-words'>{book.reviewWarning}</p>}
            <Button primary type='button' disabled={busy} onClick={review}>{busy ? "Saving…" : "Mark as reviewed"}</Button>
          </div>
        </LibraryDialog>
      )}
      {editor.draft && <BookPageDetails
        key={book.id}
        ref={detailsRef}
        book={book}
        editor={editor}
        categories={data.categories}
        lists={data.lists}
        shelves={data.shelves || []}
        onNeedMeta={loadMetaPart}
        categoriesLoading={!!metaLoading.categories}
        listsLoading={!!metaLoading.lists}
        shelvesLoading={!!metaLoading.shelves}
        onChaptersGenerated={showGeneratedChapters}
        onChapterStatus={setChapterStatus}
        chapterSaving={chapterSaving}
        onDelete={() => {
          setDeleteError("");
          setDeleting(true);
        }}
        onReview={review}
      />}
      {deleting && (
        <LibraryDialog
          title={book.reviewRequired ? "Discard book?" : "Delete book?"}
          busy={busy}
          onClose={() => setDeleting(false)}
          layer='confirmation'
        >
          <p className='text-sm'>
            {book.reviewRequired
              ? `Discard “${book.title}”? This permanently removes its catalog record and stored images.`
              : `Delete “${book.title}”? This removes the catalog record, not your physical book.`}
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
              onClick={() => setDeleting(false)}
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
