import { useEffect, useRef, useState } from "react";
import { API_BASE, ROUTE_AUDIBLES, bookPath, isVirtualSource, lessonPath } from "@constants";
import { authHeaders, formatTaskDateTime } from "@utils";
import { ContentTabs } from "@views/ContentFilters";

// Fetch a book job's submitted cover picture with the auth header and show it as
// a small aspect-preserving thumbnail so queue items are recognizable.
/* eslint-disable react/prop-types */
function BookJobCover({ jobId, alt }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl;
    fetch(`${API_BASE}/creation-jobs/${jobId}/cover`, { headers: authHeaders(), signal: controller.signal })
      .then((response) => {
        if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) throw new Error("Cover unavailable");
        return response.blob();
      })
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => { if (!controller.signal.aborted) setUrl(""); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [jobId]);
  if (!url) return null;
  return <img src={url} alt={alt} style={{ width: 80, height: "auto" }} className='shrink-0 rounded-lg border border-dr-border bg-dr-bg object-contain' />;
}
/* eslint-enable react/prop-types */

// Group job statuses so the queue can be viewed by outcome.
const QUEUE_TABS = {
  all: { label: "All", icon: "grid-outline", match: () => true },
  active: { label: "In progress", icon: "sync-outline", match: (status) => ["queued", "paused", "running"].includes(status) },
  succeeded: { label: "Succeeded", icon: "checkmark-circle-outline", match: (status) => status === "succeeded" },
  failed: { label: "Failed", icon: "alert-circle-outline", match: (status) => ["failed", "interrupted", "canceled"].includes(status) },
};

const statuses = {
  queued: ["Waiting", "time-outline", "text-dr-text-muted"],
  paused: ["Needs confirmation", "help-circle-outline", "text-dr-warning"],
  running: ["In progress", "sync-outline", "text-dr-accent"],
  succeeded: ["Finished", "checkmark-circle-outline", "text-dr-success"],
  failed: ["Failed", "alert-circle-outline", "text-dr-danger"],
  interrupted: ["Interrupted", "warning-outline", "text-dr-danger"],
  canceled: ["Canceled", "close-circle-outline", "text-dr-text-muted"],
};

/* eslint-disable react/prop-types */
// Human-readable labels for each creation step, matching the backend's progress
// labels. Unknown steps fall back to a capitalized form of the underscored key.
const STEP_LABELS = {
  upload: "Preparing cover photograph",
  identify: "Identifying book and edition",
  extract: "Extracting source content",
  reserve: "Reserving content",
  original: "Saving original PDF",
  source_images: "Saving source images",
  clean: "Cleaning extracted text",
  translate: "Translating source",
  language: "Saving translation language",
  outline: "Generating chapter outline",
  initialize: "Preparing chapter storage",
  chapters: "Researching chapters",
  bibliography: "Saving bibliography",
  content: "Saving imported content",
  clean_status: "Recording cleanup",
  save: "Saving book for review",
  subjects: "Selecting subjects",
  manual_subjects: "Saving subjects",
  cover: "Creating cover",
  link: "Linking audible",
};

// Canonical process order so enumerated steps read in a logical sequence even
// though the backend serializes steps as an (alphabetically keyed) object.
const BOOK_STEP_ORDER = ["upload", "identify", "chapters", "save", "subjects", "cover"];
const COURSE_STEP_ORDER = [
  "extract", "reserve", "original", "source_images", "clean", "translate", "language",
  "outline", "initialize", "chapters", "bibliography", "content", "clean_status",
  "cover", "manual_subjects", "subjects", "link",
];

function stepLabel(name) {
  return STEP_LABELS[name] || name.replaceAll("_", " ").replace(/^\w/, (char) => char.toUpperCase());
}

function orderedSteps(job) {
  const order = job.source === "book" ? BOOK_STEP_ORDER : COURSE_STEP_ORDER;
  return Object.entries(job.steps || {}).sort(([a], [b]) => {
    const ai = order.indexOf(a);
    const bi = order.indexOf(b);
    if (ai === -1 && bi === -1) return a.localeCompare(b);
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });
}

// One step in the pipeline: a status circle (number when pending, spinner when
// running, icon when failed or succeeded), its label, and on failure the error
// indented underneath. Long text wraps instead of overflowing the card.
function StepRow({ name, step, index, busy, onRetry }) {
  const failed = step.status === "failed";
  let circle;
  if (step.status === "running") {
    circle = <span className='flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-dr-accent text-white'><ion-icon name='sync-outline' className='animate-spin text-base' aria-hidden='true' /></span>;
  } else if (failed) {
    circle = <span className='flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-dr-danger text-white'><ion-icon name='close' className='text-base' aria-hidden='true' /></span>;
  } else if (step.status === "succeeded") {
    circle = <span className='flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-dr-success text-white'><ion-icon name='checkmark' className='text-base' aria-hidden='true' /></span>;
  } else {
    circle = <span className='flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-dr-border bg-dr-bg text-dr-text'><span className='text-base font-semibold leading-none'>{index}</span></span>;
  }
  return <li className='min-w-0'>
    <div className='flex min-w-0 items-start gap-2'>
      {circle}
      <span className='min-w-0 flex-1 break-words text-base leading-6 text-dr-text'>
        {stepLabel(name)}
        {step.status === "running" && step.total > 0 && <span className='opacity-60'> ({step.done || 0}/{step.total})</span>}
      </span>
      {failed && onRetry && <button type='button' disabled={busy} onClick={onRetry} aria-label='Retry step' title='Retry step' className='flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-dr-accent transition-colors hover:bg-dr-accent-light disabled:opacity-50'><ion-icon name='refresh-outline' className='text-base' aria-hidden='true' /></button>}
    </div>
    {failed && step.error && <p className='ml-4 mt-1 break-words text-base leading-6 text-dr-danger'>{step.error}</p>}
  </li>;
}

export function CreationQueue({ jobs, error, navigate, onRefresh, hasMore, loadingMore, onLoadMore }) {
  const [actionError, setActionError] = useState("");
  const [acting, setActing] = useState(null);
  const [tab, setTab] = useState("all");
  const sentinelRef = useRef(null);
  const activeTab = QUEUE_TABS[tab] ? tab : "all";
  const tabOptions = Object.entries(QUEUE_TABS).map(([value, option]) => ({
    value,
    label: `${option.label} (${jobs.filter((job) => option.match(job.status)).length})`,
    icon: option.icon,
  }));
  const visibleJobs = jobs.filter((job) => QUEUE_TABS[activeTab].match(job.status));
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || loadingMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoadMore?.();
      },
      { rootMargin: "200px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, onLoadMore]);
  const action = async (job, name, step) => {
    const key = `${job.type || "creation"}:${job.id}`;
    setActing(key); setActionError("");
    try {
      const path = job.type === "narration" ? `virtual-narration-jobs/${encodeURIComponent(job.id)}/dismiss` : job.type === "audible-link" ? `audible-link-jobs/${encodeURIComponent(job.id)}/dismiss` : `creation-jobs/${job.id}/${name}`;
      const response = await fetch(`${API_BASE}/${path}`, { method: "POST", headers: authHeaders("application/json"), ...(step ? { body: JSON.stringify({ step }) } : {}) });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.errors || result.error || "Could not update job");
      await onRefresh();
    } catch (err) { setActionError(err.message); }
    finally { setActing(null); }
  };
  return <aside className='min-w-0' aria-label='Creation queue'>
    <div className='flex items-center gap-2'>
      <div className='min-w-0 flex-1'><ContentTabs label='Creation queue status' value={activeTab} onChange={setTab} options={tabOptions} /></div>
      <button type='button' aria-label='Refresh queue' onClick={onRefresh} className='rounded-lg p-2 text-dr-text-muted hover:text-dr-accent'><ion-icon name='refresh-outline' className='text-xl' /></button>
    </div>
    {(error || actionError) && <p role='alert' className='mt-3 text-base text-dr-danger'>{actionError || error}</p>}
    {!error && !jobs.length && <p className='mt-4 text-base text-dr-text-muted'>No creation jobs yet.</p>}
    {!error && jobs.length > 0 && !visibleJobs.length && <p className='mt-4 text-base text-dr-text-muted'>No {QUEUE_TABS[activeTab].label.toLowerCase()} jobs.</p>}
    {visibleJobs.length > 0 && <ol className='mt-3 space-y-3' aria-label='Creation jobs'>
      {visibleJobs.map((job) => {
        const [label, icon, color] = statuses[job.status] || [job.status, "help-circle-outline", "text-dr-text-muted"];
        const narration = job.type === "narration";
        const audibleLink = job.type === "audible-link";
        const kind = job.source === "book" ? "Book" : isVirtualSource(job.source) ? "Virtual" : "Course";
        const key = `${job.type || "creation"}:${job.id}`;
        const busy = acting === key;
        const terminal = ["succeeded", "failed", "interrupted", "canceled"].includes(job.status);
        const createdAt = formatTaskDateTime(job.createdAt);
        const steps = orderedSteps(job);
        const stepRows = steps.length ? steps : Object.entries(job.stepErrors || {}).map(([name, message]) => [name, { status: "failed", error: message }]);
        const hasFailedStep = stepRows.some(([, step]) => step.status === "failed");
        return <li key={key} className='rounded-xl border border-dr-border bg-dr-surface p-3 text-base'>
          <div className='flex items-start justify-between gap-3'>
            <div className='flex min-w-0 flex-1 items-start gap-3'>
              {job.source === "book" && job.bookHasCover && <BookJobCover jobId={job.id} alt={`Submitted cover for ${job.title || "book"}`} />}
              <div className='min-w-0 flex-1'>
                <p className='text-base font-medium text-dr-text-muted'>{audibleLink ? "Audible from link" : narration ? "Virtual narration" : kind}</p>
                <p className='break-words text-lg font-semibold text-dr-text'>{job.courseTitle || job.title || (audibleLink ? "Web page narration" : "Untitled")}</p>
                {job.bookReference && <p className='mt-1 break-words text-base text-dr-text-muted'><span className='font-medium'>Reference:</span> {job.bookReference}</p>}
                {createdAt && <p className='mt-1 text-base text-dr-text-muted'>{createdAt}</p>}
              </div>
            </div>
            <span className={`flex shrink-0 items-center gap-1 text-base font-semibold ${color}${job.status === "queued" ? " animate-blink-soft" : ""}`}><ion-icon name={icon} aria-hidden='true' className={job.status === "running" ? "animate-spin" : undefined} />{label}</span>
          </div>
          {(narration || audibleLink) && job.status === "running" && <div className='mt-2'><div className='flex justify-between gap-2 text-base text-dr-text-muted'><span>{job.progress}% complete</span><span>{Number.isFinite(job.remainingSeconds) ? job.remainingSeconds < 60 ? `~${job.remainingSeconds}s left` : `~${Math.ceil(job.remainingSeconds / 60)} min left` : "Estimating time left…"}</span></div><progress aria-label='Narration progress' className='mt-1 h-2 w-full accent-dr-success' max='100' value={job.progress} /></div>}
          {job.chapters?.length > 0 && <p className='mt-2 text-base text-dr-text-muted'>{job.completed?.length || 0} of {job.chapters.length} chapters completed</p>}
          {stepRows.length > 0 && <ol className='mt-3 space-y-2' aria-label='Creation steps'>
            {stepRows.map(([name, step], index) => <StepRow key={name} name={name} step={step} index={index + 1} busy={busy} onRetry={job.status === "failed" && step.status === "failed" ? () => action(job, "retry-step", name) : null} />)}
          </ol>}
          {job.error && (!stepRows.length || !hasFailedStep) && <p className='mt-2 break-words text-base text-dr-danger'>{job.error}</p>}
          {job.status === "paused" && job.duplicate && <div className='mt-2 break-words rounded-lg border border-dr-warning/40 bg-dr-warning/10 p-2 text-base text-dr-text'>
            <p className='font-semibold'>Possible duplicate</p>
            <p className='mt-1'>Matches {job.duplicate.id ? "your library book" : "another queued book"}: <span className='font-semibold'>{job.duplicate.title}</span>{job.duplicate.author ? ` by ${job.duplicate.author}` : ""}{job.duplicate.publicationDate ? ` (${job.duplicate.publicationDate})` : ""}</p>
            {job.duplicate.matchedOn?.length > 0 && <p className='mt-1 text-dr-text-muted'>Same {job.duplicate.matchedOn.join(" and ")}</p>}
            {job.duplicate.id && <button type='button' className='mt-1 font-semibold text-dr-accent' onClick={() => navigate(bookPath({ id: job.duplicate.id, title: job.duplicate.title || "book" }))}>View existing book</button>}
          </div>}
          <div className='mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm font-semibold'>
            {job.bookId && <button type='button' className='text-dr-accent' onClick={() => navigate(bookPath({ id: job.bookId, title: job.title || "book" }))}>View book</button>}
            {job.source !== "book" && job.courseTitle && <button type='button' className='text-dr-accent' onClick={() => navigate(lessonPath(job.courseTitle, job.source))}>Open {kind.toLowerCase()}</button>}
            {audibleLink && job.audibleId && <button type='button' className='text-dr-accent' onClick={() => navigate(ROUTE_AUDIBLES)}>View audibles</button>}
            {!narration && !audibleLink && ["failed", "interrupted"].includes(job.status) && <button type='button' disabled={busy} className='text-dr-accent' onClick={() => action(job, "retry")}>Retry failed steps</button>}
            {narration && job.status === "failed" && <span className='text-dr-text-muted'>Open the Virtual to narrate again.</span>}
            {audibleLink && job.status === "failed" && <span className='text-dr-text-muted'>Submit the link again to retry.</span>}
            {job.status === "paused" && <button type='button' disabled={busy} className='text-dr-accent' onClick={() => action(job, "proceed")}>Proceed anyway</button>}
            {["queued", "paused"].includes(job.status) && <button type='button' disabled={busy} className='text-dr-danger' onClick={() => action(job, "cancel")}>Cancel</button>}
            {terminal && <button type='button' disabled={busy} className='text-dr-text-muted' onClick={() => action(job, "dismiss")}>Dismiss</button>}
          </div>
        </li>;
      })}
    </ol>}
    {hasMore && (
      <>
        <div ref={sentinelRef} className='h-px' aria-hidden='true' />
        {loadingMore && <p className='mt-3 text-base text-dr-text-muted'>Loading more…</p>}
      </>
    )}
  </aside>;
}