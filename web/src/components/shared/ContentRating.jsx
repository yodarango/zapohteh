/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { API_BASE } from "@constants";
import { authHeaders } from "@utils";
import { StarRating } from "./StarRating";

async function requestRating(path, options = {}) {
  const response = await fetch(`${API_BASE}/reviews/${path}`, { ...options, headers: authHeaders() });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) throw new Error(result?.errors || "Could not save your rating. Please try again.");
  return result.data.rating;
}

export function ContentRating({ contentType, contentId, byTitle = false, label = "Your rating" }) {
  const path = `${contentType}/${encodeURIComponent(contentId)}${byTitle ? "?byTitle=1" : ""}`;
  // Keyed children keep old requests from updating a newly navigated item.
  return <RatingEditor key={path} path={path} label={label} />;
}

function RatingEditor({ path, label }) {
  const [rating, setRating] = useState(null);
  const [draft, setDraft] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    requestRating(path, { signal: controller.signal }).then((value) => { setRating(value); setDraft(value); })
      .catch((err) => { if (err.name !== "AbortError") setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    const sync = (event) => {
      if (event.detail.path !== path) return;
      setRating(event.detail.rating); setDraft(event.detail.rating);
    };
    window.addEventListener("content-rating-saved", sync);
    return () => { controller.abort(); window.removeEventListener("content-rating-saved", sync); };
  }, [path, attempt]);

  const save = async (event, clear = false) => {
    event.preventDefault(); if (saving || loading) return;
    if (!clear && (!Number.isFinite(draft) || draft < 1 || draft > 5 || Math.abs(draft * 10 - Math.round(draft * 10)) > 1e-9)) {
      setError("Choose 1.0 to 5.0 in increments of 0.1."); return;
    }
    setSaving(true); setError(""); setMessage("");
    try {
      const value = await requestRating(path, clear ? { method: "DELETE" } : { method: "PUT", body: JSON.stringify({ rating: draft }) });
      setRating(value); setDraft(value); setMessage(clear ? "Rating removed" : "Rating saved");
      window.dispatchEvent(new CustomEvent("content-rating-saved", { detail: { path, rating: value } }));
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  };

  return <form onSubmit={save} className='space-y-1.5' aria-label={label}>
    <span className='block text-xs font-medium text-dr-text-muted'>{label}</span>
    <div className='flex flex-wrap items-center gap-2'>
      <StarRating value={draft} onChange={(value) => { setDraft(value); setMessage(""); setError(""); }} disabled={loading || saving} label={label} />
      <button type='submit' disabled={loading || saving || draft == null || draft === rating} className='rounded-lg px-2 py-1 text-xs font-semibold text-dr-accent hover:bg-dr-accent-light disabled:opacity-40'>{saving ? "Saving…" : "Save"}</button>
      {rating !== null && <button type='button' disabled={saving || loading} onClick={(event) => save(event, true)} className='rounded-lg px-2 py-1 text-xs text-dr-text-muted hover:text-dr-danger disabled:opacity-40'>Clear</button>}
    </div>
    {loading && <p role='status' className='text-xs text-dr-text-muted'>Loading rating…</p>}
    {message && <p role='status' className='text-xs text-dr-text-muted'>{message}</p>}
    {error && <p role='alert' className='text-xs text-dr-danger'>{error} <button type='button' onClick={() => setAttempt((value) => value + 1)} className='underline'>Retry</button></p>}
  </form>;
}