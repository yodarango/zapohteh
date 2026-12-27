import { useEffect, useRef, useState } from "react";
import { Button, Input, Switch, TextArea } from "@ds";
import { API_BASE } from "@constants";
import { authHeaders } from "@utils";
import { BookForm } from "./BookForm";
import { libraryRequest } from "./libraryApi";
import { prepareBookCover } from "./prepareBookCover";

/* eslint-disable react/prop-types */
export function BookQueueForm({ onQueued }) {
  const [mode, setMode] = useState("cover");
  const [references, setReferences] = useState("");
  const [autoSubjects, setAutoSubjects] = useState(true);
  const [autoChapters, setAutoChapters] = useState(true);
  const [artistic, setArtistic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [library, setLibrary] = useState(null);
  const input = useRef(null);
  // Keep keys across ambiguous network failures so resubmission is idempotent.
  const pending = useRef(new Map());
  useEffect(() => {
    if (mode !== "manual" || library) return;
    const controller = new AbortController();
    libraryRequest("", { signal: controller.signal }).then(setLibrary).catch((err) => { if (err.name !== "AbortError") setError(err.message); });
    return () => controller.abort();
  }, [mode, library]);

  const add = async (sources) => {
    if (busy || !sources.length) return;
    if (mode === "cover" && sources.some((file) => !["image/jpeg", "image/png"].includes(file.type) || !file.size)) { setError("Choose nonempty JPEG or PNG photos. Export HEIC photos as JPEG first."); return; }
    setBusy(true); setError(""); setMessage("");
    let added = 0;
    const failures = [];
    try {
      for (let index = 0; index < sources.length; index++) {
        const source = sources[index];
        const signature = JSON.stringify([mode, typeof source === "string" ? source : [source.name, source.size, source.lastModified], index, autoSubjects, autoChapters, artistic]);
        const requestKey = pending.current.get(signature) || crypto.randomUUID();
        pending.current.set(signature, requestKey);
        try {
          let body;
          if (typeof source === "string") body = JSON.stringify({ reference: source, requestKey, autoSubjects, autoChapters, artistic: false });
          else {
            const prepared = await prepareBookCover(source);
            body = new FormData();
            body.append("file", prepared); body.append("requestKey", requestKey);
            body.append("autoSubjects", String(autoSubjects)); body.append("autoChapters", String(autoChapters)); body.append("artistic", String(artistic));
          }
          const response = await fetch(`${API_BASE}/creation-jobs/books`, { method: "POST", headers: authHeaders(body instanceof FormData ? null : "application/json"), body });
          const result = await response.json();
          if (!response.ok || !result.success) throw new Error(result.errors || "Could not queue book");
          added++;
        } catch (err) {
          failures.push(err.message || "Could not queue book");
        }
      }
      if (failures.length) {
        setError(`${added} ${added === 1 ? "book" : "books"} added, ${failures.length} failed. ${failures[0]}. Retry to avoid duplicates.`);
      } else {
        pending.current.clear();
        if (mode === "reference") setReferences("");
        setMessage(`${added} ${added === 1 ? "book" : "books"} added to the queue. You can leave this page.`);
      }
    } catch (err) {
      setError(`${added ? `${added} already accepted. ` : ""}${err.message || "Connection failed"}. Retry the same selection to avoid duplicate jobs.`);
    } finally {
      onQueued();
      setBusy(false);
    }
  };

  return <section className='space-y-4'>
    <div role='group' aria-label='Book source' className='flex flex-wrap gap-2'>
      {[{ id: "cover", label: "AI from cover", icon: "camera-outline" }, { id: "reference", label: "From reference", icon: "document-text-outline" }, { id: "manual", label: "Manual entry", icon: "create-outline" }].map((item) => <button key={item.id} type='button' disabled={busy} aria-pressed={mode === item.id} onClick={() => { setMode(item.id); setError(""); setMessage(""); }} className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold ${mode === item.id ? "bg-dr-accent-light text-dr-accent" : "text-dr-text-muted"}`}><ion-icon name={item.icon} aria-hidden='true' />{item.label}</button>)}
    </div>
    {mode === "manual" ? (library ? <BookForm inline queueManual categories={library.categories} lists={library.lists} shelves={library.shelves || []} onClose={() => setMode("cover")} onSaved={onQueued} onQueued={() => { onQueued(); setMode("cover"); }} /> : <p className='text-sm text-dr-text-muted'>{error || "Loading book form…"}</p>) : <>
    <div className='flex items-center gap-3 text-sm'><Switch id='queue-book-chapters' size='small' checked={autoChapters} disabled={busy} onChange={setAutoChapters} /><label htmlFor='queue-book-chapters'>Automatically generate chapter summaries with AI</label></div>
    <div className='flex items-center gap-3 text-sm'><Switch id='queue-book-subjects' size='small' checked={autoSubjects} disabled={busy} onChange={setAutoSubjects} /><label htmlFor='queue-book-subjects'>Automatically select subjects with AI</label></div>
    <p className='text-xs text-dr-text-muted'>Book details and subject hierarchy are sent to the configured AI provider when these options are enabled. Results may be inaccurate and must be reviewed.</p>
    {mode === "cover" ? <div className='space-y-3 rounded-xl border border-dashed border-dr-border p-4'>
      <div className='flex items-center gap-3 text-sm'><Switch id='queue-book-artistic' size='small' checked={artistic} disabled={busy} onChange={setArtistic} /><label htmlFor='queue-book-artistic'>Allow artistic AI covers (adapt classical nudity or reinterpret artwork that cannot be copied).</label></div>
      <div onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); add(Array.from(event.dataTransfer.files)); }}>
        <Input ref={input} type='file' accept='image/jpeg,image/png' multiple className='sr-only' disabled={busy} aria-label='Choose book cover photos' onChange={(event) => { add(Array.from(event.target.files)); event.target.value = ""; }} />
        <button type='button' disabled={busy} onClick={() => input.current?.click()} className='flex min-h-28 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-dr-border bg-dr-bg p-3 text-sm text-dr-text-muted hover:border-dr-accent disabled:opacity-50'><ion-icon name='cloud-upload-outline' className='text-2xl' aria-hidden='true' />Choose or drop one or more cover photos<span className='text-xs'>JPEG or PNG · Large photos are resized in your browser · Sent to the compression service and AI provider</span></button>
      </div>
    </div> : <form onSubmit={(event) => { event.preventDefault(); add(references.split(/\r\n|\n|\r/).map((line) => line.trim()).filter(Boolean)); }} className='space-y-3 rounded-xl border border-dashed border-dr-border p-4'>
      <label htmlFor='queue-book-references' className='text-sm font-semibold'>Book references, one per line</label>
      <TextArea id='queue-book-references' required minRows={4} maxCharacters={10000} value={references} onChange={(event) => setReferences(event.target.value)} />
      <p className='text-xs text-dr-text-muted'>A likely web cover is retrieved and reconstructed. Editions and generated covers may be inaccurate.</p>
      <Button secondary type='submit' disabled={busy || !references.trim()}>Add references to queue</Button>
    </form>}
    {busy && <p role='status' className='text-sm text-dr-text-muted'>Preparing photos, uploading and adding jobs; keep this page open until confirmed.</p>}
    {message && <p role='status' className='text-sm text-dr-success'>{message}</p>}
    {error && <p role='alert' className='text-sm text-dr-danger'>{error}</p>}
    </>}
  </section>;
}