/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { Button } from "@ds";
import { LibraryDialog, LibraryField, libraryControl } from "./LibraryDialog";
import { LibraryImage } from "./LibraryImage";
import { categoryPath, libraryRequest } from "./libraryApi";

const blank = { title: "", author: "", description: "", isbn: "", publicationDate: "", location: "", coverImageId: "", originalImageId: "", categoryIds: [], listIds: [] };
const kindLabels = { photo: "Original photograph / uploaded thumbnail", reconstructed: "AI reconstruction — verify edition details", artistic: "Original AI artwork — not a historical cover" };

export function BookForm({ book, categories, lists, onClose, onSaved, inline = false }) {
  const [form, setForm] = useState(() => ({ ...blank, ...book }));
  const [tab, setTab] = useState(book ? "manual" : "ai");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [artistic, setArtistic] = useState(false);
  const [generated, setGenerated] = useState(book?.coverKind && book.coverKind !== "photo" ? { id: book.coverImageId, kind: book.coverKind } : null);
  const [coverKind, setCoverKind] = useState(book?.coverKind || "photo");
  const activeRequest = useRef(null);
  useEffect(() => () => activeRequest.current?.abort(), []);

  const update = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const toggle = (field, id) => setForm((current) => ({ ...current, [field]: current[field].includes(id) ? current[field].filter((value) => value !== id) : [...current[field], id] }));

  const generate = async (imageId, title, author, signal) => {
    setBusy("Reconstructing cover… Your metadata is ready below.");
    const result = await libraryRequest("/ai/cover", { method: "POST", body: JSON.stringify({ imageId, title, author, artistic }), signal });
    setGenerated(result);
    setCoverKind(result.kind);
    update("coverImageId", result.id);
  };

  const upload = async (event, identify) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;
    if (!["image/jpeg", "image/png"].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024) {
      setError("Choose a JPEG or PNG photograph up to 10 MB. Export HEIC photographs as JPEG first."); return;
    }
    const controller = new AbortController(); activeRequest.current = controller;
    setBusy("Uploading cover…"); setError(""); setWarning("");
    let identified = false;
    try {
      const body = new FormData(); body.append("file", file);
      const image = await libraryRequest("/images", { method: "POST", body, signal: controller.signal });
      setForm((current) => ({ ...current, coverImageId: image.id, originalImageId: identify ? image.id : current.originalImageId || image.id }));
      if (identify) setGenerated(null);
      setCoverKind("photo");
      if (identify) {
        setBusy("Identifying book and edition…");
        const result = await libraryRequest("/ai/identify", { method: "POST", body: JSON.stringify({ imageId: image.id }), signal: controller.signal });
        const { warning: aiWarning, ...metadata } = result;
        setForm((current) => ({ ...current, ...metadata }));
        setWarning(aiWarning || "Review the title, author, and edition information before saving. AI suggestions may be incorrect.");
        identified = true;
        if (result.title && result.author) await generate(image.id, result.title, result.author, controller.signal);
      }
    } catch (err) {
      if (err.name !== "AbortError") setError(`${identified ? "Book information is ready, but the cover could not be generated. " : ""}${err.message} You can edit below and save with the original photo or no cover.`);
    } finally { activeRequest.current = null; setBusy(""); }
  };

  const retryCover = async () => {
    if (busy) return;
    const controller = new AbortController(); activeRequest.current = controller;
    setError("");
    try { await generate(form.originalImageId, form.title, form.author, controller.signal); }
    catch (err) { if (err.name !== "AbortError") setError(err.message); }
    finally { activeRequest.current = null; setBusy(""); }
  };

  const save = async (event) => {
    event.preventDefault(); if (busy) return;
    setBusy("Saving book…"); setError("");
    try {
      const payload = Object.fromEntries(Object.keys(blank).map((key) => [key, form[key]]));
      await libraryRequest(`/books${book ? `/${book.id}` : ""}`, { method: book ? "PUT" : "POST", body: JSON.stringify(payload) });
      onSaved();
    } catch (err) { setError(err.message); }
    finally { setBusy(""); }
  };

  const sortedCategories = [...categories].sort((a, b) => categoryPath(a, categories).localeCompare(categoryPath(b, categories)));

  return (
    <LibraryDialog title={book ? "Edit book" : "Add to My Library"} onClose={onClose} busy={!!busy} inline={inline}>
      {!book && <div role='tablist' aria-label='Book entry method' className='mb-5 flex gap-2 border-b border-dr-border pb-3'>
        {[{ id: "manual", label: "Manual entry", icon: "create-outline" }, { id: "ai", label: "AI from cover", icon: "camera-outline" }].map((item) => (
          <button key={item.id} id={`book-tab-${item.id}`} role='tab' aria-selected={tab === item.id} aria-controls='book-entry-panel' type='button' disabled={!!busy} onClick={() => setTab(item.id)} className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold ${tab === item.id ? "bg-dr-accent-light text-dr-accent" : "text-dr-text-muted"}`}>
            <ion-icon name={item.icon} aria-hidden='true' />{item.label}
          </button>
        ))}
      </div>}
      <div id='book-entry-panel' role={book ? undefined : "tabpanel"} aria-labelledby={book ? undefined : `book-tab-${tab}`}>
        {tab === "ai" && <section className='mb-5 rounded-xl border border-dashed border-dr-border bg-dr-bg p-4'>
          <h3 className='font-semibold'>Start with a cover photograph</h3>
          <p className='my-2 text-sm text-dr-text-muted'>Photograph the front cover clearly. AI proposes the book details and a flat PNG reconstruction of this edition. Verify all results; an exact replica is not guaranteed. Your original photo is retained.</p>
          <label className='my-3 flex items-start gap-2 text-sm'><input type='checkbox' checked={artistic} disabled={!!busy} onChange={(event) => setArtistic(event.target.checked)} className='mt-1 accent-dr-accent' />This old book has no illustrated cover; allow original artistic artwork instead.</label>
          <LibraryField label='Cover photo' hint='JPEG or PNG, up to 10 MB and 20 megapixels. Photos are sent to the configured AI provider.'>
            <input type='file' accept='image/jpeg,image/png' disabled={!!busy} onChange={(event) => upload(event, true)} className={libraryControl} />
          </LibraryField>
        </section>}
        {busy && <p role='status' className='mb-4 flex items-center gap-2 rounded-xl bg-dr-accent-light p-3 text-sm'><ion-icon name='hourglass-outline' aria-hidden='true' />{busy} Keep this window open until finished.</p>}
        {warning && <p role='status' className='mb-4 rounded-xl border border-dr-border p-3 text-sm'>{warning}</p>}
        {error && <p role='alert' className='mb-4 rounded-xl bg-dr-danger/10 p-3 text-sm text-dr-danger'>{error}</p>}
        <form onSubmit={save} className='space-y-5'>
          <fieldset disabled={!!busy} className='grid min-w-0 gap-5 sm:grid-cols-[10rem_1fr] disabled:opacity-70'>
            <div className='space-y-3'>
              <LibraryImage id={form.coverImageId} alt={form.title || "Book cover preview"} className='h-56 w-full rounded-xl bg-dr-bg' />
              {form.coverImageId && <p className='text-xs text-dr-text-muted'>{kindLabels[coverKind]}</p>}
              {form.originalImageId && <button type='button' className='block text-sm font-medium text-dr-accent' onClick={() => { update("coverImageId", form.originalImageId); setCoverKind("photo"); }}>Use original photo</button>}
              {generated && <button type='button' className='block text-sm font-medium text-dr-accent' onClick={() => { update("coverImageId", generated.id); setCoverKind(generated.kind); }}>Use AI cover</button>}
              {form.coverImageId && <button type='button' className='block text-sm text-dr-text-muted' onClick={() => update("coverImageId", "")}>No thumbnail</button>}
              {form.originalImageId && <button type='button' disabled={!form.title.trim() || !form.author.trim()} className='block text-left text-sm font-medium text-dr-accent disabled:opacity-40' onClick={retryCover}>{generated ? "Regenerate" : "Generate"} PNG cover</button>}
              <LibraryField label='Upload thumbnail (optional)' hint='JPEG or PNG, up to 10 MB.'><input type='file' accept='image/jpeg,image/png' onChange={(event) => upload(event, false)} className='w-full text-xs' /></LibraryField>
            </div>
            <div className='min-w-0 space-y-4'>
              <LibraryField label='Name / title *'><input autoFocus={!!book || tab === "manual"} required maxLength={500} value={form.title} onChange={(event) => update("title", event.target.value)} className={libraryControl} /></LibraryField>
              <LibraryField label='Author *'><input required maxLength={500} value={form.author} onChange={(event) => update("author", event.target.value)} className={libraryControl} /></LibraryField>
              <LibraryField label='Description'><textarea rows={4} maxLength={15000} value={form.description} onChange={(event) => update("description", event.target.value)} className={libraryControl} /></LibraryField>
              <div className='grid gap-4 sm:grid-cols-2'>
                <LibraryField label='ISBN (optional)'><input maxLength={20} value={form.isbn} onChange={(event) => update("isbn", event.target.value)} className={libraryControl} /></LibraryField>
                <LibraryField label='Publication date (optional)' hint='YYYY, YYYY-MM, or YYYY-MM-DD'><input maxLength={10} placeholder='e.g. 1892' value={form.publicationDate} onChange={(event) => update("publicationDate", event.target.value)} className={libraryControl} /></LibraryField>
              </div>
              <LibraryField label='Physical location (optional)' hint='Leave blank for books you plan to buy.'><input maxLength={500} placeholder='Study · bookcase B · shelf 3' value={form.location} onChange={(event) => update("location", event.target.value)} className={libraryControl} /></LibraryField>
            </div>
          </fieldset>
          <fieldset disabled={!!busy} className='grid gap-4 sm:grid-cols-2'>
            <div><h3 className='mb-2 text-sm font-semibold'>Subjects</h3><div className='max-h-48 space-y-2 overflow-y-auto rounded-xl border border-dr-border p-3'>
              {sortedCategories.map((category) => <label key={category.id} title={category.description} className='flex items-start gap-2 text-sm'><input type='checkbox' checked={form.categoryIds.includes(category.id)} onChange={() => toggle("categoryIds", category.id)} className='mt-1 accent-dr-accent' /><span className='mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full' style={{ backgroundColor: category.color }} /><span>{categoryPath(category, categories)}</span></label>)}
              {!categories.length && <p className='text-xs text-dr-text-muted'>Create subjects in Organization to organize books.</p>}
            </div></div>
            <div><h3 className='mb-2 text-sm font-semibold'>Lists</h3><div className='max-h-48 space-y-2 overflow-y-auto rounded-xl border border-dr-border p-3'>
              {lists.map((list) => <label key={list.id} title={list.description} className='flex items-center gap-2 text-sm'><input type='checkbox' checked={form.listIds.includes(list.id)} onChange={() => toggle("listIds", list.id)} className='accent-dr-accent' /><ion-icon name={list.icon} aria-hidden='true' /><span>{list.name}</span></label>)}
              {!lists.length && <p className='text-xs text-dr-text-muted'>Create lists such as Favorites or To Buy from My Library.</p>}
            </div></div>
          </fieldset>
          <footer className='flex justify-end gap-3 border-t border-dr-border pt-4'>
            <Button secondary type='button' disabled={!!busy} onClick={onClose}>Cancel</Button>
            <Button primary type='submit' disabled={!!busy || !form.title.trim() || !form.author.trim()}>{busy === "Saving book…" ? "Saving…" : book ? "Save changes" : "Save book"}</Button>
          </footer>
        </form>
      </div>
    </LibraryDialog>
  );
}