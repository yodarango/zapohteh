/* eslint-disable react/prop-types */
import { useImperativeHandle, useRef, useState } from "react";
import { CategoryTree, CompletionButton, ContentLinks, ContentRating } from "@components/shared";
import { Input, TextArea } from "@ds";
import { LibraryField } from "./LibraryDialog";
import { LibraryImage } from "./LibraryImage";
import { categoryPath, libraryRequest } from "./libraryApi";
import { BookListPicker, InlineBookField, iconButton } from "./BookPageEditor";

export function BookPageDetails({ book, editor, categories, lists, onDelete, onReview, onChaptersGenerated, onChapterStatus, chapterSaving, ref }) {
  const { draft, change, error, status } = editor;
  const [open, setOpen] = useState(false), [section, setSection] = useState(""), [width, setWidth] = useState(700);
  const [busy, setBusy] = useState(""), [localError, setLocalError] = useState(""), [artistic, setArtistic] = useState(false);
  const panel = useRef(null), drag = useRef(null), file = useRef(null);
  const resize = (next) => { const available = panel.current?.parentElement?.clientWidth || window.innerWidth; setWidth(Math.max(Math.min(260, available - 56), Math.min(700, available - 56, next))); };
  const generateChapters = async () => {
    if (busy || chapterSaving) return;
    if (draft.chapters.length && !window.confirm("Replace the current chapter summaries with AI suggestions?")) return;
    setBusy("Researching chapter summaries…"); setLocalError(""); onChapterStatus("Researching chapter summaries…");
    try {
      const result = await libraryRequest("/ai/chapters", { method: "POST", body: JSON.stringify({ title: draft.title, author: draft.author, isbn: draft.isbn || "", publicationDate: draft.publicationDate || "" }) });
      if (result.chapters.length) await onChaptersGenerated(result.chapters, result.warning);
      else onChapterStatus(result.warning || "AI could not reliably identify chapters for this edition.");
    } catch (err) { setLocalError(err.message); onChapterStatus(`Chapter generation failed: ${err.message}`); } finally { setBusy(""); }
  };
  useImperativeHandle(ref, () => ({ createSummary: generateChapters, openSubjects() { setOpen(true); setSection("subjects"); } }));
  const upload = async (image) => {
    if (!image) return;
    if (!["image/jpeg", "image/png"].includes(image.type) || !image.size || image.size > 10 * 1024 * 1024) { setLocalError("Choose a JPEG or PNG image up to 10 MB."); return; }
    setBusy("Uploading cover…"); setLocalError("");
    try { const body = new FormData(); body.append("file", image); const result = await libraryRequest("/images", { method: "POST", body }); change({ coverImageId: result.id, originalImageId: result.id, coverKind: "photo" }); }
    catch (err) { setLocalError(err.message); } finally { setBusy(""); }
  };
  const regenerate = async () => {
    setBusy("Regenerating cover…"); setLocalError("");
    try { const result = await libraryRequest("/ai/cover", { method: "POST", body: JSON.stringify({ imageId: draft.originalImageId, title: draft.title, author: draft.author, artistic }) }); change({ coverImageId: result.id, coverKind: result.kind }); }
    catch (err) { setLocalError(err.message); } finally { setBusy(""); }
  };
  const subjects = draft.categoryIds.map((id) => categories.find((item) => item.id === id)).filter(Boolean);
  return <aside ref={panel} aria-label='Book details' className={`relative sticky top-0 flex h-[calc(100vh-72px)] shrink-0 flex-col border-l border-dr-border bg-dr-surface ${open ? "p-3" : "w-14 p-[3px]"}`} style={open ? { width, maxWidth: "calc(100% - 56px)" } : undefined}>
    {open && <div role='separator' aria-label='Resize book details' aria-orientation='vertical' aria-valuemin={260} aria-valuemax={700} aria-valuenow={width} tabIndex={0} onPointerDown={(event) => { if (event.button !== 0) return; drag.current = { x: event.clientX, width: panel.current.getBoundingClientRect().width }; event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); }} onPointerMove={(event) => { if (drag.current) resize(drag.current.width + drag.current.x - event.clientX); }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }} onKeyDown={(event) => { if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) { event.preventDefault(); resize(event.key === "Home" ? 0 : event.key === "End" ? 700 : width + (event.key === "ArrowLeft" ? 10 : -10)); } }} className='group absolute inset-y-0 -left-1 z-10 flex w-2 cursor-col-resize touch-none items-center justify-center hover:bg-dr-accent/20'><span className='h-10 w-0.5 rounded-full bg-dr-border' /></div>}
    <header className={`flex shrink-0 items-center gap-1 ${open ? "mb-3" : "justify-center"}`}>
      {open && <>{section && <button type='button' onClick={() => setSection("")} aria-label='Back to book details' className={iconButton}><ion-icon name='chevron-back-outline' className='text-xl' aria-hidden='true' /></button>}<BookListPicker lists={lists} selectedIds={draft.listIds} disabled={book.reviewRequired} onChange={(listIds) => change({ listIds }, true)} /><div className='min-w-0 flex-1 text-sm font-semibold'>{section && ({ details: "Other details", subjects: "Subjects", links: "Linked content", chapters: "Chapters" })[section]}</div>{!book.reviewRequired && <><CompletionButton kind='book' id={book.id} action showLabel={false} /><button type='button' onClick={onDelete} aria-label='Delete book' className={`${iconButton} hover:text-dr-danger`}><ion-icon name='trash-outline' className='text-xl' aria-hidden='true' /></button></>}</>}
      <button type='button' onClick={() => setOpen(!open)} aria-label={open ? "Collapse book details" : "Expand book details"} aria-expanded={open} className={iconButton}><ion-icon name={open ? "chevron-forward-outline" : "chevron-back-outline"} className='text-xl' aria-hidden='true' /></button>
    </header>
    {open && <div className='min-h-0 flex-1 overflow-y-auto'>
      {(busy || status) && <p role='status' className='mb-3 text-sm text-dr-text-muted'>{busy || status}</p>}{(localError || error) && <p role='alert' className='mb-3 text-sm text-dr-danger'>{localError || error}{error && <button type='button' onClick={editor.save} className='ml-2 underline'>Retry</button>}</p>}
      {book.reviewRequired && <div className='mb-4 space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900'><p>Review the book information and chapter summaries before continuing. Other actions are unavailable until you review this book.</p>{book.reviewWarning && <p>{book.reviewWarning}</p>}<button type='button' onClick={onReview} className='font-semibold underline'>Mark as reviewed</button></div>}
      {!section && <div className='space-y-4'>
        <div className='relative mx-auto w-full max-w-48'><LibraryImage id={draft.coverImageId} alt={`Cover of ${draft.title}`} className='aspect-[2/3] w-full rounded-lg bg-dr-bg shadow-md' />{!book.reviewRequired && <div className='absolute right-2 top-2 flex gap-1'><input ref={file} type='file' accept='image/jpeg,image/png' className='hidden' onChange={(event) => { upload(event.target.files?.[0]); event.target.value = ""; }} /><button type='button' onClick={() => file.current?.click()} disabled={!!busy} aria-label='Upload book cover' title='Upload book cover' className='flex h-9 w-9 items-center justify-center rounded-lg border border-dr-border bg-dr-surface text-dr-accent shadow-sm disabled:opacity-50'><ion-icon name='cloud-upload-outline' className='text-xl' aria-hidden='true' /></button><button type='button' onClick={regenerate} disabled={!!busy || !draft.originalImageId} aria-label='Regenerate book cover' title='Regenerate book cover' className='flex h-9 w-9 items-center justify-center rounded-lg border border-dr-border bg-dr-surface text-dr-accent shadow-sm disabled:opacity-50'><ion-icon name='refresh-outline' className='text-xl' aria-hidden='true' /></button></div>}</div>
        {book.reviewRequired && book.originalImageId && book.originalImageId !== book.coverImageId && <div><h3 className='mb-2 text-sm font-semibold'>Original photo</h3><LibraryImage id={book.originalImageId} alt={`Original photo of ${book.title}`} className='mx-auto max-h-64 w-full max-w-48 rounded-lg bg-dr-bg' /></div>}
        {!book.reviewRequired && <label className='flex items-center justify-center gap-2 text-xs text-dr-text-muted'><input type='checkbox' checked={artistic} onChange={(event) => setArtistic(event.target.checked)} /> Allow artistic AI cover</label>}
        <InlineBookField label='title' value={draft.title} onSave={(title) => change({ title }, true)} disabled={book.reviewRequired} className='text-xl font-bold' />
        <InlineBookField label='author' value={draft.author} onSave={(author) => change({ author }, true)} disabled={book.reviewRequired} className='text-dr-text-muted' />
        <div className='flex flex-wrap gap-2'>{subjects.map((subject) => <span key={subject.id} title={categoryPath(subject, categories)} className='rounded-full border px-2 py-1 text-xs' style={{ borderColor: subject.color }}>{subject.name}</span>)}</div>
        {[["details", "Other details"], ["subjects", "Subjects"], ["links", "Linked content"], ["chapters", "Chapters"]].map(([id, label]) => <button key={id} type='button' disabled={book.reviewRequired && id === "links"} onClick={() => setSection(id)} className='flex w-full items-center justify-between rounded-xl border border-dr-border p-4 text-left font-semibold hover:bg-dr-surface-light disabled:opacity-50'><span>{label}</span><ion-icon name={book.reviewRequired ? "chevron-forward-outline" : "pencil-outline"} aria-hidden='true' /></button>)}
        {!book.reviewRequired && <ContentRating contentType='book' contentId={book.id} label={`Your rating for ${book.title}`} />}
      </div>}
      {section === "details" && <fieldset disabled={book.reviewRequired} className='space-y-4'><LibraryField label='Description'><TextArea minRows={4} maxCharacters={15000} value={draft.description || ""} onChange={(event) => change({ description: event.target.value })} /></LibraryField><LibraryField label='ISBN'><Input maxLength={20} value={draft.isbn || ""} onChange={(event) => change({ isbn: event.target.value })} /></LibraryField><LibraryField label='Publication date' hint='YYYY, YYYY-MM, or YYYY-MM-DD'><Input maxLength={10} value={draft.publicationDate || ""} onChange={(event) => change({ publicationDate: event.target.value })} /></LibraryField><LibraryField label='Location'><Input maxLength={500} value={draft.location || ""} onChange={(event) => change({ location: event.target.value })} /></LibraryField><LibraryField label='Total pages'><Input type='number' min='1' max='1000000' value={draft.totalPages ?? ""} onChange={(event) => change({ totalPages: event.target.value })} /></LibraryField></fieldset>}
      {section === "subjects" && <CategoryTree categories={categories} disabled={book.reviewRequired} selectedIds={draft.categoryIds} onToggle={(id) => change({ categoryIds: draft.categoryIds.includes(id) ? draft.categoryIds.filter((value) => value !== id) : [...draft.categoryIds, id] })} />}
      <div hidden={section !== "links"}>{open && !book.reviewRequired && <ContentLinks kind='book' id={book.id} autoSave />}</div>
      {section === "chapters" && <fieldset disabled={book.reviewRequired} className='space-y-3'><button type='button' disabled={!!busy || chapterSaving} onClick={generateChapters} className='text-sm text-dr-accent disabled:opacity-40'>{draft.chapters.length ? "Regenerate with AI" : "Generate with AI"}</button>{draft.chapters.map((chapter, index) => <div key={index} className='space-y-2 rounded-xl border border-dr-border p-3'><div className='flex justify-between text-sm'><span className='font-semibold'>Chapter {index + 1}</span><button type='button' onClick={() => change({ chapters: draft.chapters.filter((_, i) => i !== index) })} className='text-dr-danger'>Remove</button></div><LibraryField label='Chapter title'><Input maxLength={500} value={chapter.title} onChange={(event) => change({ chapters: draft.chapters.map((item, i) => i === index ? { ...item, title: event.target.value } : item) })} /></LibraryField><LibraryField label='Summary'><TextArea minRows={8} maxCharacters={8000} value={chapter.summary} onChange={(event) => change({ chapters: draft.chapters.map((item, i) => i === index ? { ...item, summary: event.target.value } : item) })} /></LibraryField></div>)}<button type='button' disabled={draft.chapters.length >= 200} onClick={() => change({ chapters: [...draft.chapters, { title: "", summary: "" }] })} className='text-sm text-dr-accent disabled:opacity-40'>Add chapter</button></fieldset>}
    </div>}
  </aside>;
}