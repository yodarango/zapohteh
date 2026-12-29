import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { API_BASE, API_GET_SUBJECTS, ROUTE_AUDIBLES, ROUTE_CREATE, ROUTE_CREATE_QUEUE } from "@constants";
import { AuthorInput, CategoryTree, CompletionButton, ContentRating, ContentLinks, ContentCardBadge, ContentCardLinks, AudibleDuration, AudibleProgress, SubjectTagMarquee, useContentSelection } from "@components/shared";
import { Button, ConfirmationModal, FileInput, Input, Select, Switch, SwitchInfo, Tabs, TabItem, Tooltip } from "@ds";
import { authHeaders, useGet } from "@utils";
import { libraryRequest } from "../library/libraryApi";
import { useContentFilters } from "../useContentFilters";
import { FilterSyncStatus } from "../FilterSyncStatus";
import { ContentFilters, ContentTabs } from "../ContentFilters";
import { BulkActions } from "../BulkActions";
import { matchesContentFilters, parseContentFilters, parseContentSorts, sortContentItems } from "../contentFilterUtils";
import { bulkStatusPatch, revertPatch } from "../bulkChanges";

const assetUrl = (path) => path?.startsWith("/data/") ? `${API_BASE.replace(/\/api\/?$/, "")}${path}` : path;

const AUDIBLE_TABS = [
  { value: "all", label: "All", icon: "grid-outline" },
  { value: "book", label: "Book", icon: "book-outline" },
  { value: "article", label: "Article", icon: "newspaper-outline" },
  { value: "blog", label: "Blog", icon: "globe-outline" },
];

async function audibleRequest(path = "", options = {}) {
  const response = await fetch(`${API_BASE}/audibles${path}`, { ...options, headers: authHeaders(options.body instanceof FormData ? null : "application/json") });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) throw new Error(result?.errors || result?.error || "Could not process audible request.");
  return result.data;
}

export function AudiblesView() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const { values: filters, update: updateFilter, ready: filtersReady, error: filterError, retry: retryFilters } = useContentFilters("audibles", { query: "" });
  const selection = useContentSelection();
  const [activeTab, setActiveTab] = useState("all");
  const query = typeof filters.query === "string" ? filters.query : "";
  const { data: subjectsData, loading: subjectsLoading, error: subjectsError, refetch: refetchSubjects } = useGet({ url: API_GET_SUBJECTS, avoidFirstFetch: true });
  const subjects = Array.isArray(subjectsData) ? subjectsData : [];
  // Fetch subjects on demand: the first time the subject filter popup or the bulk
  // subject picker needs them, instead of when the page first renders.
  const ensureSubjects = useCallback(() => {
    if (subjectsData || subjectsLoading) return;
    refetchSubjects();
  }, [subjectsData, subjectsLoading, refetchSubjects]);
  useEffect(() => {
    if (selection.selecting) ensureSubjects();
  }, [selection.selecting, ensureSubjects]);
  const parsed = parseContentFilters(query);
  const sortClauses = parseContentSorts(parsed);
  const applyAudibleOptimistic = (item, change) => {
    const id = String(item.id);
    if (change.action === "delete") {
      setItems((current) => current.filter((entry) => String(entry.id) !== id));
      return () => setItems((current) => (current.some((entry) => String(entry.id) === id) ? current : [item, ...current]));
    }
    const patch = change.action === "status" ? bulkStatusPatch(item, change.status, "listeningStarted")
      : change.action === "subjects" ? { subjectIds: change.subjectIds }
        : null;
    if (!patch) return undefined;
    setItems((current) => current.map((entry) => (String(entry.id) === id ? { ...entry, ...patch } : entry)));
    const restore = revertPatch(item, patch);
    return () => setItems((current) => current.map((entry) => (String(entry.id) === id ? { ...entry, ...restore } : entry)));
  };
  const filteredItems = sortContentItems(
    items
      .map((item) => ({ ...item, name: item.title }))
      .filter((item) => (activeTab === "all" || item.materialType === activeTab) && matchesContentFilters({ ...item, started: item.listeningStarted }, parsed, subjects, { allowSort: true })),
    sortClauses.some((clause) => clause.field) ? sortClauses : [],
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    audibleRequest("", { signal: controller.signal }).then(setItems).catch((err) => { if (err.name !== "AbortError") setError(err.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const sync = (event) => {
      if (event.detail.kind !== "audible") return;
      setItems((current) => current.map((item) => String(item.id) === String(event.detail.id) ? { ...item, isRead: event.detail.completed, finishedAt: event.detail.completed ? (item.finishedAt || (event.detail.firstCompletion ? new Date().toISOString() : null)) : null } : item));
    };
    window.addEventListener("asset-completion-saved", sync);
    return () => window.removeEventListener("asset-completion-saved", sync);
  }, []);
  const deleteAudible = async () => {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    setError("");
    try {
      await audibleRequest(`/${deleting.id}`, { method: "DELETE" });
      setItems((current) => current.filter((item) => item.id !== deleting.id));
      setDeleting(null);
    } catch (err) { setError(err.message); setDeleting(null); }
    finally { setDeleteBusy(false); }
  };
  if (!filtersReady) return filterError ? <FilterSyncStatus error={filterError} retry={retryFilters} /> : <p role='status' className='py-12 text-center text-dr-text-muted'>Loading saved filters…</p>;
  const selectedAudibles = items.filter((item) => selection.selected.has(String(item.id)));
  return <main className='mx-auto max-w-7xl p-5 sm:p-8'>
    <header className='mb-6 flex items-center gap-2'><h1 className='text-2xl font-bold text-dr-text'>Audibles</h1><Link to={`${ROUTE_CREATE}/audibles`} aria-label='Add audible' title='Add audible' className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-accent hover:bg-dr-accent-light'><ion-icon name='add-outline' className='text-2xl' aria-hidden='true' /></Link>{selection.selecting && selection.selected.size > 0 && <BulkActions entity='audibles' items={selectedAudibles} subjects={subjects} onOptimisticChange={applyAudibleOptimistic} onComplete={() => selection.finish()} />}</header>
    <div className='mb-4'><ContentTabs label='Audible types' value={activeTab} onChange={setActiveTab} options={AUDIBLE_TABS} /></div>
    <div className='mb-4'><ContentFilters label='Filter audibles' value={query} onChange={(value) => updateFilter("query", value)} subjects={subjects} subjectsLoading={subjectsLoading} onNeedSubjects={ensureSubjects} allowSort selectionPhase={selection.phase} onCycleSelecting={() => selection.cycleSelecting(filteredItems.map((item) => item.id))} /></div>
    <FilterSyncStatus error={filterError} retry={retryFilters} />
    {subjectsError && <p role='alert' className='mb-4 text-dr-danger'>Could not load subjects: {String(subjectsError)}</p>}
    {error && <p role='alert' className='mb-4 text-dr-danger'>{error}</p>}
    {loading ? <p role='status'>Loading audibles…</p> : !filteredItems.length ? <p className='text-dr-text-muted'>{items.length ? "No audibles match your search or filters." : "No audibles yet. Upload an audio file to get started."}</p> : <div className='grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5' onClickCapture={selection.selectCapture}>
      {filteredItems.map((item) => <article key={item.id} data-select-id={item.id} className={selection.cardClass(item.id, "flex min-w-0 flex-col rounded-xl")}>
        <div className='relative aspect-square overflow-hidden rounded-xl bg-dr-accent-light'>
          <Link to={`${ROUTE_AUDIBLES}/${item.id}/audioplayer`} aria-label={`Play ${item.title}`} className='flex h-full w-full items-center justify-center text-dr-accent hover:bg-dr-accent/10'>{item.coverImagePath ? <img src={assetUrl(item.coverImagePath)} alt='' className='h-full w-full object-cover' /> : <ion-icon name='headset-outline' className='text-6xl' aria-hidden='true' />}</Link>
          <CompletionButton kind='audible' id={item.id} initialCompleted={item.isRead} initialStarted={item.listeningStarted} className='absolute right-2 top-2 z-10' />
          <Link to={`${ROUTE_AUDIBLES}/${item.id}/edit`} aria-label={`Edit ${item.title}`} title='Edit audible' className='absolute right-14 top-2 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white text-dr-accent shadow-sm transition-colors hover:bg-dr-accent-light focus-visible:outline-2 focus-visible:outline-dr-accent'><ion-icon name='create-outline' className='text-xl' aria-hidden='true' /></Link>
          <ContentCardBadge label={item.materialType} className='right-2 top-14' />
        </div>
        <Tooltip align='auto' className='mt-2 w-full min-w-0 font-semibold text-dr-text' hoverTrigger={<span tabIndex={0} className='block w-full truncate'>{item.title}</span>}>{item.title}</Tooltip>
        {item.authorReviewRequired ? <Link to={`${ROUTE_AUDIBLES}/${item.id}/edit`} className='mt-1 self-start rounded-lg bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900'>To review: add author</Link> : <p className='truncate text-sm text-dr-text-muted'>{item.author}</p>}
        <AudibleProgress id={item.id} positionSeconds={item.positionSeconds || 0} completed={!!item.isRead} />
        <SubjectTagMarquee subjects={(item.subjectIds || []).map((id) => subjects.find((entry) => entry.id === id)).filter(Boolean)} className='mt-2 text-sm' />
        <ContentRating contentType='audible' contentId={item.id} label={`Your rating for ${item.title}`} initialRating={item.rating} />
        <div className='mt-auto flex items-center justify-start gap-1 pt-2'>
          <ContentCardLinks kind='audible' id={item.id} title={item.title} links={item.links} />
          <button type='button' className='flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-dr-danger shadow-none focus-visible:outline-2 focus-visible:outline-dr-danger' onClick={() => setDeleting(item)} aria-label={`Delete ${item.title}`} title={`Delete ${item.title}`}><ion-icon name='trash-outline' className='text-lg' aria-hidden='true' /></button>
          <AudibleDuration id={item.id} />
        </div>
      </article>)}
    </div>}
    <ConfirmationModal open={!!deleting} onClose={() => setDeleting(null)} onConfirm={deleteAudible} title='Delete audible' message={deleting ? `Delete "${deleting.title}"? This action cannot be undone.` : ""} confirmText='Delete' confirmVariant='danger' isLoading={deleteBusy} />
  </main>;
}

export function AudibleFormView() {
  const { id } = useParams(); const navigate = useNavigate();
  const [categories, setCategories] = useState([]); const [title, setTitle] = useState(""); const [author, setAuthor] = useState(""); const [materialType, setMaterialType] = useState(""); const [subjectIds, setSubjectIds] = useState([]); const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [tab, setTab] = useState(0); const [zip, setZip] = useState(null); const [createVirtual, setCreateVirtual] = useState(false); const [importMessage, setImportMessage] = useState("");
  const [link, setLink] = useState(""); const [textFile, setTextFile] = useState(null);
  const zipInput = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([libraryRequest("", { signal: controller.signal }), id ? audibleRequest("", { signal: controller.signal }) : Promise.resolve([])]).then(([library, items]) => {
      setCategories(library.categories);
      if (id) { const item = items.find((entry) => String(entry.id) === id); if (!item) throw new Error("Audible not found."); setTitle(item.title); setAuthor(item.author || ""); setMaterialType(item.materialType); setSubjectIds(item.subjectIds || []); }
    }).catch((err) => { if (err.name !== "AbortError") setError(err.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id]);
  const submit = async (event) => {
    event.preventDefault(); setError("");
    if (!id && tab === 2) {
      setBusy(true);
      try {
        await audibleRequest("/from-link", { method: "POST", body: JSON.stringify({ url: link.trim(), title: title.trim(), author: author.trim() }) });
        setLink(""); setImportMessage("Narration started. Follow its progress in the creation queue on the Create page.");
      } catch (err) { setError(err.message); } finally { setBusy(false); }
      return;
    }
    if (!id && tab === 1) {
      if (!zip || zip.size > 150 * 1024 * 1024) { setError("Choose a Tanjreen ZIP file up to 150 MB."); return; }
      setBusy(true);
      try {
        const body = new FormData(); body.append("file", zip); body.append("author", author.trim()); body.append("createVirtual", String(createVirtual));
        const result = await audibleRequest("/tanjreen", { method: "POST", body });
        setImportMessage(result.warning || (createVirtual ? "Audible created. The Virtual has been queued; check creation jobs on the Virtual import page." : "Audible created."));
        setZip(null);
        if (zipInput.current) zipInput.current.value = "";
      } catch (err) { setError(err.message); } finally { setBusy(false); }
      return;
    }
    if (!materialType) { setError("Choose a type."); return; }
    if (!id && (!file || file.size === 0 || file.size > 100 * 1024 * 1024)) { setError("Choose an audio file up to 100 MB."); return; }
    if (!id && (!textFile || textFile.size === 0 || textFile.size > 25 * 1024 * 1024)) { setError("Choose a narration text file up to 25 MB."); return; }
    setBusy(true);
    try {
      if (id) await audibleRequest(`/${id}`, { method: "PUT", body: JSON.stringify({ title: title.trim(), author: author.trim(), materialType, subjectIds }) });
      else { const body = new FormData(); body.append("title", title.trim()); body.append("author", author.trim()); body.append("materialType", materialType); subjectIds.forEach((subjectId) => body.append("subjectIds", String(subjectId))); body.append("file", file); body.append("text", textFile); await audibleRequest("", { method: "POST", body }); }
      navigate(ROUTE_AUDIBLES);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return <main className='mx-auto max-w-2xl p-5 sm:p-8'><Link to={ROUTE_AUDIBLES} className='text-sm text-dr-accent'>Back to audibles</Link><h1 className='my-5 text-2xl font-bold'>{id ? "Edit audible" : "Create audible"}</h1>{error && <p role='alert' className='mb-4 text-dr-danger'>{error}</p>}{importMessage && <p role='status' className='mb-4 text-dr-text'>{importMessage} {tab === 2 && <Link to={ROUTE_CREATE_QUEUE} className='font-semibold text-dr-accent underline'>Open creation queue</Link>}</p>}{loading ? <p>Loading…</p> : <>
    {!id && <Tabs aria-label='Audible creation method' activeIndex={tab} onChange={(value) => { if (!busy) { setTab(value); setError(""); setImportMessage(""); } }}><TabItem>Manual entry</TabItem><TabItem>From Tanjreen</TabItem><TabItem>From link</TabItem></Tabs>}
    {!id && tab === 1 ? <form onSubmit={submit} className='space-y-5'>
      <p className='text-sm text-dr-text-muted'>Upload a finished Tanjreen ZIP with its audio, text, cover and description. The description and your subjects are sent to the AI provider to select one subject. The audible type will be Book.</p>
      <div className='block space-y-1'><span className='font-semibold'>Tanjreen ZIP * (150 MB maximum)</span><FileInput ref={zipInput} id='audible-form-zip-upload' accept='.zip,application/zip' required label='Click or drop a Tanjreen ZIP' disabled={busy} onDrop={(files) => { setZip(files[0] || null); setImportMessage(""); }} onChange={(event) => { setZip(event.target.files?.[0] || null); setImportMessage(""); }} /></div>
      <label className='block space-y-1'><span className='font-semibold'>Author</span><AuthorInput maxLength={500} value={author} onChange={(event) => setAuthor(event.target.value)} placeholder='Required to complete review' disabled={busy} /><span className='text-sm text-dr-text-muted'>Without an author, this audible remains marked to review.</span></label>
      <div className='flex items-center gap-3 text-sm'><SwitchInfo title='Virtual' label='About creating a virtual' description='Also create a Virtual lesson from the original recording so it can be studied as a course.'><Switch id='tanjreen-create-virtual' size='small' checked={createVirtual} onChange={setCreateVirtual} disabled={busy} /></SwitchInfo><label htmlFor='tanjreen-create-virtual'>Create virtual from original</label></div>
      <Button primary type='submit' disabled={busy || !zip}>{busy ? "Importing…" : "Import audible"}</Button>
    </form> : !id && tab === 2 ? <form onSubmit={submit} className='space-y-5'>
      <p className='text-sm text-dr-text-muted'>Send a public web page to Tanjreen for narration. The finished audio is saved as an Article; you can edit its details later.</p>
      <label className='block space-y-1'><span className='font-semibold'>Web page link *</span><Input required type='url' maxLength={4096} value={link} onChange={(event) => setLink(event.target.value)} placeholder='https://example.com/article' disabled={busy} /></label>
      <label className='block space-y-1'><span className='font-semibold'>Name (optional)</span><Input maxLength={500} value={title} onChange={(event) => setTitle(event.target.value)} placeholder='Defaults to the page title' disabled={busy} /></label>
      <label className='block space-y-1'><span className='font-semibold'>Author (optional)</span><AuthorInput maxLength={500} value={author} onChange={(event) => setAuthor(event.target.value)} placeholder='Required to complete review' disabled={busy} /></label>
      <Button primary type='submit' disabled={busy}>{busy ? "Starting…" : "Create audible"}</Button>
    </form> : <form onSubmit={submit} className='space-y-5'>
    <Select label='Type *' placeholder='Choose a type' value={materialType} onChange={setMaterialType} disabled={busy} options={[{ value: "book", label: "Book" }, { value: "article", label: "Article" }, { value: "blog", label: "Blog" }]} />
    <label className='block space-y-1'><span className='font-semibold'>Name {id ? "*" : "(optional)"}</span><Input required={!!id} maxLength={500} value={title} onChange={(event) => setTitle(event.target.value)} placeholder='Defaults to the filename' disabled={busy} /></label>
    <label className='block space-y-1'><span className='font-semibold'>Author</span><AuthorInput maxLength={500} value={author} onChange={(event) => setAuthor(event.target.value)} placeholder='Required to complete review' disabled={busy} /><span className='text-sm text-dr-text-muted'>Without an author, this audible remains marked to review.</span></label>
    <fieldset disabled={busy} className='space-y-2'><legend className='font-semibold'>Subjects</legend>{categories.length ? <CategoryTree categories={categories} selectedIds={subjectIds} onToggle={(value) => setSubjectIds((current) => current.includes(value) ? current.filter((id) => id !== value) : [...current, value])} disabled={busy} /> : <p className='text-sm text-dr-text-muted'>Create subjects in Organization to organize audibles.</p>}</fieldset>
    {!id && <div className='block space-y-1'><span className='font-semibold'>Audio file * (100 MB maximum)</span><FileInput id='audible-form-audio-upload' accept='audio/*,.mp3,.m4a,.wav,.ogg,.flac' required label='Click or drop an audio file' disabled={busy} onDrop={(files) => setFile(files[0] || null)} onChange={(event) => setFile(event.target.files?.[0] || null)} /></div>}
    {!id && <div className='block space-y-1'><span className='font-semibold'>Narration text * (UTF-8, 25 MB maximum)</span><FileInput id='audible-form-text-upload' accept='.txt,.md,text/plain,text/markdown' required label='Click or drop a narration text file' hint='Upload the text corresponding to this recording.' disabled={busy} onDrop={(files) => setTextFile(files[0] || null)} onChange={(event) => setTextFile(event.target.files?.[0] || null)} /></div>}
    {id && <ContentLinks kind='audible' id={id} />}
    <Button primary type='submit' disabled={busy}>{busy ? "Saving…" : "Save audible"}</Button>
  </form>}</>}</main>;
}