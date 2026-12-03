/* eslint-disable react/prop-types */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@ds";
import { LibraryField, libraryControl } from "./LibraryDialog";
import { libraryRequest } from "./libraryApi";

export function BookExcerpts({ bookId }) {
  const [excerpts, setExcerpts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState(null);
  const [content, setContent] = useState("");
  const [pageReference, setPageReference] = useState("");
  const ocrRequest = useRef(null);
  const path = `/books/${bookId}/excerpts`;

  const load = useCallback(async (signal) => {
    setLoading(true); setLoadError("");
    try { setExcerpts(await libraryRequest(path, { signal })); }
    catch (err) { if (err.name !== "AbortError") setLoadError(err.message); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [path]);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => { controller.abort(); ocrRequest.current?.abort(); };
  }, [load]);

  const reset = () => { setEditing(null); setContent(""); setPageReference(""); setError(""); };
  const save = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy("Saving excerpt…"); setError("");
    try {
      await libraryRequest(`${path}${editing ? `/${editing}` : ""}`, { method: editing ? "PUT" : "POST", body: JSON.stringify({ content, pageReference }) });
      reset(); await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(""); }
  };
  const remove = async (item) => {
    if (busy || !window.confirm("Delete this excerpt?")) return;
    setBusy("Deleting excerpt…"); setError("");
    try {
      await libraryRequest(`${path}/${item.id}`, { method: "DELETE" });
      if (editing === item.id) reset();
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(""); }
  };
  const extract = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;
    if (!["image/jpeg", "image/png"].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024) {
      setError("Choose a JPEG or PNG photograph up to 10 MB. Export HEIC photos as JPEG first."); return;
    }
    if (content.trim() && !window.confirm("Replace the current draft with text from this photo?")) return;
    const controller = new AbortController(); ocrRequest.current = controller;
    setBusy("Extracting text from photo…"); setError("");
    try {
      const body = new FormData(); body.append("file", file);
      const result = await libraryRequest(`${path}/ocr`, { method: "POST", body, signal: controller.signal });
      setContent(result.text);
    } catch (err) { if (err.name !== "AbortError") setError(err.message); }
    finally { if (!controller.signal.aborted) { ocrRequest.current = null; setBusy(""); } }
  };

  return <section aria-labelledby='excerpts-heading' className='space-y-5'>
    <div><h2 id='excerpts-heading' className='text-xl font-bold'>Excerpts</h2><p className='mt-1 text-sm text-dr-text-muted'>Save a quote by typing it or extracting text from a photo. Review photo text before saving.</p></div>
    <form onSubmit={save} className='space-y-4 rounded-xl border border-dr-border bg-dr-surface p-4'>
      <h3 className='font-semibold'>{editing ? "Edit excerpt" : "Add an excerpt"}</h3>
      <LibraryField label='Photo (optional)' hint='JPEG or PNG, up to 10 MB. English text is extracted locally; the photo is not saved or sent to an AI provider.'>
        <input type='file' accept='image/jpeg,image/png' disabled={!!busy} onChange={extract} className={libraryControl} />
      </LibraryField>
      <LibraryField label='Quote'><textarea required maxLength={10000} rows={5} value={content} onChange={(event) => setContent(event.target.value)} disabled={!!busy} className={libraryControl} /></LibraryField>
      <LibraryField label='Page or location (optional)'><input maxLength={100} value={pageReference} onChange={(event) => setPageReference(event.target.value)} disabled={!!busy} placeholder='e.g. page 42' className={libraryControl} /></LibraryField>
      {busy && <p role='status' className='text-sm text-dr-text-muted'>{busy}</p>}
      {error && <p role='alert' className='text-sm text-dr-danger'>{error}</p>}
      <div className='flex flex-wrap gap-2'><Button primary type='submit' disabled={!!busy || !content.trim()}>{editing ? "Save changes" : "Save excerpt"}</Button>{editing && <Button secondary type='button' disabled={!!busy} onClick={reset}>Cancel edit</Button>}</div>
    </form>
    {loading ? <p role='status' className='text-sm text-dr-text-muted'>Loading excerpts…</p> : loadError ? <p role='alert' className='text-sm text-dr-danger'>{loadError} <button type='button' onClick={() => load()} className='underline'>Retry</button></p> : excerpts.length ? <ol className='space-y-4'>
      {excerpts.map((item) => <li key={item.id} className='border-b border-dr-border pb-4'>
        <blockquote className='whitespace-pre-wrap break-words border-l-2 border-dr-accent pl-4 text-sm leading-6 text-dr-text'>{item.content}</blockquote>
        {item.pageReference && <p className='mt-2 break-words text-xs text-dr-text-muted'>{item.pageReference}</p>}
        <div className='mt-2 flex gap-3 text-sm'><button type='button' disabled={!!busy} onClick={() => { if (content.trim() && !window.confirm("Replace your current draft?")) return; setEditing(item.id); setContent(item.content); setPageReference(item.pageReference); setError(""); }} className='text-dr-accent disabled:opacity-40'>Edit</button><button type='button' disabled={!!busy} onClick={() => remove(item)} className='text-dr-danger disabled:opacity-40'>Delete</button></div>
      </li>)}
    </ol> : <p className='rounded-xl border border-dashed border-dr-border p-5 text-sm text-dr-text-muted'>No excerpts yet.</p>}
  </section>;
}