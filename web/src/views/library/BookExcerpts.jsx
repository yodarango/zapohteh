/* eslint-disable react/prop-types */
import { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Button, ConfirmationModal } from "@ds";
import { LibraryField, libraryControl } from "./LibraryDialog";
import { libraryRequest } from "./libraryApi";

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
  const [photo, setPhoto] = useState(null);
  const input = useRef(null);
  const ocrRequest = useRef(null);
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
    return () => { controller.abort(); ocrRequest.current?.abort(); };
  }, [load]);
  useEffect(() => {
    if (!searchExcerptId) return;
    setSearch("");
  }, [searchExcerptId]);
  useEffect(() => {
    if (!searchExcerptId || loading || search) return;
    listRef.current?.querySelector(`[data-excerpt-id="${Number(searchExcerptId)}"]`)?.scrollIntoView({ block: "center" });
  }, [searchExcerptId, loading, search, excerpts]);

  const reset = () => {
    setEditing(null);
    setContent("");
    setPageReference("");
    setPhoto(null);
    setError("");
    setEntryMode("");
  };
  const save = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy("Saving excerpt…");
    setError("");
    try {
      let body;
      if (!editing && photo) {
        body = new FormData();
        body.append("file", photo);
        body.append("content", content);
        body.append("pageReference", pageReference);
      } else {
        body = JSON.stringify({ content, pageReference });
      }
      await libraryRequest(`${path}${editing ? `/${editing}` : ""}`, { method: editing ? "PUT" : "POST", body });
      reset();
      await load();
    } catch (err) {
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
  const extract = async (file) => {
    if (!file || busy) return;
    if (!["image/jpeg", "image/png"].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024) {
      setError("Choose a JPEG or PNG photograph up to 10 MB. Export HEIC photos as JPEG first.");
      return;
    }
    if (content.trim() && !window.confirm("Replace the current draft with text from this photo?")) return;
    const controller = new AbortController();
    ocrRequest.current = controller;
    setBusy("Extracting text from photo…");
    setError("");
    try {
      const body = new FormData();
      body.append("file", file);
      const result = await libraryRequest(`${path}/ocr`, { method: "POST", body, signal: controller.signal });
      setContent(result.text);
      setPhoto(file);
      setEntryMode("manual");
    } catch (err) {
      if (err.name !== "AbortError") setError(err.message);
    } finally {
      if (!controller.signal.aborted) {
        ocrRequest.current = null;
        setBusy("");
      }
    }
  };
  const startManual = (item = null) => {
    if (busy || (entryMode && (content.trim() || pageReference.trim() || photo) && !window.confirm("Discard your current excerpt draft?"))) return;
    setEditing(item?.id ?? null);
    setContent(item?.content ?? "");
    setPageReference(item?.pageReference ?? "");
    setPhoto(null);
    setError("");
    setEntryMode("manual");
  };
  useImperativeHandle(ref, () => ({
    startEntry(mode) {
      if (entryMode === mode) {
        if (busy || ((content.trim() || pageReference.trim() || photo) && !window.confirm("Discard your current excerpt draft?"))) return;
        reset();
        return;
      }
      if (mode === "manual") {
        startManual();
        return;
      }
      if (busy || (entryMode && (content.trim() || pageReference.trim() || photo) && !window.confirm("Discard your current excerpt draft?"))) return;
      reset();
      setEntryMode("automatic");
    },
  }));

  const query = search.trim().toLocaleLowerCase();
  const filteredExcerpts = excerpts.filter((item) => item.content.toLocaleLowerCase().includes(query));

  return <section aria-label='Excerpts' className='space-y-5'>
    <input type='search' aria-label='Search quotes' placeholder='Search quotes…' value={search} onChange={(event) => setSearch(event.target.value)} className={libraryControl} />

    {entryMode ? (
      <div className='space-y-4 rounded-xl border border-dr-border bg-dr-surface p-4'>
        <div className='flex items-center justify-between gap-3'>
          <h3 className='font-semibold'>{entryMode === "automatic" ? "Automatic entry" : editing ? "Edit excerpt" : "Manual entry"}</h3>
          <button type='button' onClick={reset} disabled={!!busy} className='text-sm font-medium text-dr-accent disabled:opacity-50'>{editing ? "Cancel edit" : "Close"}</button>
        </div>

        {entryMode === "automatic" ? (
          <div onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); extract(event.dataTransfer.files?.[0]); }}>
            <input ref={input} type='file' accept='image/jpeg,image/png' className='sr-only' aria-label='Upload excerpt photo' disabled={!!busy} onChange={(event) => { extract(event.target.files?.[0]); event.target.value = ""; }} />
            <button type='button' disabled={!!busy} onClick={() => input.current?.click()} className='flex h-[150px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-dr-border bg-dr-surface-light text-sm text-dr-text-muted transition-colors hover:border-dr-accent hover:text-dr-text disabled:opacity-50'>
              <ion-icon name='cloud-upload-outline' className='text-2xl' />
              {busy || "Click or drop a photo of the quote"}
              <span className='text-xs'>JPEG or PNG, up to 10 MB · Text is extracted locally; when saved, the photo is compressed by Morah and stored privately</span>
            </button>
          </div>
        ) : (
          <form onSubmit={save} className='space-y-4'>
            <LibraryField label='Quote'><textarea required maxLength={10000} rows={5} value={content} onChange={(event) => setContent(event.target.value)} disabled={!!busy} className={libraryControl} /></LibraryField>
            <LibraryField label='Page or location (optional)'><input maxLength={100} value={pageReference} onChange={(event) => setPageReference(event.target.value)} disabled={!!busy} placeholder='e.g. page 42' className={libraryControl} /></LibraryField>
            {busy && <p role='status' className='text-sm text-dr-text-muted'>{busy}</p>}
            {error && <p role='alert' className='text-sm text-dr-danger'>{error}</p>}
            <div className='flex flex-wrap gap-2'>
              <Button primary type='submit' disabled={!!busy || !content.trim()}>{editing ? "Save changes" : "Save excerpt"}</Button>
              {editing && <Button secondary type='button' disabled={!!busy} onClick={reset}>Cancel edit</Button>}
            </div>
          </form>
        )}
        {entryMode === "automatic" && error && <p role='alert' className='text-sm text-dr-danger'>{error}</p>}
      </div>
    ) : null}

    {error && !entryMode && <p role='alert' className='text-sm text-dr-danger'>{error}</p>}
    {loading ? <p role='status' className='text-sm text-dr-text-muted'>Loading excerpts…</p> : loadError ? <p role='alert' className='text-sm text-dr-danger'>{loadError} <button type='button' onClick={() => load()} className='underline'>Retry</button></p> : filteredExcerpts.length ? <ol ref={listRef} className='grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3'>
      {filteredExcerpts.map((item) => <li key={item.id} data-excerpt-id={item.id} className={`flex min-w-0 flex-col rounded-xl border border-amber-200 bg-amber-50 text-slate-800 shadow-sm ${String(item.id) === String(searchExcerptId) ? "ring-2 ring-dr-accent" : ""}`}>
        <header className='flex min-h-12 items-center gap-2 border-b border-amber-200 px-3 py-2'>
          <span className='min-w-0 flex-1 break-words text-xs font-semibold text-amber-900'>{item.pageReference || "Excerpt"}</span>
          <button type='button' disabled={!!busy} onClick={() => startManual(item)} aria-label='Edit excerpt' title='Edit excerpt' className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-amber-900 transition-colors hover:bg-amber-200/60 disabled:opacity-40'><ion-icon name='create-outline' className='text-lg' aria-hidden='true' /></button>
          <button type='button' disabled={!!busy} onClick={() => setDeleting(item)} aria-label='Delete excerpt' title='Delete excerpt' className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-red-700 transition-colors hover:bg-red-100 disabled:opacity-40'><ion-icon name='trash-outline' className='text-lg' aria-hidden='true' /></button>
        </header>
        <blockquote className='flex-1 whitespace-pre-wrap break-words p-4 text-sm leading-6'>{item.content}</blockquote>
      </li>)}
    </ol> : <p role='status' className='rounded-xl border border-dashed border-dr-border p-5 text-sm text-dr-text-muted'>{excerpts.length ? "No quotes match your search." : "No excerpts yet."}</p>}
    <ConfirmationModal open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} title='Delete excerpt?' message='Are you sure you want to delete this excerpt? This cannot be undone.' confirmText='Delete' confirmVariant='danger' isLoading={busy === "Deleting excerpt…"} />
  </section>;
}