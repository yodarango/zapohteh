/* eslint-disable react/prop-types */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ROUTE_LIBRARY_BOOKS } from "@constants";
import { Button } from "@ds";
import { CompletionButton } from "@components/shared";
import { BookDetailsPanel } from "./BookDetailsPanel";
import { BookExcerpts } from "./BookExcerpts";
import { LibraryDialog, LibraryField, libraryControl } from "./LibraryDialog";
import { libraryRequest } from "./libraryApi";

export function LibraryBookView() {
  const { bookName = "" } = useParams();
  const id = /^([1-9]\d*)-/.exec(bookName)?.[1];
  const navigate = useNavigate();
  const location = useLocation();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [tab, setTab] = useState("summary");
  const [excerptEntry, setExcerptEntry] = useState({ bookId: null, mode: "" });
  const [chapterStatus, setChapterStatus] = useState("");
  const [chapterSaving, setChapterSaving] = useState(false);
  const [unsavedChapters, setUnsavedChapters] = useState(null);
  const excerptsRef = useRef(null);
  const detailsRef = useRef(null);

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
    if (location.state?.searchExcerptId) setTab("excerpts");
  }, [location.key, location.state]);
  useEffect(() => {
    const sync = (event) => {
      if (event.detail.kind !== "book" || String(event.detail.id) !== id) return;
      const { completed, started, currentPage, totalPages } = event.detail;
      setData((current) => current && ({ ...current, books: current.books.map((item) => String(item.id) === id ? { ...item, isRead: completed, readingStarted: started ?? item.readingStarted, currentPage: currentPage ?? item.currentPage, totalPages: totalPages ?? item.totalPages } : item) }));
    };
    window.addEventListener("asset-completion-saved", sync);
    return () => window.removeEventListener("asset-completion-saved", sync);
  }, [id]);

  const book = data?.books.find((item) => String(item.id) === id);
  const activeTab = book?.reviewRequired ? "summary" : tab;
  const excerptEntryMode = excerptEntry.bookId === book?.id ? excerptEntry.mode : "";
  const saveChapters = async (chapters, warning = "") => {
    setChapterSaving(true);
    setChapterStatus("Saving chapter summaries…");
    try {
      await libraryRequest(`/books/${book.id}/chapters`, { method: "PUT", body: JSON.stringify({ chapters }) });
      setUnsavedChapters(null);
      setChapterStatus(`Chapter summaries saved.${warning ? ` ${warning}` : ""}`);
    } catch (err) {
      setUnsavedChapters({ chapters, warning });
      setChapterStatus(`Chapter summaries could not be saved: ${err.message} They are displayed but will be lost if you leave this page.`);
    } finally {
      setChapterSaving(false);
    }
  };
  const showGeneratedChapters = async (chapters, warning) => {
    setData((current) => ({ ...current, books: current.books.map((item) => item.id === book.id ? { ...item, chapters } : item) }));
    setTab("summary");
    await saveChapters(chapters, warning);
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
    setBusy(true); setError("");
    try {
      await libraryRequest(`/books/${book.id}/review`, { method: "POST" });
      setData((current) => ({ ...current, books: current.books.map((item) => item.id === book.id ? { ...item, reviewRequired: false } : item) }));
    } catch (err) { window.alert(`Could not mark book reviewed: ${err.message}`); }
    finally { setBusy(false); }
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
        <div className='mx-auto w-full max-w-[1200px] space-y-6'>
          <header className='flex items-start justify-between gap-4'>
            <div>
              <h1 className='mt-2 break-words text-3xl font-bold text-dr-text'>
                {book.title}
              </h1>
              <p className='mt-2 break-words text-dr-text-muted'>{book.author}</p>
            </div>
            {!book.reviewRequired && <CompletionButton kind='book' id={book.id} />}
          </header>
          {!book.reviewRequired && <BookPageProgress key={book.id} book={book} />}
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
                  ...(!book.reviewRequired ? [{ id: "excerpts", label: "Excerpts" }] : []),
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
                      if (book.reviewRequired ||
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
                {chapterStatus && <div role='status' className='rounded-xl border border-dr-border p-3 text-sm text-dr-text-muted'>
                  <p>{chapterStatus}</p>
                  {unsavedChapters && <button type='button' disabled={chapterSaving || chapterStatus === "Researching chapter summaries…"} onClick={() => saveChapters(unsavedChapters.chapters, unsavedChapters.warning)} className='mt-2 font-semibold text-dr-accent disabled:opacity-40'>Retry saving</button>}
                </div>}
                {book.chapters?.length ? (
                  <ol className='space-y-4'>
                    {book.chapters.map((chapter, index) => (
                      <li
                        key={index}
                        className='border-b border-dr-border pb-4'
                      >
                        <p className='text-xs font-semibold uppercase tracking-wide text-dr-text-muted'>
                          Chapter {index + 1}
                        </p>
                        <h3 className='mt-1 break-words font-semibold text-dr-text'>
                          {chapter.title}
                        </h3>
                        <p className='mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-dr-text-muted'>
                          {chapter.summary}
                        </p>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <div className='rounded-xl border border-dashed border-dr-border p-5 text-sm text-dr-text-muted'>
                    <p>No chapter summaries yet.</p>
                    {!book.reviewRequired && <Button primary type='button' disabled={chapterSaving || chapterStatus === "Researching chapter summaries…"} onClick={() => detailsRef.current?.createSummary()} className='mt-4'>Create summary</Button>}
                  </div>
                )}
              </section>
              <div
                id='book-content-panel-excerpts'
                role='tabpanel'
                aria-labelledby='book-content-tab-excerpts'
                hidden={activeTab !== "excerpts"}
              >
                {!book.reviewRequired && <BookExcerpts
                  key={book.id}
                  ref={excerptsRef}
                  bookId={book.id}
                  entryMode={excerptEntryMode}
                  setEntryMode={(mode) => setExcerptEntry({ bookId: book.id, mode })}
                  searchExcerptId={location.state?.searchExcerptId}
                />}
              </div>
            </div>
          </div>
        </div>
      </main>
      <BookDetailsPanel
        key={book.id}
        ref={detailsRef}
        book={book}
        categories={data.categories}
        lists={data.lists}
        onSaved={(updated) => { setUnsavedChapters(null); setChapterStatus(""); setData((current) => ({ ...current, books: current.books.map((item) => item.id === updated.id ? updated : item) })); }}
        onChaptersGenerated={showGeneratedChapters}
        onChapterStatus={setChapterStatus}
        chapterSaving={chapterSaving}
        onDelete={() => { setDeleteError(""); setDeleting(true); }}
        onReview={review}
      />
      {deleting && (
        <LibraryDialog
          title={book.reviewRequired ? 'Discard book?' : 'Delete book?'}
          busy={busy}
          onClose={() => setDeleting(false)}
        >
          <p className='text-sm'>
            {book.reviewRequired ? `Discard “${book.title}”? This permanently removes its catalog record and stored images.` : `Delete “${book.title}”? This removes the catalog record, not your physical book.`}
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

function BookPageProgress({ book }) {
  const [currentPage, setCurrentPage] = useState(String(book.currentPage || 0));
  const [totalPages, setTotalPages] = useState(book.totalPages ? String(book.totalPages) : "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    setCurrentPage(String(book.currentPage || 0));
    setTotalPages(book.totalPages ? String(book.totalPages) : "");
  }, [book.currentPage, book.totalPages]);
  const save = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const result = await libraryRequest(`/books/${book.id}/progress`, { method: "PUT", body: JSON.stringify({ currentPage: Number(currentPage), totalPages: Number(totalPages) }) });
      window.dispatchEvent(new CustomEvent("asset-completion-saved", { detail: { ...result, kind: "book" } }));
      setMessage("Reading progress saved.");
    } catch (err) { setMessage(err.message); }
    finally { setBusy(false); }
  };
  const percent = book.totalPages ? Math.round(100 * book.currentPage / book.totalPages) : 0;
  return <section className='rounded-xl border border-dr-border bg-dr-surface p-4' aria-label='Reading progress'>
    <h2 className='font-semibold'>Reading progress</h2>
    <p className='mt-1 text-sm text-dr-text-muted'>{book.isRead ? "Finished" : book.readingStarted ? "In progress" : "Not started"}{book.totalPages ? ` · ${book.currentPage} of ${book.totalPages} pages (${percent}%)` : " · Enter the page count for your edition."}</p>
    {book.totalPages && <div role='progressbar' aria-label='Pages read' aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className='mt-2 h-2 overflow-hidden rounded-full bg-dr-border'><div className='h-full bg-dr-accent' style={{ width: `${percent}%` }} /></div>}
    <form onSubmit={save} className='mt-3 flex flex-wrap items-end gap-3'>
      <div className='w-32'><LibraryField label='Current page'><input type='number' required min='0' max={totalPages || 1000000} step='1' value={currentPage} onChange={(event) => setCurrentPage(event.target.value)} className={libraryControl} /></LibraryField></div>
      <div className='w-32'><LibraryField label='Total pages'><input type='number' required min='1' max='1000000' step='1' value={totalPages} onChange={(event) => setTotalPages(event.target.value)} className={libraryControl} /></LibraryField></div>
      <Button secondary type='submit' disabled={busy}>{busy ? "Saving…" : "Save progress"}</Button>
    </form>
    <p className='mt-2 text-xs text-dr-text-muted'>Use the status button to mark this book finished or reset it.</p>
    {message && <p role='status' className='mt-2 text-sm'>{message}</p>}
  </section>;
}
