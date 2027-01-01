import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { API_BASE, API_GET_SUBJECTS, ROUTE_AUDIBLES, ROUTE_CREATE } from "@constants";
import { CompletionButton, ContentRating, ContentCardBadge, ContentCardLinks, AudibleDuration, AudibleProgress, SubjectTagMarquee, useContentSelection } from "@components/shared";
import { ConfirmationModal, Tooltip } from "@ds";
import { authHeaders, useGet, usePreserveScroll } from "@utils";
import { useContentFilters } from "../useContentFilters";
import { FilterSyncStatus } from "../FilterSyncStatus";
import { ContentFilters, ContentTabs } from "../ContentFilters";
import { BulkActions } from "../BulkActions";
import { matchesContentFilters, parseContentFilters, parseContentSorts, sortContentItems } from "../contentFilterUtils";
import { bulkStatusPatch, revertPatch } from "../bulkChanges";
import { AudibleEditModal } from "./AudibleEditModal";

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
  const [editingAudible, setEditingAudible] = useState(null);
  const { values: filters, update: updateFilter, ready: filtersReady, error: filterError, retry: retryFilters } = useContentFilters("audibles", { query: "" });
  const selection = useContentSelection();
  const [activeTab, setActiveTab] = useState("all");
  const query = typeof filters.query === "string" ? filters.query : "";
  // Keep the viewport on the filter input when a filter commit re-renders the
  // audible list below (the browser can otherwise jump to the bottom).
  usePreserveScroll(query);
  const { data: subjectsData, loading: subjectsLoading, error: subjectsError, refetch: refetchSubjects } = useGet({ url: API_GET_SUBJECTS, avoidFirstFetch: true });
  const subjects = Array.isArray(subjectsData) ? subjectsData : [];
  // Fetch subjects on demand: the first time the subject filter popup or the bulk
  // subject picker needs them, instead of when the page first renders.
  const ensureSubjects = useCallback(() => {
    if (subjectsData || subjectsLoading) return;
    refetchSubjects();
  }, [subjectsData, subjectsLoading, refetchSubjects]);
  const openAudibleEdit = useCallback((item) => {
    ensureSubjects();
    setEditingAudible(item);
  }, [ensureSubjects]);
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
  const namedItems = items.map((item) => ({ ...item, name: item.title }));
  const matchingItems = namedItems.filter((item) => matchesContentFilters({ ...item, started: item.listeningStarted }, parsed, subjects, { allowSort: true }));
  const filteredItems = sortContentItems(
    matchingItems.filter((item) => activeTab === "all" || item.materialType === activeTab),
    sortClauses.some((clause) => clause.field) ? sortClauses : [],
  );
  const audibleTabCounts = Object.fromEntries(
    AUDIBLE_TABS.map((tab) => [tab.value, tab.value === "all" ? matchingItems.length : matchingItems.filter((item) => item.materialType === tab.value).length]),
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
    <div className={selection.selecting ? "sticky top-[72px] z-20 bg-dr-bg pb-3" : undefined}>
      <header className='mb-6 flex items-center gap-2'><h1 className='text-2xl font-bold text-dr-text'>Audibles</h1><Link to={`${ROUTE_CREATE}/audibles`} aria-label='Add audible' title='Add audible' className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-accent hover:bg-dr-accent-light'><ion-icon name='add-outline' className='text-2xl' aria-hidden='true' /></Link>{selection.selecting && selection.selected.size > 0 && <BulkActions entity='audibles' items={selectedAudibles} subjects={subjects} onOptimisticChange={applyAudibleOptimistic} onComplete={() => selection.finish()} />}</header>
      <div className='mb-4'><ContentTabs label='Audible types' value={activeTab} onChange={setActiveTab} options={AUDIBLE_TABS.map((tab) => ({ ...tab, label: `${tab.label} (${audibleTabCounts[tab.value] ?? 0})` }))} /></div>
      <div className='mb-4'><ContentFilters label='Filter audibles' value={query} onChange={(value) => updateFilter("query", value)} subjects={subjects} subjectsLoading={subjectsLoading} onNeedSubjects={ensureSubjects} allowSort selectionPhase={selection.phase} onCycleSelecting={() => selection.cycleSelecting(filteredItems.map((item) => item.id))} /></div>
    </div>
    <FilterSyncStatus error={filterError} retry={retryFilters} />
    {subjectsError && <p role='alert' className='mb-4 text-dr-danger'>Could not load subjects: {String(subjectsError)}</p>}
    {error && <p role='alert' className='mb-4 text-dr-danger'>{error}</p>}
    {loading ? <p role='status'>Loading audibles…</p> : !filteredItems.length ? <p className='text-dr-text-muted'>{items.length ? "No audibles match your search or filters." : "No audibles yet. Upload an audio file to get started."}</p> : <div className='grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5' onClickCapture={selection.selectCapture}>
      {filteredItems.map((item) => <article key={item.id} data-select-id={item.id} className={selection.cardClass(item.id, "flex min-w-0 flex-col rounded-xl")}>
        <div className='relative aspect-square overflow-hidden rounded-xl bg-dr-accent-light'>
          <Link to={`${ROUTE_AUDIBLES}/${item.id}/audioplayer`} aria-label={`Play ${item.title}`} className='flex h-full w-full items-center justify-center text-dr-accent hover:bg-dr-accent/10'>{item.coverImagePath ? <img src={assetUrl(item.coverImagePath)} alt='' className='h-full w-full object-cover' /> : <ion-icon name='headset-outline' className='text-6xl' aria-hidden='true' />}</Link>
          <CompletionButton kind='audible' id={item.id} initialCompleted={item.isRead} initialStarted={item.listeningStarted} className='absolute right-2 top-2 z-10' />
          <button type='button' onClick={(e) => { e.preventDefault(); e.stopPropagation(); openAudibleEdit(item); }} aria-label={`Edit ${item.title}`} title='Edit audible' className='absolute right-14 top-2 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white text-dr-accent shadow-sm transition-colors hover:bg-dr-accent-light focus-visible:outline-2 focus-visible:outline-dr-accent'><ion-icon name='create-outline' className='text-xl' aria-hidden='true' /></button>
          <ContentCardBadge label={item.materialType} className='right-2 top-14' />
        </div>
        <Tooltip align='auto' className='mt-2 w-full min-w-0 font-semibold text-dr-text' hoverTrigger={<span tabIndex={0} className='block w-full truncate'>{item.title}</span>}>{item.title}</Tooltip>
        {item.authorReviewRequired ? <button type='button' onClick={(e) => { e.preventDefault(); e.stopPropagation(); openAudibleEdit(item); }} className='mt-1 self-start rounded-lg bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900'>To review: add author</button> : <p className='truncate text-sm text-dr-text-muted'>{item.author}</p>}
        <AudibleProgress durationSeconds={item.durationSeconds} positionSeconds={item.positionSeconds || 0} completed={!!item.isRead} />
        <SubjectTagMarquee subjects={(item.subjectIds || []).map((id) => subjects.find((entry) => entry.id === id)).filter(Boolean)} className='mt-2 text-sm' />
        <ContentRating contentType='audible' contentId={item.id} label={`Your rating for ${item.title}`} initialRating={item.rating} />
        <div className='mt-auto flex items-center justify-start gap-1 pt-2'>
          <ContentCardLinks kind='audible' id={item.id} title={item.title} links={item.links} />
          <button type='button' className='flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-dr-danger shadow-none focus-visible:outline-2 focus-visible:outline-dr-danger' onClick={() => setDeleting(item)} aria-label={`Delete ${item.title}`} title={`Delete ${item.title}`}><ion-icon name='trash-outline' className='text-lg' aria-hidden='true' /></button>
          <AudibleDuration durationSeconds={item.durationSeconds} />
        </div>
      </article>)}
    </div>}
    <ConfirmationModal open={!!deleting} onClose={() => setDeleting(null)} onConfirm={deleteAudible} title='Delete audible' message={deleting ? `Delete "${deleting.title}"? This action cannot be undone.` : ""} confirmText='Delete' confirmVariant='danger' isLoading={deleteBusy} />
    {editingAudible && (
      <AudibleEditModal
        item={editingAudible}
        categories={subjects}
        onClose={() => setEditingAudible(null)}
        onSaved={(updated) => {
          setItems((current) => current.map((entry) => String(entry.id) === String(editingAudible.id) ? { ...entry, ...updated } : entry));
        }}
      />
    )}
  </main>;
}
