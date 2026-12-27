/* eslint-disable react/prop-types */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useOutletContext,
  useParams,
} from "react-router-dom";
import { ROUTE_LIBRARY_BOOKS, bookReadingPath } from "@constants";
import { Button, ConfirmationModal } from "@ds";
import { CompletionButton, ContentRating } from "@components/shared";
import { ChatWidget } from "../learn/ChatWidget";
import { BookCoverEditor } from "./BookCoverEditor";
import { BookProgressEditor } from "./BookProgressEditor";
import { BookListPicker, InlineBookField, iconButton, useBookPageEditor } from "./BookPageEditor";
import { BookExcerpts } from "./BookExcerpts";
import { BookEditModal } from "./BookEditModal";
import { LibraryDialog } from "./LibraryDialog";
import { libraryRequest } from "./libraryApi";
import { GardenBacklinks } from "../../components/GardenBacklinks";
import { SubjectFilter } from "../../components/shared/SubjectFilter";
import { useAppContext } from "@views/context/appContextProvider";

function ChapterAccordion({ chapter, index, canEdit, onEdit, onCommit, onRequestDelete }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const formRef = useRef(null);

  const finish = () => {
    setEditing(false);
    onCommit?.();
  };

  const handleBlur = (event) => {
    if (event.relatedTarget && formRef.current?.contains(event.relatedTarget)) return;
    finish();
  };

  if (editing) {
    return (
      <li className='border-b border-dr-border pb-4'>
        <div ref={formRef} onBlur={handleBlur}>
          <div className='flex items-center gap-2'>
            <div className='min-w-0 flex-1'>
              <span className='block text-xs font-semibold uppercase tracking-wide text-dr-text-muted'>
                Chapter {index + 1}
              </span>
              <input
                aria-label='Chapter title'
                autoFocus
                value={chapter.title}
                onChange={(event) => onEdit(index, { title: event.target.value })}
                maxLength={500}
                className='mt-1 w-full border-0 bg-transparent p-0 font-semibold text-dr-text outline-none focus:outline-none focus:ring-0'
              />
            </div>
          </div>
          <textarea
            aria-label='Summary'
            value={chapter.summary}
            onChange={(event) => onEdit(index, { summary: event.target.value })}
            rows={6}
            maxLength={8000}
            className='mt-3 w-full resize-none border-0 bg-transparent p-0 break-words text-sm leading-6 text-dr-text-muted outline-none focus:outline-none focus:ring-0'
          />
        </div>
      </li>
    );
  }

  return (
    <li className='border-b border-dr-border pb-4'>
      <div className='flex items-center gap-2'>
        <button
          type='button'
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={`chapter-summary-${index}`}
          className='flex min-w-0 flex-1 items-center justify-between gap-3 text-left'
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
            className='shrink-0 text-lg text-dr-text-muted'
            aria-hidden='true'
          />
        </button>
        {canEdit && (
          <div className='flex shrink-0 items-center gap-1'>
            <button
              type='button'
              onClick={() => setEditing(true)}
              aria-label={`Edit chapter ${index + 1}`}
              title='Edit chapter'
              className={iconButton}
            >
              <ion-icon name='pencil-outline' aria-hidden='true' />
            </button>
            <button
              type='button'
              onClick={() => onRequestDelete(index)}
              aria-label={`Delete chapter ${index + 1}`}
              title='Delete chapter'
              className='inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-dr-danger hover:bg-dr-danger/10'
            >
              <ion-icon name='trash-outline' className='text-lg' aria-hidden='true' />
            </button>
          </div>
        )}
      </div>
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
  const { showToast } = useAppContext();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("excerpts");
  const [excerptEntry, setExcerptEntry] = useState({ bookId: null, mode: "" });
  const [chapterStatus, setChapterStatus] = useState("");
  const [chapterSaving, setChapterSaving] = useState(false);
  const [unsavedChapters, setUnsavedChapters] = useState(null);
  const [deleteChapterIndex, setDeleteChapterIndex] = useState(null);
  const excerptsRef = useRef(null);
  const loadedMetaRef = useRef({});
  const loadingMetaRef = useRef(new Set());
  const [metaLoading, setMetaLoading] = useState({});
  const [metaError, setMetaError] = useState("");
  const [isSmall, setIsSmall] = useState(() => window.matchMedia("(max-width: 799px)").matches);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 799px)");
    const change = (event) => setIsSmall(event.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);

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
  useEffect(() => {
    if (book?.id) loadMetaPart("categories");
  }, [book?.id, loadMetaPart]);
  useEffect(() => {
    if (editOpen && isSmall) loadMetaPart("lists");
  }, [editOpen, isSmall, loadMetaPart]);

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
  const generateChapters = async () => {
    if (busy || chapterSaving) return;
    const chapters = editor.draft?.chapters || book.chapters;
    if (chapters.length && !window.confirm("Replace the current chapter summaries with AI suggestions?")) return;
    setBusy(true);
    setChapterStatus("Researching chapter summaries…");
    try {
      const result = await libraryRequest("/ai/chapters", {
        method: "POST",
        body: JSON.stringify({
          title: editor.draft?.title ?? book.title,
          author: editor.draft?.author ?? book.author,
          isbn: editor.draft?.isbn ?? book.isbn ?? "",
          publicationDate: editor.draft?.publicationDate ?? book.publicationDate ?? "",
        }),
      });
      if (result.chapters.length) await showGeneratedChapters(result.chapters, result.warning);
      else setChapterStatus(result.warning || "AI could not reliably identify chapters for this edition.");
    } catch (err) {
      setChapterStatus(`Chapter generation failed: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };
  const editChapter = (index, partial) => {
    const chapters = (editor.draft?.chapters || book.chapters).map((chapter, i) =>
      i === index ? { ...chapter, ...partial } : chapter,
    );
    editor.change({ chapters });
  };
  const deleteChapter = () => {
    if (deleteChapterIndex === null) return;
    const chapters = (editor.draft?.chapters || book.chapters).filter(
      (_, i) => i !== deleteChapterIndex,
    );
    setDeleteChapterIndex(null);
    editor.change({ chapters }, true);
  };
  const remove = async () => {
    setBusy(true);
    try {
      await libraryRequest(`/books/${book.id}`, { method: "DELETE" });
      navigate(ROUTE_LIBRARY_BOOKS);
    } catch (err) {
      showToast({ type: "danger", message: err.message || "Could not delete book" });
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
          <header className='flex flex-col gap-4 nav:flex-row nav:items-start nav:justify-between'>
            <BookCoverEditor
              draft={editor.draft ?? book}
              disabled={book.reviewRequired}
              onSave={editor.change}
              className='order-1 flex shrink-0 justify-center nav:block nav:w-32'
              coverClassName='h-[200px] w-[133.333px] rounded-lg aspect-[2/3] nav:h-auto nav:w-32'
            />
            <div className='order-3 nav:order-2 min-w-0 flex-1'>
              <div className='flex flex-col items-center text-center nav:block nav:text-left'>
                <InlineBookField label='title' value={editor.draft?.title ?? book.title} onSave={(title) => editor.change({ title }, true)} disabled={book.reviewRequired} className='text-3xl font-bold text-dr-text' />
                <InlineBookField label='author' value={editor.draft?.author ?? book.author} onSave={(author) => editor.change({ author }, true)} disabled={book.reviewRequired} className='mt-2 text-dr-text-muted' />
                {!isSmall && <div className='mt-2 flex flex-wrap items-center justify-center gap-2 nav:justify-start'>
                  <BookListPicker lists={data.lists} selectedIds={editor.draft?.listIds || book.listIds} disabled={book.reviewRequired} onChange={(listIds) => editor.change({ listIds }, true)} onOpen={() => loadMetaPart("lists")} loading={metaLoading.lists} modalOnMobile />
                  <SubjectFilter
                    icon
                    modalOnMobile
                    subjects={data.categories}
                    selectedIds={editor.draft?.categoryIds || book.categoryIds}
                    onChange={(ids) => editor.change({ categoryIds: [...ids] }, true)}
                  />
                </div>}
                {!book.reviewRequired && <BookProgressEditor key={book.id} currentPage={editor.draft?.currentPage ?? book.currentPage} totalPages={editor.draft ? editor.draft.totalPages : book.totalPages} onChange={(progress) => editor.change(progress, false, 2000)} />}
                {!book.reviewRequired && <div className='mt-2'><ContentRating contentType='book' contentId={book.id} label={`Your rating for ${book.title}`} initialRating={book.rating} /></div>}
                {!book.reviewRequired && <GardenBacklinks type='book' nativeId={book.id} onlyWhenReferenced />}
                {editor.error && <p role='alert' className='mt-2 text-sm text-dr-danger'>{editor.error} <button type='button' onClick={editor.save} className='underline'>Retry</button></p>}
              </div>
            </div>
            {book.reviewRequired ? (
              <Button primary type='button' onClick={() => setReviewOpen(true)} className='order-2 nav:order-3'>
                Review
              </Button>
            ) : (
              <div className='order-2 nav:order-3 grid w-full grid-cols-3 items-start gap-2 nav:flex nav:w-auto nav:shrink-0 nav:items-center nav:justify-center'>
                {isSmall ? (
                  <>
                    <button
                      type='button'
                      onClick={() => navigate(bookReadingPath(book))}
                      aria-label='Reading mode'
                      className='flex h-10 min-w-0 w-full items-center justify-center gap-1 rounded-full bg-dr-accent px-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-dr-accent/90'
                    >
                      <ion-icon name='book-outline' className='shrink-0 text-sm' aria-hidden='true' />
                      <span className='min-w-0 truncate'>Reading</span>
                    </button>
                    <CompletionButton kind='book' id={book.id} action showLabel label='In progress' className='min-w-0' initialCompleted={book.isRead} initialStarted={book.readingStarted} />
                    <button
                      type='button'
                      onClick={() => { loadMetaPart("shelves"); loadMetaPart("lists"); loadMetaPart("categories"); setEditOpen(true); }}
                      aria-label='Edit book'
                      className='flex h-10 min-w-0 w-full items-center justify-center gap-1 rounded-full border border-dr-border bg-dr-surface px-1.5 text-xs font-semibold text-dr-text-muted shadow-sm transition-colors hover:text-dr-accent'
                    >
                      <ion-icon name='create-outline' className='shrink-0 text-sm' aria-hidden='true' />
                      <span className='min-w-0 truncate'>Edit</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type='button'
                      onClick={() => navigate(bookReadingPath(book))}
                      aria-label='Reading mode'
                      title='Reading mode'
                      className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-dr-accent text-white shadow-sm transition-colors hover:bg-dr-accent/90'
                    >
                      <ion-icon name='book-outline' className='text-xl' aria-hidden='true' />
                    </button>
                    <CompletionButton kind='book' id={book.id} initialCompleted={book.isRead} initialStarted={book.readingStarted} />
                    <button
                      type='button'
                      onClick={() => { loadMetaPart("shelves"); setEditOpen(true); }}
                      aria-label='Edit book'
                      title='Edit book'
                      className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-dr-border bg-dr-surface text-dr-text-muted shadow-sm transition-colors hover:text-dr-accent'
                    >
                      <ion-icon name='create-outline' className='text-xl' aria-hidden='true' />
                    </button>
                  </>
                )}
              </div>
            )}
          </header>
          {metaError && (
            <p role='alert' className='flex items-center justify-between gap-3 rounded-xl bg-dr-danger/10 p-3 text-sm text-dr-danger'>
              {metaError}
              <button type='button' aria-label='Dismiss' onClick={() => setMetaError("")} className={iconButton}><ion-icon name='close-outline' aria-hidden='true' /></button>
            </p>
          )}
          <div className='min-w-0 space-y-4'>
            <div>
              <div
                role='tablist'
                aria-label='Book content'
                aria-orientation='horizontal'
                className='flex items-center gap-1 border-b border-dr-border'
              >
                {[
                  ...(!book.reviewRequired
                    ? [{ id: "excerpts", label: "Excerpts", icon: "chatbox-ellipses-outline" }]
                    : []),
                  { id: "summary", label: "Summary", icon: "document-text-outline" },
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
                        !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                          event.key,
                        )
                      )
                        return;
                      event.preventDefault();
                      const next =
                        event.key === "Home"
                          ? "excerpts"
                          : event.key === "End"
                            ? "summary"
                            : event.key === "ArrowLeft"
                              ? "excerpts"
                              : "summary";
                      setTab(next);
                      document
                        .getElementById(`book-content-tab-${next}`)
                        ?.focus();
                    }}
                    className={`flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-dr-accent ${activeTab === item.id ? "border-dr-accent text-dr-accent" : "border-transparent text-dr-text-muted hover:text-dr-text"}`}
                  >
                    <ion-icon name={item.icon} className='shrink-0' aria-hidden='true' />
                    {item.label}
                  </button>
                ))}
              </div>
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
                  <ol className='space-y-4 pb-[50vh]'>
                    {(editor.draft?.chapters || book.chapters).map((chapter, index) => (
                      <ChapterAccordion
                        key={index}
                        chapter={chapter}
                        index={index}
                        canEdit={!book.reviewRequired}
                        onEdit={editChapter}
                        onCommit={editor.save}
                        onRequestDelete={setDeleteChapterIndex}
                      />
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
                        onClick={generateChapters}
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
      {book.reviewRequired && reviewOpen && (
        <LibraryDialog title={`Review ${book.title}`} busy={busy} onClose={() => setReviewOpen(false)}>
          <div className='space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900'>
            <p>Review the book information before continuing. Other actions are unavailable until you review this book.</p>
            {book.reviewWarning && <p className='whitespace-pre-wrap break-words'>{book.reviewWarning}</p>}
            <Button primary type='button' disabled={busy} onClick={review}>{busy ? "Saving…" : "Mark as reviewed"}</Button>
          </div>
        </LibraryDialog>
      )}
      <BookEditModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        book={book}
        editor={editor}
        shelves={data.shelves || []}
        shelvesLoading={!!metaLoading.shelves}
        isSmall={isSmall}
        lists={data.lists || []}
        categories={data.categories || []}
        listsLoading={!!metaLoading.lists}
        categoriesLoading={!!metaLoading.categories}
        onLoadLists={() => loadMetaPart("lists")}
        onDelete={() => {
          setEditOpen(false);
          setDeleting(true);
        }}
      />
      <ConfirmationModal
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={remove}
        title={book.reviewRequired ? "Discard book?" : "Delete book?"}
        message={
          book.reviewRequired
            ? `Discard “${book.title}”? This permanently removes its catalog record and stored images.`
            : `Delete “${book.title}”? This removes the catalog record, not your physical book.`
        }
        confirmText='Delete'
        confirmVariant='danger'
        isLoading={busy}
      />
      <ConfirmationModal
        open={deleteChapterIndex !== null}
        onClose={() => setDeleteChapterIndex(null)}
        onConfirm={deleteChapter}
        title='Delete chapter?'
        message='Are you sure you want to delete this chapter summary? This cannot be undone.'
        confirmText='Delete'
        confirmVariant='danger'
      />
    </div>
  );
}
