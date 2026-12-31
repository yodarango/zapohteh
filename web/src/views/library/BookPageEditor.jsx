/* eslint-disable react/prop-types */
import { useCallback, useEffect, useRef, useState } from "react";
import { Checkbox, Portal } from "@ds";
import { getLayerZIndex } from "@constants";
import { libraryRequest } from "./libraryApi";
import { notifyLinkedCompletion } from "@components/shared/linkedStatus";

const fields = ["title", "author", "description", "isbn", "publicationDate", "shelfId", "shelfSectionId", "coverImageId", "originalImageId", "categoryIds", "listIds"];
export const iconButton = "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-dr-text-muted hover:bg-dr-surface-light hover:text-dr-text disabled:opacity-40";

// The metadata endpoint replaces the entire record, so page edits must share a queue.
export function useBookPageEditor(book, onSaved) {
  const [draft, setDraft] = useState(book);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const draftRef = useRef(book), savedRef = useRef(book), dirty = useRef(new Set());
  const timer = useRef(null), saveAt = useRef(0), inFlight = useRef(false), saveRef = useRef(null), callback = useRef(onSaved), unmounted = useRef(false);
  callback.current = onSaved;
  useEffect(() => {
    if (!book) return;
    savedRef.current = book;
    const next = { ...book };
    dirty.current.forEach((key) => { next[key] = draftRef.current[key]; });
    draftRef.current = next; setDraft(next);
  }, [book]);
  const save = useCallback(async () => {
    clearTimeout(timer.current);
    if (inFlight.current || !dirty.current.size) return { ok: true };
    const snapshot = { ...draftRef.current }, keys = [...dirty.current];
    if (!snapshot.title.trim() || !snapshot.author.trim()) { const message = "Title and author are required."; setError(message); return { ok: false, message }; }
    if (keys.includes("chapters") && snapshot.chapters.some((chapter) => !chapter.title.trim() || !chapter.summary.trim())) { const message = "Enter a title and summary for every chapter before saving."; setError(message); return { ok: false, message }; }
    const currentPage = Number(snapshot.currentPage), totalPages = snapshot.totalPages === "" || snapshot.totalPages == null ? null : Number(snapshot.totalPages);
    const progressChanged = keys.includes("currentPage") || keys.includes("totalPages");
    if (progressChanged && (snapshot.currentPage === "" || !Number.isInteger(currentPage) || currentPage < 0 || currentPage > 1000000 || (totalPages === null && currentPage !== 0) || (totalPages !== null && (!Number.isInteger(totalPages) || totalPages < 1 || totalPages > 1000000 || currentPage > totalPages)))) { const message = "Enter a valid current page and total. Set total pages in Other details."; setError(message); return { ok: false, message }; }
    inFlight.current = true; setStatus("Saving…"); setError("");
    let failed = false;
    try {
      const payload = Object.fromEntries(fields.map((field) => [field, snapshot[field]]));
      if (keys.includes("chapters")) payload.chapters = snapshot.chapters;
      if (progressChanged) payload.progress = { currentPage, totalPages };
      const result = await libraryRequest(`/books/${book.id}`, { method: "PUT", body: JSON.stringify(payload) });
      keys.forEach((key) => { if (draftRef.current[key] === snapshot[key]) dirty.current.delete(key); });
      const updated = { ...savedRef.current, ...payload, coverKind: snapshot.coverKind, ...(result.progress ? { currentPage: result.progress.currentPage, totalPages: result.progress.totalPages, readingStarted: result.progress.started, isRead: result.progress.completed } : {}) };
      delete updated.progress;
      savedRef.current = updated; callback.current(updated);
      if (result.progress) {
        const detail = { ...result.progress, kind: "book" };
        if (result.progress.targets?.length) notifyLinkedCompletion(result.progress.targets, result.progress.completed, detail);
        else window.dispatchEvent(new CustomEvent("asset-completion-saved", { detail }));
      }
      setStatus(dirty.current.size ? "Unsaved changes" : "Saved");
      return { ok: true };
    } catch (err) { failed = true; const message = `${err.message} Changes have not been saved.`; setError(message); setStatus("Unsaved changes"); return { ok: false, message }; }
    finally {
      inFlight.current = false;
      if (dirty.current.size && (!failed || [...dirty.current].some((key) => draftRef.current[key] !== snapshot[key]))) {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => saveRef.current(), unmounted.current ? 0 : Math.max(0, saveAt.current - Date.now()));
      }
    }
  }, [book?.id]);
  saveRef.current = save;
  // Save only reading progress immediately (the progress editor owns its own
  // debounce) and report success/failure so the caller can show feedback.
  const saveProgress = useCallback(async (progress) => {
    if (!book) return { ok: false, message: "Book not loaded" };
    draftRef.current = { ...draftRef.current, ...progress };
    setDraft(draftRef.current);
    Object.keys(progress).forEach((key) => dirty.current.add(key));
    setError("");
    clearTimeout(timer.current);
    return saveRef.current();
  }, [book?.id]);
  const change = useCallback((changes, immediate = false, delay = 3000) => {
    draftRef.current = { ...draftRef.current, ...changes }; setDraft(draftRef.current);
    Object.keys(changes).forEach((key) => dirty.current.add(key));
    setError(""); setStatus("Unsaved changes"); clearTimeout(timer.current);
    const wait = immediate ? 0 : delay;
    saveAt.current = Date.now() + wait;
    timer.current = setTimeout(() => saveRef.current(), wait);
  }, []);
  useEffect(() => {
    unmounted.current = false;
    const dirtyFields = dirty.current;
    return () => { unmounted.current = true; clearTimeout(timer.current); if (dirtyFields.size && !inFlight.current) saveRef.current(); };
  }, []);
  return { draft, change, save, saveProgress, error, status };
}

export function BookListPicker({ lists, selectedIds, onChange, disabled, onOpen, loading = false, modalOnMobile = false, modalLayer = "modal" }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const popup = useRef(null);
  const [isSmall, setIsSmall] = useState(() => window.matchMedia("(max-width: 799px)").matches);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 799px)");
    const change = (event) => setIsSmall(event.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event) => { if (!root.current?.contains(event.target) && !popup.current?.contains(event.target)) setOpen(false); };
    const onKeyDown = (event) => { if (event.key === "Escape") { event.preventDefault(); setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", onKeyDown); };
  }, [open]);

  const selected = lists.find((list) => selectedIds.includes(list.id));
  const modal = modalOnMobile && isSmall;

  const body = <>
    {lists.map((list) => <Checkbox key={list.id} checked={selectedIds.includes(list.id)} onChange={() => onChange(selectedIds.includes(list.id) ? selectedIds.filter((id) => id !== list.id) : [...selectedIds, list.id])} className='flex'><ion-icon name={list.icon} aria-hidden='true' />{list.name}</Checkbox>)}
    {loading && !lists.length ? <p className='text-sm text-dr-text-muted'>Loading lists…</p> : !lists.length && <p className='text-sm text-dr-text-muted'>No lists yet.</p>}
  </>;

  return <div ref={root} className='relative shrink-0'>
    <button ref={trigger} type='button' disabled={disabled} aria-label='Choose book lists' title={selected ? `Lists: ${selected.name}` : "Choose book lists"} aria-expanded={open} onClick={() => { if (!open) onOpen?.(); setOpen(!open); }} className={modal ? 'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-dr-border bg-dr-surface px-3 text-sm font-medium text-dr-text transition-colors hover:border-dr-accent hover:text-dr-accent disabled:opacity-40' : iconButton}>
      <ion-icon name={selected?.icon || "list-outline"} className={modal ? 'text-base' : 'text-xl'} aria-hidden='true' />
      {modal && <span className='max-w-[9rem] truncate'>{selectedIds.length > 1 ? `Lists (${selectedIds.length})` : selected ? selected.name : "Lists"}</span>}
    </button>
    {open && (modal ? (
      <Portal>
        <div className='fixed inset-0 flex justify-center overflow-y-auto bg-dr-accent/40 p-4' style={{ zIndex: getLayerZIndex(modalLayer) }} onClick={() => setOpen(false)}>
          <div ref={popup} role='dialog' aria-modal='true' aria-label='Choose book lists' className='my-8 h-fit w-full max-w-md rounded-2xl border border-dr-border bg-dr-surface p-6 shadow-lg' onClick={(event) => event.stopPropagation()}>
            <div className='mb-4 flex items-center justify-between gap-3'>
              <h3 className='text-lg font-bold text-dr-text'>Lists</h3>
              <button type='button' onClick={() => setOpen(false)} aria-label='Close' className='flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-dr-text-muted transition-colors hover:bg-dr-surface-light hover:text-dr-text'>
                <ion-icon name='close-outline' className='text-xl' aria-hidden='true' />
              </button>
            </div>
            <div className='space-y-2'>{body}</div>
          </div>
        </div>
      </Portal>
    ) : (
      <div ref={popup} className='absolute left-0 top-full w-56 space-y-2 rounded-xl border border-dr-border bg-dr-surface p-3 shadow-lg' style={{ zIndex: getLayerZIndex("overlay") }}>
        <p className='text-sm font-semibold'>Lists</p>
        {body}
      </div>
    ))}
  </div>;
}

export function InlineBookField({ label, value, onSave, disabled, className = "" }) {
  const [editing, setEditing] = useState(false);
  const editable = useRef(null);
  useEffect(() => { if (editing && editable.current) editable.current.focus(); }, [editing]);
  const commit = () => { const next = editable.current?.textContent?.trim() || ""; if (!next || next.length > 500) return; onSave(next); setEditing(false); };
  const startEdit = () => { if (disabled || editing) return; setEditing(true); };
  return (
    <div className='flex min-w-0 items-start gap-1'>
      <div
        key={editing ? "edit" : "view"}
        ref={editable}
        role={editing ? "textbox" : disabled ? undefined : "button"}
        tabIndex={disabled ? -1 : 0}
        aria-label={editing ? label : disabled ? undefined : `Edit ${label}`}
        aria-multiline={editing ? "false" : undefined}
        contentEditable={editing}
        suppressContentEditableWarning
        onClick={startEdit}
        onKeyDown={(event) => {
          if (!editing && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); startEdit(); }
          else if (editing && event.key === "Enter") { event.preventDefault(); commit(); }
          else if (editing && event.key === "Escape") setEditing(false);
        }}
        title={disabled ? undefined : `Edit ${label}`}
        className={`${className} min-w-0 break-words ${editing ? "rounded outline outline-1 outline-dr-accent" : disabled ? "" : "cursor-text rounded hover:bg-dr-surface-light focus-visible:outline-2 focus-visible:outline-dr-accent"}`}
      >
        {value}
      </div>
      {!disabled && editing && (
        <>
          <button type='button' onClick={commit} aria-label={`Save ${label}`} className={`${iconButton} text-green-600`}><ion-icon name='checkmark-outline' className='text-xl' aria-hidden='true' /></button>
          <button type='button' onClick={() => setEditing(false)} aria-label={`Cancel editing ${label}`} className={iconButton}><ion-icon name='close-outline' className='text-xl' aria-hidden='true' /></button>
        </>
      )}
    </div>
  );
}