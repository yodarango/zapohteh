import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ROUTE_LIBRARY } from "@constants";
import { Button } from "@ds";
import { CompletionButton, ContentRating } from "@components/shared";
import { BookForm } from "./BookForm";
import { BookExcerpts } from "./BookExcerpts";
import { LibraryDialog } from "./LibraryDialog";
import { LibraryImage } from "./LibraryImage";
import { categoryPath, libraryRequest } from "./libraryApi";

export function LibraryBookView() {
  const { bookName = "" } = useParams();
  const id = /^([1-9]\d*)-/.exec(bookName)?.[1];
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [tab, setTab] = useState("summary");

  const load = useCallback(async (signal) => {
    setLoading(true); setError("");
    try { setData(await libraryRequest("", { signal })); }
    catch (err) { if (err.name !== "AbortError") setError(err.message); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const book = data?.books.find((item) => String(item.id) === id);
  const remove = async () => {
    setBusy(true); setDeleteError("");
    try { await libraryRequest(`/books/${book.id}`, { method: "DELETE" }); navigate(ROUTE_LIBRARY); }
    catch (err) { setDeleteError(err.message); }
    finally { setBusy(false); }
  };

  if (loading) return <p role='status' className='py-12 text-center text-dr-text-muted'>Loading book…</p>;
  if (error) return <div role='alert' className='space-y-3 text-dr-danger'><p>{error}</p><button type='button' onClick={() => load()} className='underline'>Retry</button></div>;
  if (!book) return <div className='space-y-4'><p>Book not found in your library.</p><Link to={ROUTE_LIBRARY} className='text-dr-accent'>Back to My Library</Link></div>;

  return <div className='space-y-6'>
    <Link to={ROUTE_LIBRARY} className='inline-flex items-center gap-2 text-sm font-medium text-dr-accent'><ion-icon name='arrow-back-outline' aria-hidden='true' />My Library</Link>
    <div className='grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,21rem)]'>
      <main className='min-w-0 space-y-6'>
        <header><p className='text-sm font-semibold uppercase tracking-wide text-dr-accent'>Chapter guide</p><h1 className='mt-2 break-words text-3xl font-bold text-dr-text'>{book.title}</h1><p className='mt-2 break-words text-dr-text-muted'>{book.author}</p></header>
        <div className='grid min-w-0 gap-5 sm:grid-cols-[8rem_minmax(0,1fr)]'>
          <div role='tablist' aria-label='Book content' aria-orientation='vertical' className='flex flex-col gap-1 border-l border-dr-border'>
            {[{ id: "summary", label: "Summary" }, { id: "excerpts", label: "Excerpts" }].map((item) => <button key={item.id} id={`book-content-tab-${item.id}`} type='button' role='tab' aria-selected={tab === item.id} aria-controls={`book-content-panel-${item.id}`} tabIndex={tab === item.id ? 0 : -1} onClick={() => setTab(item.id)} onKeyDown={(event) => {
              if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === "Home" ? "summary" : event.key === "End" ? "excerpts" : tab === "summary" ? "excerpts" : "summary";
              setTab(next);
              document.getElementById(`book-content-tab-${next}`)?.focus();
            }} className={`border-l-2 px-3 py-2 text-left text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-dr-accent ${tab === item.id ? "border-dr-accent text-dr-accent" : "border-transparent text-dr-text-muted hover:text-dr-text"}`}>{item.label}</button>)}
          </div>
          <div className='min-w-0'>
        <section id='book-content-panel-summary' role='tabpanel' aria-labelledby='book-content-tab-summary' hidden={tab !== "summary"} className='space-y-4'>
          <div><h2 id='chapter-summaries-title' className='text-xl font-bold'>Chapter summaries</h2><p className='mt-1 text-sm text-dr-text-muted'>AI-generated suggestions may be incomplete or inaccurate. Verify them against your edition.</p></div>
          {book.chapters?.length ? <ol className='space-y-4'>{book.chapters.map((chapter, index) => <li key={index} className='border-b border-dr-border pb-4'>
            <p className='text-xs font-semibold uppercase tracking-wide text-dr-text-muted'>Chapter {index + 1}</p>
            <h3 className='mt-1 break-words font-semibold text-dr-text'>{chapter.title}</h3>
            <p className='mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-dr-text-muted'>{chapter.summary}</p>
          </li>)}</ol> : <div className='rounded-xl border border-dashed border-dr-border p-5 text-sm text-dr-text-muted'>No chapter summaries yet. Edit this book to add them or generate AI suggestions.</div>}
        </section>
        <div id='book-content-panel-excerpts' role='tabpanel' aria-labelledby='book-content-tab-excerpts' hidden={tab !== "excerpts"}>
          <BookExcerpts key={book.id} bookId={book.id} />
        </div>
          </div>
        </div>
      </main>
      <aside aria-label='Book details' className='min-w-0 space-y-5 rounded-2xl border border-dr-border bg-dr-surface p-5 lg:self-start'>
        <LibraryImage id={book.coverImageId} alt={`Cover of ${book.title}`} className='mx-auto aspect-[2/3] w-full max-w-48 rounded-lg bg-dr-bg shadow-md' />
        {book.coverKind && <p className='text-xs text-dr-text-muted'>{book.coverKind === "photo" ? "Uploaded photograph / thumbnail" : book.coverKind === "artistic" ? "Original AI artwork, not an authentic historical cover" : "AI-reconstructed cover; may differ from original"}</p>}
        {book.originalImageId && book.originalImageId !== book.coverImageId && <details><summary className='cursor-pointer text-sm font-semibold'>Original photo</summary><LibraryImage id={book.originalImageId} alt={`Original photo of ${book.title}`} className='mt-2 h-40 w-full rounded-lg bg-dr-bg' /></details>}
        <div><h2 className='text-lg font-bold'>About this book</h2><p className='mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-dr-text-muted'>{book.description || "No description."}</p></div>
        <dl className='space-y-3 text-sm'>{[["Title", book.title], ["Author", book.author], ["ISBN", book.isbn || "Not recorded"], ["Publication date", book.publicationDate || "Not recorded"], ["Location", book.location || "Not assigned"]].map(([label, value]) => <div key={label}><dt className='font-semibold'>{label}</dt><dd className='break-words text-dr-text-muted'>{value}</dd></div>)}</dl>
        <div><h3 className='text-sm font-semibold'>Subjects</h3>{book.categoryIds.length ? book.categoryIds.map((id) => { const subject = data.categories.find((item) => item.id === id); return subject && <p key={id} className='mt-1 break-words text-sm text-dr-text-muted'>{categoryPath(subject, data.categories)}</p>; }) : <p className='text-sm text-dr-text-muted'>None</p>}</div>
        <div><h3 className='text-sm font-semibold'>Lists</h3>{book.listIds.length ? book.listIds.map((id) => { const list = data.lists.find((item) => item.id === id); return list && <p key={id} className='mt-1 flex items-center gap-2 text-sm text-dr-text-muted'><ion-icon name={list.icon} aria-hidden='true' /><span className='break-words'>{list.name}</span></p>; }) : <p className='text-sm text-dr-text-muted'>None</p>}</div>
        <ContentRating contentType='book' contentId={book.id} label={`Your rating for ${book.title}`} />
        <CompletionButton kind='book' id={book.id} action />
        <div className='flex flex-wrap gap-2'><Button primary type='button' onClick={() => setEditing(true)}>Edit book</Button><Button danger type='button' onClick={() => { setDeleteError(""); setDeleting(true); }}>Delete book</Button></div>
      </aside>
    </div>
    {editing && <BookForm book={book} categories={data.categories} lists={data.lists} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load(); }} />}
    {deleting && <LibraryDialog title='Delete book?' busy={busy} onClose={() => setDeleting(false)}><p className='text-sm'>Delete “{book.title}”? This removes the catalog record, not your physical book.</p>{deleteError && <p role='alert' className='mt-4 text-sm text-dr-danger'>{deleteError}</p>}<footer className='mt-6 flex justify-end gap-3'><Button secondary type='button' disabled={busy} onClick={() => setDeleting(false)}>Cancel</Button><Button danger type='button' disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Delete"}</Button></footer></LibraryDialog>}
  </div>;
}