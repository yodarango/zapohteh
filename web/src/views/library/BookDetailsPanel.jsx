/* eslint-disable react/prop-types */
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { AuthorInput, CategoryTree, CompletionButton, ContentRating, ContentLinks } from "@components/shared";
import { Button, Checkbox, Input, Switch, TextArea } from "@ds";
import { LibraryField } from "./LibraryDialog";
import { LibraryImage } from "./LibraryImage";
import { BookLocationSelect } from "./BookLocationSelect";
import { bookLocationLabel, categoryPath, libraryRequest } from "./libraryApi";
import { prepareBookCover } from "./prepareBookCover";
import { notifyLinkedCompletion } from "@components/shared/linkedStatus";

const fields = ["title", "author", "description", "isbn", "publicationDate", "shelfId", "shelfSectionId", "coverImageId", "originalImageId", "categoryIds", "listIds", "chapters"];
const copyBook = (book) => ({ ...Object.fromEntries(fields.map((field) => [field, book[field]])), location: book.location, chapters: (book.chapters || []).map((chapter) => ({ ...chapter })), categoryIds: [...book.categoryIds], listIds: [...book.listIds], coverKind: book.coverKind, currentPage: String(book.currentPage ?? 0), totalPages: book.totalPages == null ? "" : String(book.totalPages) });
const iconButton = "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-dr-text-muted transition-colors hover:bg-dr-surface-light hover:text-dr-text disabled:opacity-40";

export function BookDetailsPanel({ book, categories, lists, shelves = [], onSaved, onChaptersGenerated, onChapterStatus, chapterSaving, onDelete, onReview, modal = false, onClose, onBusyChange, ref }) {
  const [open, setOpen] = useState(modal || book.reviewRequired);
  const [editing, setEditing] = useState(modal);
  const [draft, setDraft] = useState(() => copyBook(book));
  const [width, setWidth] = useState(400);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [artistic, setArtistic] = useState(book.coverKind === "artistic");
  const [generatedCover, setGeneratedCover] = useState(() => modal && book.coverImageId && book.coverKind !== "photo" ? { id: book.coverImageId, kind: book.coverKind } : null);
  const request = useRef(null);
  const initialProgress = useRef({ currentPage: book.currentPage ?? 0, totalPages: book.totalPages ?? null });
  const panel = useRef(null);
  const drag = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => { onBusyChange?.(!!busy || !!chapterSaving); }, [busy, chapterSaving, onBusyChange]);

  const update = (name, value) => setDraft((current) => ({ ...current, [name]: value }));
  const toggle = (name, id) => setDraft((current) => ({ ...current, [name]: current[name].includes(id) ? current[name].filter((value) => value !== id) : [...current[name], id] }));
  const startEdit = () => { setDraft(copyBook(book)); initialProgress.current = { currentPage: book.currentPage ?? 0, totalPages: book.totalPages ?? null }; setArtistic(book.coverKind === "artistic"); setGeneratedCover(book.coverImageId && book.coverKind !== "photo" ? { id: book.coverImageId, kind: book.coverKind } : null); setError(""); setNotice(""); resize(panel.current.getBoundingClientRect().width); setEditing(true); };
  const cancelEdit = () => { if (busy || chapterSaving) return; if (modal) { onClose(); return; } setDraft(copyBook(book)); setError(""); setNotice(""); setEditing(false); };
  const save = async (event) => {
    event.preventDefault();
    if (busy || chapterSaving) return;
    if (!draft.title.trim() || !draft.author.trim() || draft.chapters.some((chapter) => !chapter.title.trim() || !chapter.summary.trim())) {
      setError("Enter a title and author, and a title and summary for every chapter."); return;
    }
    const currentPage = Number(draft.currentPage);
    const totalPages = draft.totalPages === "" ? null : Number(draft.totalPages);
    if (draft.currentPage === "" || !Number.isInteger(currentPage) || currentPage < 0 || currentPage > 1000000 || (totalPages === null && currentPage !== 0) || (totalPages !== null && (!Number.isInteger(totalPages) || totalPages < 1 || totalPages > 1000000 || currentPage > totalPages))) {
      setError("Enter a total from 1 to 1,000,000 and a current page between 0 and the total, or leave the total blank with current page 0."); return;
    }
    setBusy("Saving book…"); setError("");
    try {
      const payload = Object.fromEntries(fields.map((field) => [field, draft[field]]));
      const progressChanged = currentPage !== initialProgress.current.currentPage || totalPages !== initialProgress.current.totalPages;
      const result = await libraryRequest(`/books/${book.id}`, { method: "PUT", body: JSON.stringify({ ...payload, ...(progressChanged ? { progress: { currentPage, totalPages } } : {}) }) });
      const progress = result.progress;
      if (progress) {
        const detail = { ...progress, kind: "book" };
        if (progress.targets?.length) notifyLinkedCompletion(progress.targets, progress.completed, detail);
        else window.dispatchEvent(new CustomEvent("asset-completion-saved", { detail }));
      }
      onSaved({ ...book, ...payload, coverKind: draft.coverKind, ...(progress ? { currentPage: progress.currentPage, totalPages: progress.totalPages, readingStarted: progress.started, isRead: progress.completed } : {}) });
      setEditing(false);
    } catch (err) { setError(err.message); } finally { setBusy(""); }
  };
  const regenerate = async () => {
    if (busy || (!draft.originalImageId && !artistic) || !draft.title.trim() || !draft.author.trim()) return;
    const controller = new AbortController(); request.current = controller;
    setBusy("Regenerating cover…"); setError(""); setNotice("");
    try {
      const result = await libraryRequest("/ai/cover", { method: "POST", body: JSON.stringify({ imageId: draft.originalImageId, title: draft.title, author: draft.author, artistic }), signal: controller.signal });
      setGeneratedCover(result);
      setDraft((current) => ({ ...current, coverImageId: result.id, coverKind: result.kind }));
      setNotice("Cover generated. Save changes to keep it.");
    } catch (err) { if (err.name !== "AbortError") setError(err.message); }
    finally { if (!controller.signal.aborted) { request.current = null; setBusy(""); } }
  };
  const upload = async (file) => {
    if (!file || busy) return;
    if (!["image/jpeg", "image/png"].includes(file.type) || !file.size) { setError("Choose a nonempty JPEG or PNG image. Export HEIC photographs as JPEG first."); return; }
    const controller = new AbortController(); request.current = controller;
    setBusy("Preparing cover…"); setError(""); setNotice("");
    try {
      const prepared = await prepareBookCover(file, { signal: controller.signal });
      setBusy("Uploading cover…");
      const body = new FormData(); body.append("file", prepared);
      const image = await libraryRequest("/images", { method: "POST", body, signal: controller.signal });
      setDraft((current) => ({ ...current, coverImageId: image.id, originalImageId: current.originalImageId || image.id, coverKind: "photo" }));
      setNotice("Cover uploaded. Save changes to keep it.");
    } catch (err) { if (err.name !== "AbortError") setError(err.message); }
    finally { if (!controller.signal.aborted) { request.current = null; setBusy(""); } }
  };
  const generateChapters = async (metadata = draft) => {
    if (busy || chapterSaving || !metadata.title.trim() || !metadata.author.trim()) return;
    if (metadata.chapters.length && !window.confirm("Replace the current chapter summaries with AI suggestions?")) return;
    const controller = new AbortController(); request.current = controller;
    setBusy("Researching chapter summaries…"); setError(""); setNotice("");
    onChapterStatus("Researching chapter summaries…");
    try {
      const result = await libraryRequest("/ai/chapters", { method: "POST", body: JSON.stringify({ title: metadata.title, author: metadata.author, isbn: metadata.isbn || "", publicationDate: metadata.publicationDate || "" }), signal: controller.signal });
      if (result.chapters.length) {
        update("chapters", result.chapters);
        setBusy("Saving chapter summaries…");
        await onChaptersGenerated(result.chapters, result.warning);
        if (modal) setNotice(`Chapter summaries saved.${result.warning ? ` ${result.warning}` : ""}`);
      } else {
        const message = result.warning || "AI could not reliably identify chapters for this edition.";
        setNotice(message); onChapterStatus(message);
      }
    } catch (err) { if (err.name !== "AbortError") { setError(err.message); onChapterStatus(`Chapter generation failed: ${err.message}`); } }
    finally { if (!controller.signal.aborted) { request.current = null; setBusy(""); } }
  };
  const resize = (next) => {
    const available = panel.current?.parentElement?.clientWidth || window.innerWidth;
    setWidth(Math.max(Math.min(260, available - 56), Math.min(700, available - 56, next)));
  };
  useImperativeHandle(ref, () => ({
    createSummary() {
      if (busy || chapterSaving) return;
      const metadata = editing ? draft : copyBook(book);
      generateChapters(metadata);
    },
  }));
  const subjects = (editing ? draft.categoryIds : book.categoryIds).map((id) => categories.find((category) => category.id === id)).filter(Boolean);
  const regenerating = busy === "Regenerating cover…";

  return <aside ref={panel} aria-label='Book details' className={modal ? 'flex min-w-0 flex-col' : `relative sticky top-0 z-auto flex h-[calc(100vh-72px)] shrink-0 flex-col border-l border-dr-border bg-dr-surface ${open ? "p-3" : "w-14 p-[3px]"}`} style={modal ? undefined : open ? editing ? { width, maxWidth: "calc(100% - 56px)" } : { width: "min(30%, 400px)", minWidth: "min(260px, calc(100% - 56px))" } : undefined}>
    {!modal && open && editing && <div role='separator' aria-label='Resize book details' aria-orientation='vertical' aria-valuemin={Math.min(260, Math.max(0, (panel.current?.parentElement?.clientWidth || 316) - 56))} aria-valuemax={Math.min(700, Math.max(0, (panel.current?.parentElement?.clientWidth || 756) - 56))} aria-valuenow={width} tabIndex={0}
      onPointerDown={(event) => { if (event.button !== 0) return; drag.current = { x: event.clientX, width: panel.current.getBoundingClientRect().width }; event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); }}
      onPointerMove={(event) => { if (drag.current) resize(drag.current.width + drag.current.x - event.clientX); }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}
      onKeyDown={(event) => { if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) { event.preventDefault(); resize(event.key === "Home" ? 0 : event.key === "End" ? 700 : width + (event.key === "ArrowLeft" ? 10 : -10)); } }}
      className='group absolute inset-y-0 -left-1 z-10 flex w-2 cursor-col-resize touch-none items-center justify-center outline-none hover:bg-dr-accent/20 focus-visible:bg-dr-accent/30'><span aria-hidden='true' className='h-10 w-0.5 rounded-full bg-dr-border group-hover:bg-dr-accent group-focus-visible:bg-dr-accent' /></div>}
    <header className={`flex shrink-0 items-center gap-1 ${open ? "mb-3" : "justify-center"}`}>
      {open && <>
        <div className='min-w-0 flex-1 text-xs text-dr-text-muted' title={subjects.map((subject) => categoryPath(subject, categories)).join(", ") || "No subjects"}>
          <span className='block truncate'>{subjects.length ? subjects.map((subject) => categoryPath(subject, categories)).join(", ") : "No subjects"}</span>
        </div>
        {!editing && !book.reviewRequired && <CompletionButton kind='book' id={book.id} action showLabel={false} />}
        {!modal && !book.reviewRequired && (editing ? <>
          <button type='submit' form='book-details-editor' disabled={!!busy || chapterSaving} aria-label='Save book changes' title='Save changes' className={iconButton}><ion-icon name='checkmark-outline' className='text-xl' aria-hidden='true' /></button>
          <button type='button' onClick={cancelEdit} disabled={!!busy} aria-label='Cancel editing' title='Cancel editing' className={iconButton}><ion-icon name='close-outline' className='text-xl' aria-hidden='true' /></button>
        </> : <button type='button' onClick={startEdit} aria-label='Edit book' title='Edit book' className={iconButton}><ion-icon name='create-outline' className='text-xl' aria-hidden='true' /></button>)}
        {!modal && !book.reviewRequired && <button type='button' onClick={onDelete} disabled={!!busy || editing} aria-label='Delete book' title='Delete book' className={`${iconButton} hover:text-dr-danger`}><ion-icon name='trash-outline' className='text-xl' aria-hidden='true' /></button>}
      </>}
      {!modal && <button type='button' onClick={() => setOpen((value) => !value)} disabled={!!busy} aria-label={open ? "Collapse book details" : "Expand book details"} aria-expanded={open} title={open ? "Collapse book details" : "Expand book details"} className={iconButton}><ion-icon name={open ? "chevron-forward-outline" : "chevron-back-outline"} className='text-xl' aria-hidden='true' /></button>}
    </header>
    {open && <div className={modal ? 'min-w-0' : 'min-h-0 flex-1 overflow-y-auto'}>
      {editing ? <form id='book-details-editor' onSubmit={save} className='space-y-5'>
        {busy && <p role='status' className='text-sm text-dr-text-muted'>{busy}</p>}
        {notice && <p role='status' className='text-sm text-dr-text-muted'>{notice}</p>}
        {error && <p role='alert' className='text-sm text-dr-danger'>{error}</p>}
        <fieldset disabled={!!busy || chapterSaving} className='space-y-4'>
          <div className='relative mx-auto w-full max-w-48'>
            <LibraryImage id={draft.coverImageId} alt={`Cover of ${draft.title}`} className='aspect-[2/3] w-full rounded-lg bg-dr-bg shadow-md' />
            <button type='button' onClick={regenerate} disabled={(!draft.originalImageId && !artistic) || !draft.title.trim() || !draft.author.trim()} aria-label={regenerating ? "Regenerating book cover" : "Regenerate book cover"} aria-busy={regenerating} title={regenerating ? "Regenerating book cover" : !draft.originalImageId && !artistic ? "Upload a cover photo or allow artistic AI cover" : "Regenerate book cover"} className='absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-lg border border-dr-border bg-dr-surface text-dr-accent shadow-sm hover:bg-dr-surface-light disabled:opacity-50'><ion-icon name={regenerating ? "sync-outline" : "refresh-outline"} className={regenerating ? "animate-spin text-xl" : "text-xl"} aria-hidden='true' /></button>
          </div>
          <LibraryField label='Upload thumbnail' hint='JPEG or PNG. Large photos are resized in your browser; a compressed copy is retained for AI regeneration.'><Input type='file' accept='image/jpeg,image/png' onChange={(event) => { upload(event.target.files?.[0]); event.target.value = ""; }} className='text-xs' /></LibraryField>
          <div className='flex items-center gap-3 text-sm'><Switch id='edit-book-artistic-cover' size='small' checked={artistic} onChange={setArtistic} disabled={!!busy} /><label htmlFor='edit-book-artistic-cover'>Allow artistic AI cover (adapt classical nudity or reinterpret artwork that cannot be copied).</label></div>
          {draft.originalImageId && draft.coverImageId !== draft.originalImageId && <button type='button' onClick={() => setDraft((current) => ({ ...current, coverImageId: current.originalImageId, coverKind: "photo" }))} className='text-sm text-dr-accent'>Use source photo</button>}
          {generatedCover && draft.coverImageId !== generatedCover.id && <button type='button' onClick={() => setDraft((current) => ({ ...current, coverImageId: generatedCover.id, coverKind: generatedCover.kind }))} className='block text-sm text-dr-accent'>Use AI cover</button>}
          {draft.coverImageId && <button type='button' onClick={() => update("coverImageId", "")} className='block text-sm text-dr-text-muted'>Remove thumbnail</button>}
          <LibraryField label='Title *'><Input required maxLength={500} value={draft.title} onChange={(event) => update("title", event.target.value)} /></LibraryField>
          <LibraryField label='Author *'><AuthorInput required maxLength={500} value={draft.author} onChange={(event) => update("author", event.target.value)} /></LibraryField>
          <LibraryField label='Description'><TextArea minRows={4} maxCharacters={15000} value={draft.description} onChange={(event) => update("description", event.target.value)} /></LibraryField>
          <LibraryField label='ISBN'><Input maxLength={20} value={draft.isbn} onChange={(event) => update("isbn", event.target.value)} /></LibraryField>
          <LibraryField label='Publication date' hint='YYYY, YYYY-MM, or YYYY-MM-DD'><Input maxLength={10} value={draft.publicationDate} onChange={(event) => update("publicationDate", event.target.value)} /></LibraryField>
          <LibraryField label='Location'><BookLocationSelect shelves={shelves} shelfId={draft.shelfId} shelfSectionId={draft.shelfSectionId} legacyLocation={draft.location} onChange={(location) => setDraft((current) => ({ ...current, ...location }))} disabled={!!busy} /></LibraryField>
          <div className='space-y-2'><h3 className='text-sm font-semibold'>Reading progress</h3><div className='grid grid-cols-2 gap-3'>
            <LibraryField label='Current page'><Input type='number' required min='0' max={draft.totalPages || 1000000} step='1' value={draft.currentPage} onChange={(event) => update("currentPage", event.target.value)} /></LibraryField>
            <LibraryField label='Total pages'><Input type='number' min='1' max='1000000' step='1' value={draft.totalPages} onChange={(event) => update("totalPages", event.target.value)} /></LibraryField>
          </div><p className='text-xs text-dr-text-muted'>Leave total pages blank if unknown. Use the status button to mark the book finished or reset it.</p></div>
          <div><h3 className='mb-2 text-sm font-semibold'>Subjects</h3><CategoryTree categories={categories} selectedIds={draft.categoryIds} onToggle={(id) => toggle("categoryIds", id)} disabled={!!busy} />{!categories.length && <p className='text-sm text-dr-text-muted'>Create subjects in Organization.</p>}</div>
          <ContentLinks kind='book' id={book.id} />
          <div><h3 className='mb-2 text-sm font-semibold'>Lists</h3><div className='space-y-2'>{lists.map((list) => <Checkbox key={list.id} checked={draft.listIds.includes(list.id)} onChange={() => toggle("listIds", list.id)} disabled={!!busy} className='flex'><ion-icon name={list.icon} aria-hidden='true' />{list.name}</Checkbox>)}{!lists.length && <p className='text-sm text-dr-text-muted'>No lists yet.</p>}</div></div>
          <div className='space-y-3'><div className='flex flex-wrap items-center justify-between gap-2'><h3 className='text-sm font-semibold'>Chapter summaries</h3><button type='button' disabled={!draft.title.trim() || !draft.author.trim()} onClick={() => generateChapters()} className='text-sm text-dr-accent disabled:opacity-40'>{draft.chapters.length ? "Regenerate with AI" : "Generate with AI"}</button></div>
            {draft.chapters.map((chapter, index) => <div key={index} className='space-y-2 rounded-xl border border-dr-border p-3'><div className='flex justify-between gap-2 text-sm'><span className='font-semibold'>Chapter {index + 1}</span><button type='button' onClick={() => update("chapters", draft.chapters.filter((_, i) => i !== index))} className='text-dr-danger'>Remove</button></div><LibraryField label='Chapter title'><Input required maxLength={500} value={chapter.title} onChange={(event) => update("chapters", draft.chapters.map((item, i) => i === index ? { ...item, title: event.target.value } : item))} /></LibraryField><LibraryField label='Summary'><TextArea required minRows={8} maxCharacters={8000} value={chapter.summary} onChange={(event) => update("chapters", draft.chapters.map((item, i) => i === index ? { ...item, summary: event.target.value } : item))} /></LibraryField></div>)}
            <button type='button' disabled={draft.chapters.length >= 200} onClick={() => update("chapters", [...draft.chapters, { title: "", summary: "" }])} className='text-sm text-dr-accent disabled:opacity-40'>Add chapter</button>
          </div>
        </fieldset>
        {modal && <footer className='flex justify-end gap-3 border-t border-dr-border pt-4'><Button secondary type='button' onClick={cancelEdit} disabled={!!busy || chapterSaving}>Cancel</Button><Button primary type='submit' disabled={!!busy || chapterSaving}>Save changes</Button></footer>}
      </form> : <div className='space-y-5'>
        {book.reviewRequired && <div className='space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900'><p>Review the book information and chapter summaries before continuing. Other actions are unavailable until you review this book.</p>{book.reviewWarning && <p>{book.reviewWarning}</p>}<div className='flex flex-wrap gap-2'><Button primary type='button' onClick={onReview}>Mark as reviewed</Button></div></div>}
        <LibraryImage id={book.coverImageId} alt={`Cover of ${book.title}`} className='mx-auto aspect-[2/3] w-full max-w-48 rounded-lg bg-dr-bg shadow-md' />
        {book.reviewRequired && book.originalImageId && book.originalImageId !== book.coverImageId && <div><h3 className='mb-2 text-sm font-semibold'>Original photo</h3><LibraryImage id={book.originalImageId} alt={`Original photo of ${book.title}`} className='mx-auto max-h-64 w-full max-w-48 rounded-lg bg-dr-bg' /></div>}
        <div><h2 className='text-lg font-bold'>About this book</h2><p className='mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-dr-text-muted'>{book.description || "No description."}</p></div>
        <dl className='space-y-3 text-sm'>{[["Title", book.title], ["Author", book.author], ["ISBN", book.isbn || "Not recorded"], ["Publication date", book.publicationDate || "Not recorded"], ["Location", bookLocationLabel(book, shelves) || "Not assigned"]].map(([label, value]) => <div key={label}><dt className='font-semibold'>{label}</dt><dd className='break-words text-dr-text-muted'>{value}</dd></div>)}</dl>
        <div><h3 className='text-sm font-semibold'>Lists</h3>{book.listIds.length ? book.listIds.map((id) => { const list = lists.find((item) => item.id === id); return list && <p key={id} className='mt-1 flex items-center gap-2 text-sm text-dr-text-muted'><ion-icon name={list.icon} aria-hidden='true' /><span className='break-words'>{list.name}</span></p>; }) : <p className='text-sm text-dr-text-muted'>None</p>}</div>
        {!book.reviewRequired && <ContentRating contentType='book' contentId={book.id} label={`Your rating for ${book.title}`} />}
      </div>}
    </div>}
  </aside>;
}