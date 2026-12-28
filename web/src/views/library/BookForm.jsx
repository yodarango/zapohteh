/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, FileInput, Input, Switch, SwitchInfo, TextArea } from "@ds";
import { AuthorInput, CategoryTree } from "@components/shared";
import { LibraryDialog, LibraryField } from "./LibraryDialog";
import { LibraryImage } from "./LibraryImage";
import { BookLocationSelect } from "./BookLocationSelect";
import { BookBatch } from "./BookBatch";
import { ReferenceBatch } from "./ReferenceBatch";
import { libraryRequest, normalizeBookIdentity } from "./libraryApi";
import { prepareBookCover } from "./prepareBookCover";
import { useAppContext } from "@views/context/appContextProvider";
import { API_BASE } from "@constants";
import { authHeaders } from "@utils";

const blank = { title: "", author: "", description: "", isbn: "", publicationDate: "", totalPages: null, shelfId: null, shelfSectionId: null, coverImageId: "", originalImageId: "", categoryIds: [], listIds: [], chapters: [] };
const kindLabels = { photo: "Original photograph / uploaded thumbnail", reconstructed: "AI reconstruction — verify edition details", artistic: "Original AI artwork — not a historical cover" };

export function BookForm({ book, categories, lists, shelves = [], onClose, onSaved, inline = false, queueManual = false, onQueued }) {
  const { showToast } = useAppContext();
  const [form, setForm] = useState(() => ({ ...blank, ...book }));
  const [tab, setTab] = useState(book || queueManual ? "manual" : "ai");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [artistic, setArtistic] = useState(false);
  const [batch, setBatch] = useState(false);
  const [autoSubjects, setAutoSubjects] = useState(true);
  const [autoChapters, setAutoChapters] = useState(true);
  const [batchPending, setBatchPending] = useState(false);
  const [aiDetailsReady, setAiDetailsReady] = useState(false);
  const [aiDetailsOpen, setAiDetailsOpen] = useState(false);
  const [coverPhoto, setCoverPhoto] = useState(null);
  const [coverPhotoUrl, setCoverPhotoUrl] = useState("");
  const [photoRetry, setPhotoRetry] = useState(null);
  const [generated, setGenerated] = useState(book?.coverKind && book.coverKind !== "photo" ? { id: book.coverImageId, kind: book.coverKind } : null);
  const [coverKind, setCoverKind] = useState(book?.coverKind || "photo");
  const activeRequest = useRef(null);
  const queueRequest = useRef(null);
  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => {
    if (!coverPhoto) return;
    const url = URL.createObjectURL(coverPhoto);
    setCoverPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [coverPhoto]);

  const update = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const toggle = (field, id) => setForm((current) => ({ ...current, [field]: current[field].includes(id) ? current[field].filter((value) => value !== id) : [...current[field], id] }));

  const generate = async (imageId, title, author, signal) => {
    setBusy("Reconstructing cover…");
    const result = await libraryRequest("/ai/cover", { method: "POST", body: JSON.stringify({ imageId, title, author, artistic }), signal });
    setGenerated(result);
    setCoverKind(result.kind);
    update("coverImageId", result.id);
  };

  const generateChapters = async (metadata, signal) => {
    setBusy("Researching chapter summaries…");
    const result = await libraryRequest("/ai/chapters", { method: "POST", body: JSON.stringify({ title: metadata.title, author: metadata.author, isbn: metadata.isbn || "", publicationDate: metadata.publicationDate || "" }), signal });
    if (result.chapters.length) update("chapters", result.chapters);
    if (result.warning || !result.chapters.length) setWarning(result.warning || "AI could not reliably identify chapters for this edition.");
    return result;
  };

  const upload = async (file, identify, retry = null) => {
    if (!file || busy) return;
    setPhotoRetry(null);
    if (!["image/jpeg", "image/png"].includes(file.type) || !file.size) {
      setError("Choose a nonempty JPEG or PNG photograph. Export HEIC photographs as JPEG first."); return;
    }
    if (identify && !retry) {
      setCoverPhoto(file);
      setAiDetailsReady(false);
      setAiDetailsOpen(false);
    }
    const controller = new AbortController(); activeRequest.current = controller;
    setBusy(!retry?.imageId ? "Preparing cover…" : "Uploading cover…"); setError("");
    if (!retry) setWarning("");
    let imageId = retry?.imageId;
    let metadata = retry?.metadata;
    let identified = !!metadata;
    let identificationWarning = "";
    try {
      if (!imageId) {
        const prepared = await prepareBookCover(file, { signal: controller.signal });
        setBusy("Uploading cover…");
        const body = new FormData(); body.append("file", prepared);
        const image = await libraryRequest("/images", { method: "POST", body, signal: controller.signal });
        imageId = image.id;
        setForm((current) => ({ ...current, coverImageId: imageId, originalImageId: identify ? imageId : current.originalImageId || imageId }));
        if (identify) { setGenerated(null); update("chapters", []); }
        setCoverKind("photo");
      }
      if (identify) {
        if (!identified) {
          setBusy("Identifying book and edition…");
          const result = await libraryRequest("/ai/identify", { method: "POST", body: JSON.stringify({ imageId }), signal: controller.signal });
          const normalized = normalizeBookIdentity(result, { filename: file.name });
          metadata = Object.fromEntries(Object.entries(normalized).filter(([key]) => key !== "warning" && key !== "pageCount"));
          if (normalized.pageCount > 0) metadata.totalPages = normalized.pageCount;
          identificationWarning = normalized.warning || "";
          setForm((current) => ({ ...current, ...metadata }));
          identified = true;
        }
        // Do not block book creation on synchronous image generation. A proxy
        // such as Cloudflare can time out before the AI cover is ready. The
        // source photo remains selected, and the user can generate a cover from
        // the details panel after the book information has been identified.
        if (metadata.title && metadata.author) {
          setWarning(identificationWarning || "Book information was identified. The source photo is being used as the cover; you can generate an AI cover from the book details.");
        }
      }
    } catch (err) {
      if (err.name !== "AbortError") {
        if (identify) setPhotoRetry({ file, imageId, metadata });
        setError(`${identified ? "Book information is ready, but the cover could not be generated. " : ""}${err.message} ${identified ? "Expand the book details to review them or use the source photo." : identify ? "Retry, choose another photo, or switch to manual entry." : "Try another photo or switch to manual entry."}`);
      }
    } finally {
      activeRequest.current = null;
      setBusy("");
      if (identify && identified) {
        setAiDetailsReady(true);
        setAiDetailsOpen(false);
      }
    }
  };

  const retryChapters = async () => {
    if (busy) return;
    if (form.chapters.length && !window.confirm("Replace the current chapter summaries with AI suggestions?")) return;
    const controller = new AbortController(); activeRequest.current = controller;
    setError(""); setWarning(""); setPhotoRetry(null);
    try { await generateChapters(form, controller.signal); }
    catch (err) { if (err.name !== "AbortError") setError(err.message); }
    finally { activeRequest.current = null; setBusy(""); }
  };

  const retryCover = async () => {
    if (busy) return;
    const controller = new AbortController(); activeRequest.current = controller;
    setError(""); setPhotoRetry(null);
    try { await generate(form.originalImageId, form.title, form.author, controller.signal); }
    catch (err) { if (err.name !== "AbortError") setError(err.message); }
    finally { activeRequest.current = null; setBusy(""); }
  };

  const save = async (event) => {
    event.preventDefault(); if (busy) return;
    setPhotoRetry(null);
    if (!form.title.trim() || !form.author.trim() || form.chapters.some((chapter) => !chapter.title.trim() || !chapter.summary.trim())) {
      setError("Enter a title and author, and make sure every chapter has a title and summary before saving.");
      if (tab === "ai") setAiDetailsOpen(true);
      return;
    }
    setBusy("Saving book…"); setError("");
    let saved;
    try {
      const payload = Object.fromEntries(Object.keys(blank).map((key) => [key, form[key]]));
      if (!book && queueManual) {
        const signature = JSON.stringify({ payload, autoSubjects, autoChapters });
        if (!queueRequest.current || queueRequest.current.signature !== signature) queueRequest.current = { signature, key: crypto.randomUUID() };
        const response = await fetch(`${API_BASE}/creation-jobs/books`, { method: "POST", headers: authHeaders("application/json"), body: JSON.stringify({ requestKey: queueRequest.current.key, book: payload, autoSubjects, autoChapters }) });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.errors || "Could not queue book");
        queueRequest.current = null;
        setBusy("");
        showToast({ type: "success", message: "Book added to the creation queue." });
        onQueued?.();
        return;
      }
      if (!book && autoChapters && !payload.chapters.length) {
        try {
          const result = await generateChapters(payload);
          payload.chapters = result.chapters;
          if (result.warning || !result.chapters.length) {
            showToast({ type: "danger", message: result.warning || "AI could not reliably identify chapters for this edition." });
          }
        } catch (err) {
          showToast({ type: "danger", message: `Chapter generation failed: ${err.message}. The book will be saved without generated chapters.` });
        }
      }
      setBusy("Saving book…");
      saved = await libraryRequest(`/books${book ? `/${book.id}` : ""}`, { method: book ? "PUT" : "POST", body: JSON.stringify(payload) });
    } catch (err) { setError(err.message); setBusy(""); }
    if (!saved) return;
    if (!book && autoSubjects) {
      setBusy("Selecting subjects with AI…");
      try { await libraryRequest(`/books/${saved.id}/auto-subjects`, { method: "POST" }); }
      catch { showToast({ type: "danger", message: "Book saved, but automatic subject selection failed. You can choose subjects manually." }); }
    }
    onSaved();
  };

  const aiAccordion = !book && tab === "ai" && aiDetailsReady;
  const showBookDetails = book || tab === "manual" || (aiAccordion && aiDetailsOpen);
  const readyToSave = !!form.title.trim() && !!form.author.trim() && form.chapters.every((chapter) => chapter.title.trim() && chapter.summary.trim());
  const saving = busy === "Saving book…" || busy === "Selecting subjects with AI…" || (!book && autoChapters && busy === "Researching chapter summaries…");

  return (
    <LibraryDialog title={book ? "Edit book" : "Add to My Library"} onClose={onClose} busy={!!busy || batchPending} inline={inline}>
      {!book && !queueManual && <div role='tablist' aria-label='Book entry method' className='mb-5 flex flex-wrap gap-2 border-b border-dr-border pb-3'>
        {[{ id: "manual", label: "Manual entry", icon: "create-outline" }, { id: "ai", label: "AI from cover", icon: "camera-outline" }, { id: "reference", label: "From reference", icon: "document-text-outline" }].map((item) => (
          <button key={item.id} id={`book-tab-${item.id}`} role='tab' aria-selected={tab === item.id} aria-controls='book-entry-panel' type='button' disabled={!!busy || batchPending} onClick={() => setTab(item.id)} className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold ${tab === item.id ? "bg-dr-accent-light text-dr-accent" : "text-dr-text-muted"}`}>
            <ion-icon name={item.icon} aria-hidden='true' />{item.label}
          </button>
        ))}
      </div>}
      {!book && <div className='mb-4 flex items-center gap-3 text-sm'><SwitchInfo title='Chapters' label='About automatic chapters' description='The title, author and available edition details are sent to the configured AI provider for research. Results may be inaccurate or unavailable; existing chapter entries are kept.'><Switch id='book-auto-chapters' size='small' checked={autoChapters} disabled={!!busy || batchPending} onChange={setAutoChapters} /></SwitchInfo><label htmlFor='book-auto-chapters'>Automatically generate chapter summaries with AI</label></div>}
      {!book && autoChapters && <p className='mb-4 text-xs text-dr-text-muted'>The title, author and available edition details are sent to the configured AI provider for research. Results may be inaccurate or unavailable; existing chapter entries are kept.</p>}
      {!book && <div className='mb-4 flex items-center gap-3 text-sm'><SwitchInfo title='Subjects' label='About automatic subjects' description='The complete subject hierarchy and book details are sent to the configured AI provider after saving. AI selects up to three subjects total, only leaf subjects and never siblings. Manual selections are kept.'><Switch id='book-auto-subjects' size='small' checked={autoSubjects} disabled={!!busy || batchPending} onChange={setAutoSubjects} /></SwitchInfo><label htmlFor='book-auto-subjects'>Automatically select subjects with AI after saving</label></div>}
      {!book && autoSubjects && <p className='mb-4 text-xs text-dr-text-muted'>The complete subject hierarchy and book details are sent to the configured AI provider after saving. AI selects up to three subjects total, only leaf subjects and never siblings. Manual selections are kept.</p>}
      <div id='book-entry-panel' role={book ? undefined : "tabpanel"} aria-labelledby={book ? undefined : `book-tab-${tab}`}>
        {!book && tab === "ai" && <div className='mb-4 flex items-center gap-3 text-sm'><SwitchInfo title='Batch' label='About batch processing' description='Add multiple cover photos at once. Books are processed one at a time and saved for review.'><Switch id='book-batch-processing' size='small' checked={batch} disabled={!!busy || batchPending} onChange={setBatch} /></SwitchInfo><label htmlFor='book-batch-processing'>Batch processing</label></div>}
        {batch && tab === "ai" && <BookBatch onPendingChange={setBatchPending} autoSubjects={autoSubjects} autoChapters={autoChapters} />}
        {(!batch || tab !== "ai") && <>
        {!book && tab === "reference" && <ReferenceBatch autoSubjects={autoSubjects} autoChapters={autoChapters} onPendingChange={setBatchPending} />}
        {tab === "ai" && !busy && <section className='mb-5 rounded-xl border border-dashed border-dr-border bg-dr-bg p-4'>
          <h3 className='font-semibold'>Start with a cover photograph</h3>
          <p className='my-2 text-sm text-dr-text-muted'>Photograph the front cover clearly. AI proposes the book details, and the source photo is kept as the initial cover. You can optionally generate a flat reconstruction after the details are ready. Verify all results; an exact replica is not guaranteed. A compressed copy of your photo is retained.</p>
          <div className='my-3 flex items-center gap-3 text-sm'>
            <SwitchInfo title='Artistic' label='About artistic AI covers' description='Allow the AI to adapt classical nudity or reinterpret artwork that cannot be copied.'>
              <Switch id='book-artistic-cover' size='small' checked={artistic} disabled={!!busy} onChange={setArtistic} />
            </SwitchInfo>
            <label htmlFor='book-artistic-cover'>Allow artistic AI cover (adapt classical nudity or reinterpret artwork that cannot be copied).</label>
          </div>
          {coverPhoto && coverPhotoUrl && <div className='mb-3 flex items-center gap-3 text-sm text-dr-text-muted'>
            <img src={coverPhotoUrl} alt='Selected book cover' className='h-20 w-16 rounded-lg bg-dr-surface-light object-contain' />
            <span className='min-w-0 break-all'>{coverPhoto.name}</span>
          </div>}
          <FileInput
            id='book-cover-upload'
            accept='image/jpeg,image/png'
            label={aiDetailsReady ? "Click or drop another cover photo" : "Click or drop a cover photo"}
            hint='JPEG or PNG · Large photos are resized in your browser · Sent to the compression service and configured AI provider'
            disabled={!!busy}
            onDrop={(files) => upload(files[0], true)}
            onChange={(event) => { upload(event.target.files?.[0], true); event.target.value = ""; }}
          />
        </section>}
        {busy && <p role='status' className='mb-4 flex items-center gap-2 rounded-xl bg-dr-accent-light p-3 text-sm'><ion-icon name='hourglass-outline' aria-hidden='true' />{busy} Keep this window open until finished.</p>}
        {warning && !busy && <p role='status' className='mb-4 rounded-xl border border-dr-border p-3 text-sm'>{warning}</p>}
        {error && <div role='alert' className='mb-4 rounded-xl bg-dr-danger/10 p-3 text-sm text-dr-danger'>
          <p>{error}</p>
          {tab === "ai" && photoRetry && !busy && <button type='button' onClick={() => upload(photoRetry.file, true, photoRetry)} className='mt-2 font-semibold underline'>Retry</button>}
        </div>}
        {(book || tab === "manual" || aiAccordion) && <form onSubmit={save} className='space-y-5'>
        {aiAccordion && <div className='overflow-hidden rounded-xl border border-dr-border bg-dr-surface'>
          <button type='button' aria-expanded={aiDetailsOpen} aria-controls='ai-book-details' onClick={() => setAiDetailsOpen((open) => !open)} className='flex w-full items-center gap-3 p-3 text-left transition-colors hover:bg-dr-surface-light'>
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${readyToSave ? "bg-green-100 text-green-700" : "bg-dr-danger/10 text-dr-danger"}`} aria-label={readyToSave ? "Book information is ready" : "Book information needs attention"}><ion-icon name={readyToSave ? 'checkmark-outline' : 'alert-outline'} aria-hidden='true' /></span>
            <LibraryImage id={form.coverImageId} alt='' className='h-16 w-11 shrink-0 rounded bg-dr-bg object-cover' />
            <span className='min-w-0 flex-1'><span className='block truncate font-semibold text-dr-text'>{form.title || "Untitled book"}</span><span className='block truncate text-sm text-dr-text-muted'>{form.author || "Unknown author"}</span></span>
            <ion-icon name={aiDetailsOpen ? 'chevron-up-outline' : 'chevron-down-outline'} className='shrink-0 text-xl text-dr-text-muted' aria-hidden='true' />
          </button>
        </div>}
        <div id={aiAccordion ? 'ai-book-details' : undefined} hidden={!showBookDetails} className='space-y-5'>
          <fieldset disabled={!!busy} className='grid min-w-0 gap-5 sm:grid-cols-[10rem_1fr] disabled:opacity-70'>
            <div className='space-y-3'>
              <LibraryImage id={form.coverImageId} alt={form.title || "Book cover preview"} className='h-56 w-full rounded-xl bg-dr-bg' />
              {form.coverImageId && <p className='text-xs text-dr-text-muted'>{kindLabels[coverKind]}</p>}
              {form.originalImageId && <button type='button' className='block text-sm font-medium text-dr-accent' onClick={() => { update("coverImageId", form.originalImageId); setCoverKind("photo"); }}>Use source photo</button>}
              {generated && <button type='button' className='block text-sm font-medium text-dr-accent' onClick={() => { update("coverImageId", generated.id); setCoverKind(generated.kind); }}>Use AI cover</button>}
              {form.coverImageId && <button type='button' className='block text-sm text-dr-text-muted' onClick={() => update("coverImageId", "")}>No thumbnail</button>}
              {form.originalImageId && <button type='button' disabled={!form.title.trim() || !form.author.trim()} className='block text-left text-sm font-medium text-dr-accent disabled:opacity-40' onClick={retryCover}>{generated ? "Regenerate" : "Generate"} cover</button>}
              <div className='flex flex-col gap-1.5 text-sm font-medium'>
                <span>Upload thumbnail (optional)</span>
                <FileInput id='book-thumbnail-upload' accept='image/jpeg,image/png' label='Click to choose a thumbnail' hint='JPEG or PNG. Large photos are resized in your browser.' disabled={!!busy} onChange={(event) => { upload(event.target.files?.[0], false); event.target.value = ""; }} />
              </div>
            </div>
            <div className='min-w-0 space-y-4'>
              <LibraryField label='Name / title *'><Input autoFocus={!!book || tab === "manual"} required maxLength={500} value={form.title} onChange={(event) => update("title", event.target.value)} /></LibraryField>
              <LibraryField label='Author *'><AuthorInput required maxLength={500} value={form.author} onChange={(event) => update("author", event.target.value)} /></LibraryField>
              <LibraryField label='Description'><TextArea minRows={4} maxCharacters={15000} value={form.description} onChange={(event) => update("description", event.target.value)} /></LibraryField>
              <div className='grid gap-4 sm:grid-cols-2'>
                <LibraryField label='ISBN (optional)'><Input maxLength={20} value={form.isbn} onChange={(event) => update("isbn", event.target.value)} /></LibraryField>
                <LibraryField label='Publication date (optional)' hint='YYYY, YYYY-MM, or YYYY-MM-DD'><Input maxLength={10} placeholder='e.g. 1892' value={form.publicationDate} onChange={(event) => update("publicationDate", event.target.value)} /></LibraryField>
              </div>
              <LibraryField label='Total pages (optional)' hint='AI estimates this from the current edition when known, or the most recent available edition.'><Input type='number' min='1' max='1000000' step='1' value={form.totalPages ?? ""} onChange={(event) => update("totalPages", event.target.value === "" ? null : Number(event.target.value))} /></LibraryField>
              <LibraryField label='Physical location (optional)' hint='Choose a shelf set up in My Library → Shelves. Leave unassigned for books you plan to buy.'><BookLocationSelect shelves={shelves} shelfId={form.shelfId} shelfSectionId={form.shelfSectionId} legacyLocation={form.location} onChange={(location) => setForm((current) => ({ ...current, ...location }))} disabled={!!busy} /></LibraryField>
            </div>
          </fieldset>
          <fieldset disabled={!!busy} className='space-y-3'>
            <div className='flex flex-wrap items-center justify-between gap-3'>
              <div><h3 className='font-semibold'>Chapter summaries</h3><p className='text-xs text-dr-text-muted'>AI suggestions may be incomplete or inaccurate. Review them against your edition.</p></div>
              {(book || !autoChapters || form.chapters.length > 0) && <Button secondary type='button' disabled={!form.title.trim() || !form.author.trim()} onClick={retryChapters}>{form.chapters.length ? "Regenerate with AI" : "Generate with AI"}</Button>}
            </div>
            {form.chapters.map((chapter, index) => <div key={index} className='space-y-2 rounded-xl border border-dr-border p-3'>
              <div className='flex items-center justify-between gap-2'><span className='text-sm font-semibold'>Chapter {index + 1}</span><button type='button' onClick={() => update("chapters", form.chapters.filter((_, i) => i !== index))} className='text-sm text-dr-danger'>Remove</button></div>
              <LibraryField label='Chapter title'><Input required maxLength={500} value={chapter.title} onChange={(event) => update("chapters", form.chapters.map((item, i) => i === index ? { ...item, title: event.target.value } : item))} /></LibraryField>
              {!aiAccordion && <LibraryField label='Summary'><TextArea required minRows={8} maxCharacters={8000} value={chapter.summary} onChange={(event) => update("chapters", form.chapters.map((item, i) => i === index ? { ...item, summary: event.target.value } : item))} /></LibraryField>}
            </div>)}
            {!aiAccordion && <button type='button' disabled={form.chapters.length >= 200} onClick={() => update("chapters", [...form.chapters, { title: "", summary: "" }])} className='text-sm font-medium text-dr-accent disabled:opacity-40'>Add chapter</button>}
          </fieldset>
          <fieldset disabled={!!busy} className='grid gap-4 sm:grid-cols-2'>
            <div><h3 className='mb-2 text-sm font-semibold'>Subjects</h3><div className='rounded-xl border border-dr-border p-3'>
              <CategoryTree categories={categories} selectedIds={form.categoryIds} onToggle={(id) => toggle("categoryIds", id)} disabled={!!busy} />
              {!categories.length && <p className='text-xs text-dr-text-muted'>Create subjects in Organization to organize books.</p>}
            </div></div>
            <div><h3 className='mb-2 text-sm font-semibold'>Lists</h3><div className='max-h-48 space-y-2 overflow-y-auto rounded-xl border border-dr-border p-3'>
              {lists.map((list) => <Checkbox key={list.id} title={list.description} checked={form.listIds.includes(list.id)} onChange={() => toggle("listIds", list.id)} disabled={!!busy} className='flex'><ion-icon name={list.icon} aria-hidden='true' /><span>{list.name}</span></Checkbox>)}
              {!lists.length && <p className='text-xs text-dr-text-muted'>Create lists such as Favorites or To Buy from My Library.</p>}
            </div></div>
          </fieldset>
        </div>
          <footer className='flex justify-end gap-3 border-t border-dr-border pt-4'>
            <Button secondary type='button' disabled={!!busy} onClick={onClose}>Cancel</Button>
            <Button primary type='submit' disabled={!!busy || !readyToSave} isLoading={saving} loadingColor='white' aria-busy={saving} aria-label={saving ? busy : undefined} className='min-w-28'>{book ? "Save changes" : queueManual ? "Add to queue" : "Save book"}</Button>
          </footer>
        </form>}
        </>}
      </div>
    </LibraryDialog>
  );
}