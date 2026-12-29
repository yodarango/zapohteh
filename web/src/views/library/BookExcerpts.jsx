/* eslint-disable react/prop-types */
import { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Autocomplete, ConfirmationModal } from "@ds";
import { API_GET_HIGHLIGHTS } from "@constants";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";
import { noteColorStyle } from "../../utils/noteColor";
import { libraryControl } from "./LibraryDialog";
import { libraryRequest } from "./libraryApi";
import { prepareBookCover } from "./prepareBookCover";
import { GardenNoteInput } from "../../components/GardenNoteInput";
import { GardenText } from "../../components/GardenText";
import { GardenBacklinks } from "../../components/GardenBacklinks";
import { NotePhotoButton } from "../../components/NotePhotoButton";

export function BookExcerpts({ bookId, entryMode, setEntryMode, ref, searchExcerptId }) {
  const { showToast } = useAppContext();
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

  const clearPhoto = () => {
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
  const save = async () => {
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
      showToast({ type: "success", message: editing ? "Excerpt updated" : "Excerpt saved" });
      reset();
      if (!previous) await load();
    } catch (err) {
      if (previous) {
        setExcerpts((current) => current.map((item) => item.id === previous.id ? previous : item));
      }
      setError(err.message);
      showToast({ type: "danger", message: err.message || "Could not save excerpt" });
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
      showToast({ type: "success", message: "Excerpt deleted" });
      if (editing === item.id) reset();
      setDeleting(null);
      await load();
    } catch (err) {
      setDeleting(null);
      setError(err.message);
      showToast({ type: "danger", message: err.message || "Could not delete excerpt" });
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
      showToast({ type: "success", message: next ? "Excerpt made private" : "Excerpt made public" });
    } catch (err) {
      setExcerpts((current) => current.map((excerpt) => excerpt.id === item.id ? item : excerpt));
      setError(err.message);
      showToast({ type: "danger", message: err.message || "Could not update excerpt privacy" });
    } finally {
      setBusy("");
    }
  };
  const extract = async (file) => {
    if (!file || busy) return;
    if (!["image/jpeg", "image/png"].includes(file.type) || !file.size) {
      const message = "Choose a nonempty JPEG or PNG photograph. Export HEIC photos as JPEG first.";
      setError(message);
      showToast({ type: "danger", message });
      return;
    }
    const controller = new AbortController();
    imageToTextRequest.current = controller;
    setPhotoReading(true);
    setBusy("Preparing photo…");
    setError("");
    try {
      const prepared = await prepareBookCover(file, { signal: controller.signal });
      setBusy("Reading photo with AI…");
      const body = new FormData();
      body.append("file", prepared);
      const result = await libraryRequest(`${path}/image-to-text`, { method: "POST", body, signal: controller.signal });
      setBusy("Saving excerpt…");
      await libraryRequest(path, {
        method: "POST",
        body: JSON.stringify({ content: result.text, pageReference: result.pageReference ?? "", isPrivate: false, highlightId: 0 }),
      });
      showToast({ type: "success", message: "Excerpt added from photo" });
      await load();
    } catch (err) {
      if (err.name !== "AbortError") {
        setError(err.message);
        showToast({ type: "danger", message: err.message || "Could not add excerpt from photo" });
      }
    } finally {
      if (!controller.signal.aborted) {
        imageToTextRequest.current = null;
        setBusy("");
        setPhotoReading(false);
      }
    }
  };
  const startManual = (item = null) => {
    if (busy || (entryMode && (content.trim() || pageReference.trim() || photoReading || highlightId) && !window.confirm("Discard your current excerpt draft?"))) return;
    setEditing(item?.id ?? null);
    setContent(item?.content ?? "");
    setPageReference(item?.pageReference ?? "");
    setHighlightId(item?.highlightId ? String(item.highlightId) : "");
    setIsPrivate(!!item?.isPrivate);
    clearPhoto();
    setError("");
    setEntryMode("manual");
  };
  const startEntry = (mode) => {
    if (mode === "manual") {
      if (entryMode === "manual") {
        if (busy || ((content.trim() || pageReference.trim() || photoReading || highlightId) && !window.confirm("Discard your current excerpt draft?"))) return;
        reset();
        return;
      }
      startManual();
      return;
    }
    if (busy || photoReading) return;
    input.current?.click();
  };
  useImperativeHandle(ref, () => ({ startEntry }));

  const query = search.trim().toLocaleLowerCase();
  const filteredExcerpts = excerpts.filter((item) => item.content.toLocaleLowerCase().includes(query));
  const isNewEntry = entryMode === "manual" && editing === null;
  const draft = { content, pageReference, highlightId, isPrivate };
  const changeDraft = (field, value) => {
    if (field === "content") setContent(value);
    else if (field === "pageReference") setPageReference(value);
    else if (field === "highlightId") setHighlightId(value);
    else if (field === "isPrivate") setIsPrivate(value);
  };
  const entryButtonClass = (mode) =>
    `inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg disabled:opacity-40 ${
      entryMode === mode
        ? "bg-dr-accent-light text-dr-accent"
        : "text-dr-text-muted hover:bg-dr-surface-light hover:text-dr-text"
    }`;

  return <section aria-label='Excerpts' className='space-y-5'>
    <div className='flex items-center gap-2'>
      <input type='search' aria-label='Search quotes' placeholder='Search quotes…' value={search} onChange={(event) => setSearch(event.target.value)} className={libraryControl} />
      <div className='flex shrink-0 items-center'>
        <button type='button' disabled={!!busy} onClick={() => startEntry("manual")} aria-label='Add excerpt manually' title='Add excerpt manually' aria-pressed={entryMode === "manual"} className={entryButtonClass("manual")}>
          <ion-icon name='document-text-outline' className='text-xl' aria-hidden='true' />
        </button>
        <button type='button' disabled={!!busy || photoReading} onClick={() => startEntry("automatic")} aria-label='Add excerpt from photo' title='Add excerpt from photo' aria-busy={photoReading} className={entryButtonClass("automatic")}>
          <ion-icon name={photoReading ? 'sync-outline' : 'camera-outline'} className={`text-xl ${photoReading ? 'animate-spin' : ''}`} aria-hidden='true' />
        </button>
      </div>
    </div>
    <input ref={input} type='file' accept='image/jpeg,image/png' className='sr-only' aria-label='Upload excerpt photo' disabled={!!busy} onChange={(event) => { extract(event.target.files?.[0]); event.target.value = ""; }} />

    {error && !entryMode && <p role='alert' className='text-sm text-dr-danger'>{error}</p>}
    {loading ? <p role='status' className='text-sm text-dr-text-muted'>Loading excerpts…</p> : loadError ? <p role='alert' className='text-sm text-dr-danger'>{loadError} <button type='button' onClick={() => load()} className='underline'>Retry</button></p> : (filteredExcerpts.length || isNewEntry) ? <ol ref={listRef} className='grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3'>
      {isNewEntry && <ExcerptCard item={{ id: null, content: "", pageReference: "", highlightId: null, isPrivate: false, highlightColor: "" }} path={path} busy={!!busy} editable draft={draft} highlights={highlights} highlightsLoading={highlightsLoading} highlightError={highlightError} onChange={changeDraft} onSave={save} onCancel={reset} entryError={error} />}
      {filteredExcerpts.map((item) => <ExcerptCard key={item.id} item={item} path={path} selected={String(item.id) === String(searchExcerptId)} busy={!!busy} editable={editing === item.id} draft={draft} highlights={highlights} highlightsLoading={highlightsLoading} highlightError={highlightError} onChange={changeDraft} onSave={save} onCancel={reset} entryError={error} onEdit={() => startManual(item)} onDelete={() => setDeleting(item)} onTogglePrivate={togglePrivate} onCommentSaved={(comment) => setExcerpts((current) => current.map((excerpt) => excerpt.id === item.id ? { ...excerpt, comment } : excerpt))} />)}
    </ol> : <p role='status' className='rounded-xl border border-dashed border-dr-border p-5 text-sm text-dr-text-muted'>{excerpts.length ? "No quotes match your search." : "No excerpts yet."}</p>}
    <ConfirmationModal open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} title='Delete excerpt?' message='Are you sure you want to delete this excerpt? This cannot be undone.' confirmText='Delete' confirmVariant='danger' isLoading={busy === "Deleting excerpt…"} />
  </section>;
}

function ExcerptCard({ item, path, selected, busy, editable = false, draft, highlights = [], highlightsLoading, highlightError, onChange, onSave, onCancel, entryError, onEdit, onDelete, onTogglePrivate, onCommentSaved }) {
  const { showToast } = useAppContext();
  const [editingComment, setEditingComment] = useState(false);
  const [comment, setComment] = useState(item.comment || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const copyTimer = useRef(null);
  const colorStyle = noteColorStyle(item.highlightColor);

  useEffect(() => () => clearTimeout(copyTimer.current), []);
  const copyBody = async () => {
    try {
      await navigator.clipboard.writeText(item.content || "");
      clearTimeout(copyTimer.current);
      setCopied(true);
      copyTimer.current = setTimeout(() => setCopied(false), 3000);
    } catch {
      showToast({ type: "danger", message: "Could not copy excerpt to clipboard" });
    }
  };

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
      showToast({ type: "success", message: "Comment saved" });
    } catch (err) {
      onCommentSaved(previous); setComment(previous); setError(err.message);
      showToast({ type: "danger", message: err.message || "Could not save comment" });
    }
    finally { setSaving(false); }
  };

  if (editable) {
    return <li data-excerpt-id={item.id} style={colorStyle} className='flex min-w-0 flex-col rounded-xl border border-amber-200 bg-amber-50 text-slate-800 shadow-sm'>
      <header className='flex min-h-12 items-center gap-2 border-b border-current/20 px-3 py-2'>
        <input aria-label='Page or location' value={draft.pageReference} onChange={(event) => onChange("pageReference", event.target.value)} maxLength={100} placeholder='e.g. page 42' className='min-w-0 flex-1 break-words bg-transparent text-xs font-semibold text-inherit outline-none focus:outline-none focus:ring-0' />
        <button type='button' disabled={busy || !draft.content.trim()} onClick={onSave} aria-label='Save excerpt' title='Save' className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-inherit transition-colors hover:bg-black/10 disabled:opacity-40'><ion-icon name='checkmark-outline' className='text-lg' aria-hidden='true' /></button>
        <button type='button' disabled={busy} onClick={onCancel} aria-label='Cancel' title='Cancel' className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-inherit transition-colors hover:bg-black/10 disabled:opacity-40'><ion-icon name='close-outline' className='text-lg' aria-hidden='true' /></button>
      </header>
      <div className='min-w-0 flex-1 space-y-3 p-4'>
        <textarea aria-label='Quote' required maxLength={10000} rows={4} value={draft.content} onChange={(event) => onChange("content", event.target.value)} placeholder='Quote…' className='w-full resize-none bg-transparent p-0 text-sm leading-6 text-inherit outline-none focus:outline-none focus:ring-0' />
        <Autocomplete
          label='Highlight category (optional)'
          value={draft.highlightId}
          onChange={(value) => onChange("highlightId", value)}
          disabled={!!busy || !!highlightError || highlightsLoading}
          placeholder={highlightsLoading ? "Loading highlight categories…" : "Search highlight category…"}
          options={[
            { value: "", label: "No highlight category" },
            ...highlights.map((highlight) => ({ value: String(highlight.id), label: highlight.label, color: highlight.color })),
          ]}
        />
        {highlightError && <p role='alert' className='text-sm text-dr-danger'>{highlightError}. Reopen this page to try again.</p>}
        {entryError && <p role='alert' className='text-sm text-dr-danger'>{entryError}</p>}
        <button type='button' disabled={busy} onClick={() => onChange("isPrivate", !draft.isPrivate)} aria-label={draft.isPrivate ? "Make excerpt public" : "Make excerpt private"} aria-pressed={!!draft.isPrivate} title={draft.isPrivate ? "Private" : "Public"} className='flex h-8 w-8 items-center justify-center rounded-lg text-inherit transition-colors hover:bg-black/10 disabled:opacity-40'><ion-icon name={draft.isPrivate ? "lock-closed-outline" : "lock-open-outline"} className='text-lg' aria-hidden='true' /></button>
      </div>
    </li>;
  }

  return <li data-excerpt-id={item.id} style={colorStyle} className={`flex min-w-0 flex-col rounded-xl border border-amber-200 bg-amber-50 text-slate-800 shadow-sm ${selected ? "ring-2 ring-dr-accent" : ""}`}>
    <header className='flex min-h-12 items-center gap-2 border-b border-current/20 px-3 py-2'>
      <span className='min-w-0 flex-1 break-words text-xs font-semibold'>{item.pageReference || "Excerpt"}</span>
      <button type='button' onClick={copyBody} aria-label={copied ? "Excerpt copied" : "Copy excerpt"} title={copied ? "Copied" : "Copy excerpt"} className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-inherit transition-colors hover:bg-black/10'><ion-icon name={copied ? "checkmark-outline" : "copy-outline"} className='text-lg' aria-hidden='true' /></button>
      <button type='button' disabled={busy || saving || editingComment} onClick={() => onTogglePrivate(item)} aria-label={item.isPrivate ? "Make excerpt public" : "Make excerpt private"} aria-pressed={!!item.isPrivate} title={item.isPrivate ? "Private" : "Public"} className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-inherit transition-colors hover:bg-black/10 disabled:opacity-40'><ion-icon name={item.isPrivate ? "lock-closed-outline" : "lock-open-outline"} className='text-lg' aria-hidden='true' /></button>
      <button type='button' disabled={busy || saving || editingComment} onClick={onEdit} aria-label='Edit excerpt' title='Edit excerpt' className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-inherit transition-colors hover:bg-black/10 disabled:opacity-40'><ion-icon name='create-outline' className='text-lg' aria-hidden='true' /></button>
      <button type='button' disabled={busy || saving || editingComment} onClick={onDelete} aria-label='Delete excerpt' title='Delete excerpt' className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-inherit transition-colors hover:bg-black/10 disabled:opacity-40'><ion-icon name='trash-outline' className='text-lg' aria-hidden='true' /></button>
    </header>
    <div className='relative min-w-0 flex-1'>
      <blockquote className={`research-content min-w-0 break-words p-4 pb-9 text-sm leading-6 ${expanded ? "" : "line-clamp-5"}`}><GardenText text={item.content} owner markdown breaks /></blockquote>
      <button type='button' onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} aria-label={expanded ? "Close footnotes" : "Open footnotes"} title={expanded ? "Close" : "Open"} className='absolute bottom-1.5 left-2 flex h-6 w-6 items-center justify-center rounded-full text-inherit opacity-60 transition-opacity hover:opacity-100'><ion-icon name={expanded ? "chevron-up-outline" : "chevron-down-outline"} className='text-base' aria-hidden='true' /></button>
    </div>
    {expanded && <footer className='border-t border-current/20 px-3 py-2'>
      {editingComment ? <div className='space-y-2'>
        <div className='flex items-center justify-end'>
          <NotePhotoButton onText={setComment} disabled={saving} iconOnly title='Add comment from photo' queueKey={`excerpt-comment-photo-${path}`} />
        </div>
        <GardenNoteInput autoFocus aria-label='Excerpt comment' maxLength={10000} rows={2} disabled={saving} value={comment} onChange={setComment} placeholder='Add a comment…' autoGrow maxHeight={300} className='w-full border-0 bg-transparent p-0 text-sm italic text-inherit opacity-70 outline-none focus:ring-0' />
        {error && <p role='alert' className='text-sm font-medium'>{error}</p>}
        <div className='flex justify-end gap-3 text-xs font-semibold'><button type='button' disabled={saving} onClick={() => { setComment(item.comment || ""); setError(""); setEditingComment(false); }}>Cancel</button><button type='button' disabled={saving} onClick={saveComment}>{saving ? "Saving…" : "Save"}</button></div>
      </div> : <div className='flex items-end gap-2'>
        {comment && <div className='research-content min-w-0 flex-1 break-words text-sm italic opacity-70'><GardenText text={comment} owner markdown breaks /></div>}
        <button type='button' disabled={busy || saving} onClick={() => setEditingComment(true)} aria-label={comment ? "Edit excerpt comment" : "Add excerpt comment"} title={comment ? "Edit comment" : "Add comment"} className='ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-inherit hover:bg-black/10 disabled:opacity-40'><ion-icon name={comment ? "create-outline" : "add-outline"} className='text-lg' aria-hidden='true' /></button>
      </div>}
      {!editingComment && error && <p role='alert' className='text-sm font-medium'>{error}</p>}
      <GardenBacklinks type='book_excerpt' nativeId={item.id} onlyWhenReferenced />
    </footer>}
  </li>;
}