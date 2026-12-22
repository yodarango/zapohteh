import { useEffect, useState } from "react";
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
export function CreationQueue({ jobs, error, navigate, onRefresh }) {
  const [actionError, setActionError] = useState("");
  const [acting, setActing] = useState(null);
  const [tab, setTab] = useState("all");
  const activeTab = QUEUE_TABS[tab] ? tab : "all";
  const tabOptions = Object.entries(QUEUE_TABS).map(([value, option]) => ({
    value,
    label: `${option.label} (${jobs.filter((job) => option.match(job.status)).length})`,
    icon: option.icon,
  }));
  const visibleJobs = jobs.filter((job) => QUEUE_TABS[activeTab].match(job.status));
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
  return <aside className='rounded-2xl border border-dr-border bg-dr-surface-light p-4 lg:sticky lg:top-4 lg:self-start' aria-label='Creation queue'>
    <div className='flex items-center justify-between gap-2'><div><h2 className='text-lg font-semibold text-dr-text'>Creation queue</h2><p className='text-xs text-dr-text-muted'>Your jobs across all devices</p></div><button type='button' aria-label='Refresh queue' onClick={onRefresh} className='rounded-lg p-2 text-dr-text-muted hover:text-dr-accent'><ion-icon name='refresh-outline' className='text-xl' /></button></div>
    {(error || actionError) && <p role='alert' className='mt-3 text-sm text-dr-danger'>{actionError || error}</p>}
    <div className='mt-3'><ContentTabs label='Creation queue status' value={activeTab} onChange={setTab} options={tabOptions} /></div>
    {!error && !jobs.length && <p className='mt-4 text-sm text-dr-text-muted'>No creation jobs yet.</p>}
    {!error && jobs.length > 0 && !visibleJobs.length && <p className='mt-4 text-sm text-dr-text-muted'>No {QUEUE_TABS[activeTab].label.toLowerCase()} jobs.</p>}
    {visibleJobs.length > 0 && <ol className='mt-3 max-h-[70vh] space-y-3 overflow-y-auto' aria-label='Creation jobs'>
      {visibleJobs.map((job) => {
        const [label, icon, color] = statuses[job.status] || [job.status, "help-circle-outline", "text-dr-text-muted"];
        const narration = job.type === "narration";
        const audibleLink = job.type === "audible-link";
        const kind = job.source === "book" ? "Book" : isVirtualSource(job.source) ? "Virtual" : "Course";
        const key = `${job.type || "creation"}:${job.id}`;
        const busy = acting === key;
        const terminal = ["succeeded", "failed", "interrupted", "canceled"].includes(job.status);
        const createdAt = formatTaskDateTime(job.createdAt);
        return <li key={key} className='rounded-xl border border-dr-border bg-dr-surface p-3 text-sm'>
          <div className='flex items-start justify-between gap-3'>
            <div className='flex min-w-0 items-start gap-3'>
              {job.source === "book" && job.bookHasCover && <BookJobCover jobId={job.id} alt={`Submitted cover for ${job.title || "book"}`} />}
              <div className='min-w-0'>
                <p className='text-xs font-medium text-dr-text-muted'>{audibleLink ? "Audible from link" : narration ? "Virtual narration" : kind}</p>
                <p className='break-words font-semibold text-dr-text'>{job.courseTitle || job.title || (audibleLink ? "Web page narration" : "Untitled")}</p>
                {job.bookReference && <p className='mt-1 break-words text-xs text-dr-text-muted'><span className='font-medium'>Reference:</span> {job.bookReference}</p>}
                {createdAt && <p className='mt-1 text-xs text-dr-text-muted'>{createdAt}</p>}
              </div>
            </div>
            <span className={`flex shrink-0 items-center gap-1 text-xs font-semibold ${color}`}><ion-icon name={icon} aria-hidden='true' />{label}</span>
          </div>
          {job.detail && <p className='mt-2 text-xs text-dr-text-muted'>{job.detail}</p>}
          {job.phase && job.status === "running" && !job.detail && <p className='mt-2 text-xs capitalize text-dr-text-muted'>{job.phase}</p>}
          {(narration || audibleLink) && job.status === "running" && <div className='mt-2'><div className='flex justify-between gap-2 text-xs text-dr-text-muted'><span>{job.progress}% complete</span><span>{Number.isFinite(job.remainingSeconds) ? job.remainingSeconds < 60 ? `~${job.remainingSeconds}s left` : `~${Math.ceil(job.remainingSeconds / 60)} min left` : "Estimating time left…"}</span></div><progress aria-label='Narration progress' className='mt-1 h-2 w-full accent-dr-success' max='100' value={job.progress} /></div>}
          {job.chapters?.length > 0 && <p className='mt-2 text-xs text-dr-text-muted'>{job.completed?.length || 0} of {job.chapters.length} chapters completed</p>}
          {job.warning && <p className='mt-2 text-xs text-dr-text-muted'>{job.warning}</p>}
          {Object.keys(job.steps || {}).length > 0 && <ul className='mt-2 space-y-1 text-xs'>{Object.entries(job.steps).map(([name, step]) => <li key={name} className={step.status === "failed" ? "text-dr-danger" : "text-dr-text-muted"}><span className='capitalize'>{name.replaceAll("_", " ")}</span>: {step.status}{step.error ? ` — ${step.error}` : ""}{job.status === "failed" && step.status === "failed" && <button type='button' disabled={busy} className='ml-2 font-semibold text-dr-accent underline' onClick={() => action(job, "retry-step", name)}>Retry step</button>}</li>)}</ul>}
          {!Object.keys(job.steps || {}).length && Object.entries(job.stepErrors || {}).map(([step, message]) => <p key={step} className='mt-2 text-xs text-dr-danger'><span className='capitalize'>{step}</span> failed: {message}</p>)}
          {job.status === "failed" && job.phase && <p className='mt-2 text-xs text-dr-text-muted'>Last active step: {job.phase}</p>}
          {job.error && <p className='mt-2 text-xs text-dr-danger'>{job.error}</p>}
          {job.status === "paused" && job.duplicate && <div className='mt-2 rounded-lg border border-dr-warning/40 bg-dr-warning/10 p-2 text-xs text-dr-text'>
            <p className='font-semibold'>Possible duplicate</p>
            <p className='mt-1'>Matches {job.duplicate.id ? "your library book" : "another queued book"}: <span className='font-semibold'>{job.duplicate.title}</span>{job.duplicate.author ? ` by ${job.duplicate.author}` : ""}{job.duplicate.publicationDate ? ` (${job.duplicate.publicationDate})` : ""}</p>
            {job.duplicate.matchedOn?.length > 0 && <p className='mt-1 text-dr-text-muted'>Same {job.duplicate.matchedOn.join(" and ")}</p>}
            {job.duplicate.id && <button type='button' className='mt-1 font-semibold text-dr-accent' onClick={() => navigate(bookPath({ id: job.duplicate.id, title: job.duplicate.title || "book" }))}>View existing book</button>}
          </div>}
          <div className='mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs font-semibold'>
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
  </aside>;
}