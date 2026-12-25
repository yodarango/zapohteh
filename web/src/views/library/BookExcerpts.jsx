/* eslint-disable react/prop-types */
import { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Button, ConfirmationModal, Select } from "@ds";
import { API_GET_HIGHLIGHTS } from "@constants";
import { authHeaders } from "@utils";
import { noteColorStyle } from "../../utils/noteColor";
import { LibraryField, libraryControl } from "./LibraryDialog";
import { libraryRequest } from "./libraryApi";
import { prepareBookCover } from "./prepareBookCover";
import { GardenNoteInput } from "../../components/GardenNoteInput";
import { GardenText } from "../../components/GardenText";
import { GardenBacklinks } from "../../components/GardenBacklinks";
import { NotePhotoButton } from "../../components/NotePhotoButton";

export function BookExcerpts({ bookId, entryMode, setEntryMode, ref, searchExcerptId }) {
  const [excerpts, setExcerpts] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [content, setContent] = useState("");
  const [pageReference, setPageReference] = useState("");
  const [photoPreview, setPhotoPreview] = useState("");
  const [photoReading, setPhotoReading] = useState(false);
  const [highlightId, setHighlightId] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [highlights, setHighlights] = useState([]);
  const [highlightError, setHighlightError] = useState("");
  const [highlightsLoading, setHighlightsLoading] = useState(true);
  const input = useRef(null);
  const imageToTextRequest = useRef(null);
  const listRef = useRef(null);
  const path = `/books/${bookId}/excerpts`;

  const load = useCallback(async (signal) => {
    setLoading(true);
    setLoadError("");
    try {
      setExcerpts(await libraryRequest(path, { signal }));
    } catch (err) {
      if (err.name !== "AbortError") setLoadError(err.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => { controller.abort(); imageToTextRequest.current?.abort(); };
  }, [load]);
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch(API_GET_HIGHLIGHTS, { headers: authHeaders(), signal: controller.signal });
        const result = await response.json();
        if (!response.ok || !result.success || !Array.isArray(result.data)) throw new Error(result.errors || "Could not load highlight categories");
        setHighlights(result.data);
        setHighlightError("");
      } catch (err) { if (err.name !== "AbortError") setHighlightError(err.message || "Could not load highlight categories"); }
      finally { if (!controller.signal.aborted) setHighlightsLoading(false); }
    })();
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!searchExcerptId) return;
    setSearch("");
  }, [searchExcerptId]);
  useEffect(() => {
    if (!searchExcerptId || loading || search) return;
    [...(listRef.current?.querySelectorAll('[data-excerpt-id]') || [])].find((item) => item.dataset.excerptId === String(searchExcerptId))?.scrollIntoView({ block: "center" });
  }, [searchExcerptId, loading, search, excerpts]);

  // Revoke the preview object URL whenever it is replaced or the panel unmounts.
  useEffect(() => () => { if (photoPreview) URL.revokeObjectURL(photoPreview); }, [photoPreview]);
  const clearPhoto = () => {
    setPhotoPreview("");
    setPhotoReading(false);
  };

  const reset = () => {
    setEditing(null);
    setContent("");
    setPageReference("");
    clearPhoto();
    setHighlightId("");
    setIsPrivate(false);
    setError("");
    setEntryMode("");
  };
  const save = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(!editing ? "Proofreading and saving excerpt…" : "Saving excerpt…");
    setError("");
    const previous = editing ? excerpts.find((item) => item.id === editing) : null;
    if (previous) {
      const selectedHighlight = highlights.find((item) => String(item.id) === highlightId);
      setExcerpts((current) => current.map((item) => item.id === editing ? { ...item, content, pageReference, isPrivate, ...(!highlightError && !highlightsLoading && { highlightId: selectedHighlight?.id || null, highlightColor: selectedHighlight?.color || "" }) } : item));
    }
    try {
      const body = JSON.stringify({ content, pageReference, isPrivate, ...(!highlightError && !highlightsLoading && { highlightId: Number(highlightId || 0) }) });
      await libraryRequest(`${path}${editing ? `/${editing}` : ""}`, { method: editing ? "PUT" : "POST", body });
      reset();
      if (!previous) await load();
    } catch (err) {
      if (previous) {
        setExcerpts((current) => current.map((item) => item.id === previous.id ? previous : item));
      }
      setError(err.message);
    } finally {
      setBusy("");
    }
  };
  const remove = async () => {
    if (busy || !deleting) return;
    const item = deleting;
    setBusy("Deleting excerpt…");
    setError("");
    try {
      await libraryRequest(`${path}/${item.id}`, { method: "DELETE" });
      if (editing === item.id) reset();
      setDeleting(null);
      await load();
    } catch (err) {
      setDeleting(null);
      setError(err.message);
    } finally {
      setBusy("");
    }
  };
  const togglePrivate = async (item) => {
    if (busy) return;
    const next = !item.isPrivate;
    setBusy("Updating privacy…");
    setError("");
    setExcerpts((current) => current.map((excerpt) => excerpt.id === item.id ? { ...excerpt, isPrivate: next } : excerpt));
    try {
      await libraryRequest(`${path}/${item.id}`, {
        method: "PUT",
        body: JSON.stringify({
          content: item.content,
          pageReference: item.pageReference ?? "",
          ...(item.highlightId != null ? { highlightId: item.highlightId } : {}),
          isPrivate: next,
        }),
      });
    } catch (err) {
      setExcerpts((current) => current.map((excerpt) => excerpt.id === item.id ? item : excerpt));
      setError(err.message);
    } finally {
      setBusy("");
    }
  };
  const extract = async (file) => {
    if (!file || busy) return;
    if (!["image/jpeg", "image/png"].includes(file.type) || !file.size) {
      setError("Choose a nonempty JPEG or PNG photograph. Export HEIC photos as JPEG first.");
      return;
    }
    if (content.trim() && !window.confirm("Replace the current draft with text from this photo?")) return;
    const controller = new AbortController();
    imageToTextRequest.current = controller;
    setPhotoPreview(URL.createObjectURL(file));
    setPhotoReading(true);
    setBusy("Preparing photo…");
    setError("");
    try {
      const prepared = await prepareBookCover(file, { signal: controller.signal });
      setBusy("Reading photo with AI…");
      const body = new FormData();
      body.append("file", prepared);
      const result = await libraryRequest(`${path}/image-to-text`, { method: "POST", body, signal: controller.signal });
      setContent(result.text);
      setPageReference(result.pageReference ?? "");
      clearPhoto();
      setEntryMode("manual");
    } catch (err) {
      if (err.name !== "AbortError") setError(err.message);
    } finally {
      if (!controller.signal.aborted) {
        imageToTextRequest.current = null;
        setBusy("");
        setPhotoReading(false);
      }
    }
  };
  const startManual = (item = null) => {
    if (busy || (entryMode && (content.trim() || pageReference.trim() || photoPreview || highlightId) && !window.confirm("Discard your current excerpt draft?"))) return;
    setEditing(item?.id ?? null);
    setContent(item?.content ?? "");
    setPageReference(item?.pageReference ?? "");
    setHighlightId(item?.highlightId ? String(item.highlightId) : "");
    setIsPrivate(!!item?.isPrivate);
    clearPhoto();
    setError("");
    setEntryMode("manual");
  };
  useImperativeHandle(ref, () => ({
    startEntry(mode) {
      if (entryMode === mode) {
        if (busy || ((content.trim() || pageReference.trim() || photoPreview || highlightId) && !window.confirm("Discard your current excerpt draft?"))) return;
        reset();
        return;
      }
      if (mode === "manual") {
        startManual();
        return;
      }
      if (busy || (entryMode && (content.trim() || pageReference.trim() || photoPreview || highlightId) && !window.confirm("Discard your current excerpt draft?"))) return;
      reset();
      setEntryMode("automatic");
      input.current?.click();
    },
  }));

  const query = search.trim().toLocaleLowerCase();
  const filteredExcerpts = excerpts.filter((item) => item.content.toLocaleLowerCase().includes(query));
  const saving = busy === "Saving excerpt…" || busy === "Proofreading and saving excerpt…";

  return <section aria-label='Excerpts' className='space-y-5'>
    <input type='search' aria-label='Search quotes' placeholder='Search quotes…' value={search} onChange={(event) => setSearch(event.target.value)} className={libraryControl} />
    <input ref={input} type='file' accept='image/jpeg,image/png' className='sr-only' aria-label='Upload excerpt photo' disabled={!!busy} onChange={(event) => { extract(event.target.files?.[0]); event.target.value = ""; }} />

    {entryMode ? (
      <div className='space-y-4 rounded-xl border border-dr-border bg-dr-surface p-4'>
        <div className='flex items-center justify-between gap-3'>
          <h3 className='font-semibold'>{entryMode === "automatic" ? "Automatic entry" : editing ? "Edit excerpt" : "Manual entry"}</h3>
          <button type='button' onClick={reset} disabled={!!busy} className='text-sm font-medium text-dr-accent disabled:opacity-50'>{editing ? "Cancel edit" : "Close"}</button>
        </div>

        {entryMode === "automatic" ? (
          <div className='space-y-3'>
            {busy && <p role='status' className='text-sm text-dr-text-muted'>{busy}</p>}
            <div className='flex flex-wrap items-center gap-2'>
              {photoPreview && (
                <div className='relative h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-dr-border bg-dr-surface'>
                  <img src={photoPreview} alt='Excerpt photo' className={`h-full w-full object-cover ${photoReading ? "animate-pulse" : ""}`} />
                  {photoReading && (
                    <span className='absolute inset-0 flex items-center justify-center bg-black/40' aria-hidden='true'>
                      <ion-icon name='sync-outline' className='animate-spin text-xl text-white' />
                    </span>
                  )}
                  <button type='button' disabled={!!busy} onClick={clearPhoto} aria-label='Remove photo' title='Remove photo' className='absolute right-0 top-0 flex h-6 w-6 items-center justify-center rounded-bl-lg bg-black/50 text-white hover:bg-dr-danger disabled:opacity-50'>
                    <ion-icon name='close-outline' className='text-sm' aria-hidden='true' />
                  </button>
                </div>
              )}
              <button type='button' disabled={!!busy} onClick={() => input.current?.click()} title='Add excerpt from photo' className='flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-dr-border bg-dr-bg text-dr-text-muted transition-colors hover:border-dr-accent hover:text-dr-accent disabled:opacity-50'>
                <ion-icon name='camera-outline' className='text-2xl' aria-hidden='true' />
                <span className='px-1 text-center text-[10px] leading-tight'>Add from photo</span>
              </button>
            </div>
            <p className='text-xs text-dr-text-muted'>AI reads the highlighted text and page number from the photo. The photo is used only for reading and is not saved.</p>
          </div>
        ) : (
          <form onSubmit={save} className='space-y-4'>
            <LibraryField label='Quote'><textarea required maxLength={10000} rows={5} value={content} onChange={(event) => setContent(event.target.value)} disabled={!!busy} className={libraryControl} /></LibraryField>
            {!editing && <p className='text-xs text-dr-text-muted'>When you save, the quote text is sent to OpenAI for corrections to grammar, structure, and clarity. Review the saved quote for accuracy; you can edit it afterward.</p>}
            <LibraryField label='Page or location (optional)'><input maxLength={100} value={pageReference} onChange={(event) => setPageReference(event.target.value)} disabled={!!busy} placeholder='e.g. page 42' className={libraryControl} /></LibraryField>
            <Select label='Highlight category (optional)' value={highlightId} onChange={setHighlightId} disabled={!!busy || !!highlightError || highlightsLoading} options={[{ value: "", label: highlightsLoading ? "Loading highlight categories…" : "No highlight category" }, ...highlights.map((item) => ({ value: String(item.id), label: item.label, color: item.color }))]} />
            {highlightError && <p role='alert' className='text-sm text-dr-danger'>{highlightError}. Reopen this page to try again.</p>}
            {busy && <p role='status' className='text-sm text-dr-text-muted'>{busy}</p>}
            {error && <p role='alert' className='text-sm text-dr-danger'>{error}</p>}
            <div className='flex flex-wrap items-center gap-2'>
              <button
                type='button'
                onClick={() => setIsPrivate((value) => !value)}
                disabled={!!busy}
                aria-label={isPrivate ? "Make excerpt public" : "Make excerpt private"}
                aria-pressed={isPrivate}
                title={isPrivate ? "Private" : "Public"}
                className='flex h-9 w-9 items-center justify-center rounded-lg border border-dr-border text-dr-accent disabled:opacity-50'
              >
                <ion-icon name={isPrivate ? "lock-closed-outline" : "lock-open-outline"} className='text-lg' />
              </button>
              <Button primary type='submit' disabled={!!busy || !content.trim()} isLoading={saving} loadingColor='white' aria-busy={saving} aria-label={saving ? busy : undefined} className='min-w-28'>{editing ? "Save changes" : "Save excerpt"}</Button>
              {editing && <Button secondary type='button' disabled={!!busy} onClick={reset}>Cancel edit</Button>}
            </div>
          </form>
        )}
        {entryMode === "automatic" && error && <p role='alert' className='text-sm text-dr-danger'>{error}</p>}
      </div>
    ) : null}

    {error && !entryMode && <p role='alert' className='text-sm text-dr-danger'>{error}</p>}
    {loading ? <p role='status' className='text-sm text-dr-text-muted'>Loading excerpts…</p> : loadError ? <p role='alert' className='text-sm text-dr-danger'>{loadError} <button type='button' onClick={() => load()} className='underline'>Retry</button></p> : filteredExcerpts.length ? <ol ref={listRef} className='grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3'>
      {filteredExcerpts.map((item) => <ExcerptCard key={item.id} item={item} path={path} selected={String(item.id) === String(searchExcerptId)} busy={!!busy} onEdit={() => startManual(item)} onDelete={() => setDeleting(item)} onTogglePrivate={togglePrivate} onCommentSaved={(comment) => setExcerpts((current) => current.map((excerpt) => excerpt.id === item.id ? { ...excerpt, comment } : excerpt))} />)}
    </ol> : <p role='status' className='rounded-xl border border-dashed border-dr-border p-5 text-sm text-dr-text-muted'>{excerpts.length ? "No quotes match your search." : "No excerpts yet."}</p>}
    <ConfirmationModal open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} title='Delete excerpt?' message='Are you sure you want to delete this excerpt? This cannot be undone.' confirmText='Delete' confirmVariant='danger' isLoading={busy === "Deleting excerpt…"} />
  </section>;
}

function ExcerptCard({ item, path, selected, busy, onEdit, onDelete, onTogglePrivate, onCommentSaved }) {
  const [editingComment, setEditingComment] = useState(false);
  const [comment, setComment] = useState(item.comment || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const colorStyle = noteColorStyle(item.highlightColor);

  const saveComment = async () => {
    if (saving) return;
    if (comment === (item.comment || "")) { setEditingComment(false); return; }
    const previous = item.comment || "";
    const next = comment;
    setSaving(true); setError("");
    onCommentSaved(next);
    setEditingComment(false);
    try {
      await libraryRequest(`${path}/${item.id}/comment`, { method: "PUT", body: JSON.stringify({ comment: next }) });
    } catch (err) { onCommentSaved(previous); setComment(previous); setError(err.message); }
    finally { setSaving(false); }
  };

  return <li data-excerpt-id={item.id} style={colorStyle} className={`flex min-w-0 flex-col rounded-xl border border-amber-200 bg-amber-50 text-slate-800 shadow-sm ${selected ? "ring-2 ring-dr-accent" : ""}`}>
    <header className='flex min-h-12 items-center gap-2 border-b border-current/20 px-3 py-2'>
      <span className='min-w-0 flex-1 break-words text-xs font-semibold'>{item.pageReference || "Excerpt"}</span>
      <button type='button' disabled={busy || saving || editingComment} onClick={() => onTogglePrivate(item)} aria-label={item.isPrivate ? "Make excerpt public" : "Make excerpt private"} aria-pressed={!!item.isPrivate} title={item.isPrivate ? "Private" : "Public"} className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-inherit transition-colors hover:bg-black/10 disabled:opacity-40'><ion-icon name={item.isPrivate ? "lock-closed-outline" : "lock-open-outline"} className='text-lg' aria-hidden='true' /></button>
      <button type='button' disabled={busy || saving || editingComment} onClick={onEdit} aria-label='Edit excerpt' title='Edit excerpt' className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-inherit transition-colors hover:bg-black/10 disabled:opacity-40'><ion-icon name='create-outline' className='text-lg' aria-hidden='true' /></button>
      <button type='button' disabled={busy || saving || editingComment} onClick={onDelete} aria-label='Delete excerpt' title='Delete excerpt' className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-inherit transition-colors hover:bg-black/10 disabled:opacity-40'><ion-icon name='trash-outline' className='text-lg' aria-hidden='true' /></button>
    </header>
    <blockquote className='research-content min-w-0 flex-1 break-words p-4 text-sm leading-6'><GardenText text={item.content} owner markdown breaks /></blockquote>
    <footer className='border-t border-current/20 px-3 py-2'>
      {editingComment ? <div className='space-y-2'>
        <div className='flex items-center justify-end'>
          <NotePhotoButton onText={setComment} disabled={saving} className='flex items-center gap-1.5 text-xs font-medium text-inherit disabled:opacity-50' label='Add from photo' queueKey={`excerpt-comment-photo-${path}`} />
        </div>
        <GardenNoteInput autoFocus aria-label='Excerpt comment' maxLength={10000} rows={2} disabled={saving} value={comment} onChange={setComment} placeholder='Add a comment…' className='w-full resize-y border-0 bg-transparent p-0 text-sm italic text-inherit opacity-70 outline-none focus:ring-0' />
        {error && <p role='alert' className='text-sm font-medium'>{error}</p>}
        <div className='flex justify-end gap-3 text-xs font-semibold'><button type='button' disabled={saving} onClick={() => { setComment(item.comment || ""); setError(""); setEditingComment(false); }}>Cancel</button><button type='button' disabled={saving} onClick={saveComment}>{saving ? "Saving…" : "Save"}</button></div>
      </div> : <div className='flex items-end gap-2'>
        {comment && <div className='research-content min-w-0 flex-1 break-words text-sm italic opacity-70'><GardenText text={comment} owner markdown breaks /></div>}
        <button type='button' disabled={busy || saving} onClick={() => setEditingComment(true)} aria-label={comment ? "Edit excerpt comment" : "Add excerpt comment"} title={comment ? "Edit comment" : "Add comment"} className='ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-inherit hover:bg-black/10 disabled:opacity-40'><ion-icon name={comment ? "create-outline" : "add-outline"} className='text-lg' aria-hidden='true' /></button>
      </div>}
      {!editingComment && error && <p role='alert' className='text-sm font-medium'>{error}</p>}
      <GardenBacklinks type='book_excerpt' nativeId={item.id} />
    </footer>
  </li>;
}