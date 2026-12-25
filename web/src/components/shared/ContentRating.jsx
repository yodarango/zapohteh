/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { API_BASE } from "@constants";
import { Modal } from "@ds";
import { authHeaders } from "@utils";
import { StarRating } from "./StarRating";
import { isLinkedTarget, notifyLinkedCompletion, notifyLinkedRefresh } from "./linkedStatus";

async function requestRating(path, options = {}) {
  const response = await fetch(`${API_BASE}/reviews/${path}`, {
    ...options,
    headers: authHeaders(),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success)
    throw new Error(
      result?.errors || "Could not save your rating. Please try again.",
    );
  if (options.method === "PUT" || options.method === "DELETE") {
    if (result.data.completed) notifyLinkedCompletion(result.data.targets, true, { kind: "course", id: result.data.id, firstCompletion: result.data.firstCompletion });
    notifyLinkedRefresh(result.data.targets);
  }
  return result.data.rating;
}

export function ContentRating({
  contentType,
  contentId,
  byTitle = false,
  label = "Your rating",
  initialRating,
}) {
  const path = `${contentType}/${encodeURIComponent(contentId)}${byTitle ? "?byTitle=1" : ""}`;
  // Keyed children keep old requests from updating a newly navigated item.
  return <RatingEditor key={path} path={path} label={label} contentType={contentType} contentId={contentId} byTitle={byTitle} initialRating={initialRating} />;
}

function RatingEditor({ path, label, contentType, contentId, byTitle, initialRating }) {
  const seeded = initialRating !== undefined;
  const [rating, setRating] = useState(seeded ? initialRating : null);
  const [draft, setDraft] = useState(seeded ? initialRating : null);
  const [loading, setLoading] = useState(!seeded);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const origin = useRef({});
  const remotePending = useRef(false);
  const refreshPending = useRef(false);
  const ratingRef = useRef(rating);
  const draftRef = useRef(draft);
  const savingRef = useRef(false);
  const errorRef = useRef(error);
  ratingRef.current = rating;
  draftRef.current = draft;
  errorRef.current = error;

  useEffect(() => {
    let controller;
    let synced = false;
    if (seeded) {
      setLoading(false);
      setError("");
    } else {
      controller = new AbortController();
      setLoading(true);
      setError("");
      requestRating(path, { signal: controller.signal })
        .then((value) => {
          if (synced) return;
          setRating(value);
          setDraft(value);
        })
        .catch((err) => {
          if (err.name !== "AbortError") setError(err.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }
    const sync = (event) => {
      if (event.detail.path !== path || event.detail.origin === origin.current)
        return;
      synced = true;
      remotePending.current = !!event.detail.optimistic;
      if (!event.detail.optimistic) setRating(event.detail.rating);
      setDraft(event.detail.rating);
    };
    window.addEventListener("content-rating-saved", sync);
    return () => {
      controller?.abort();
      window.removeEventListener("content-rating-saved", sync);
    };
  }, [path, attempt, seeded]);

  useEffect(() => {
    const refresh = (event) => {
      // Title routes use a different identifier; refetch them conservatively.
      if (!byTitle && !isLinkedTarget(event.detail.targets, contentType, contentId)) return;
      if (savingRef.current || draftRef.current !== ratingRef.current) { refreshPending.current = true; return; }
      requestRating(path).then((value) => {
        if (savingRef.current || draftRef.current !== ratingRef.current) { refreshPending.current = true; return; }
        setRating(value); setDraft(value);
      }).catch(() => {});
    };
    window.addEventListener("linked-status-refresh", refresh);
    return () => window.removeEventListener("linked-status-refresh", refresh);
  }, [path, contentType, contentId, byTitle]);

  useEffect(() => {
    if (!refreshPending.current || saving || draft !== rating) return;
    refreshPending.current = false;
    requestRating(path).then((value) => {
      if (savingRef.current || draftRef.current !== ratingRef.current) { refreshPending.current = true; return; }
      setRating(value); setDraft(value);
    }).catch(() => {});
  }, [draft, rating, saving, path]);

  const save = async (value) => {
    const previous = rating;
    savingRef.current = true;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const saved = await requestRating(
        path,
        value === null
          ? { method: "DELETE" }
          : { method: "PUT", body: JSON.stringify({ rating: value }) },
      );
      setRating(saved);
      window.dispatchEvent(
        new CustomEvent("content-rating-saved", {
          detail: { path, rating: saved, origin: origin.current },
        }),
      );
    } catch (err) {
      setRating(previous);
      setDraft(previous);
      window.dispatchEvent(new CustomEvent("content-rating-saved", { detail: { path, rating: previous, origin: origin.current } }));
      setError(err.message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  useEffect(() => {
    if (loading || saving || error || remotePending.current || draft === rating || draft === null)
      return;
    const timer = setTimeout(() => save(draft), 2000);
    return () => clearTimeout(timer);
    // Serialize saves so that a newer draft cannot be overwritten by an older request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, rating, loading, saving, error, path]);

  useEffect(() => () => {
    const value = draftRef.current;
    if (savingRef.current || errorRef.current || remotePending.current || value === null || value === ratingRef.current) return;
    requestRating(path, { method: "PUT", body: JSON.stringify({ rating: value }) })
      .then((saved) => window.dispatchEvent(new CustomEvent("content-rating-saved", { detail: { path, rating: saved, origin: origin.current } })))
      .catch(() => window.dispatchEvent(new CustomEvent("content-rating-saved", { detail: { path, rating: ratingRef.current, origin: origin.current } })));
  }, [path]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [isOpen]);

  const updateDraft = (value) => {
    remotePending.current = false;
    setDraft(value);
    window.dispatchEvent(new CustomEvent("content-rating-saved", { detail: { path, rating: value, origin: origin.current, optimistic: true } }));
    setMessage("");
    setError("");
  };

  return (
    <form
      onSubmit={(event) => event.preventDefault()}
      className='space-y-1.5'
      aria-label={label}
    >
      <div className='flex flex-wrap items-center gap-2'>
        <button
          type='button'
          disabled={loading}
          onClick={() => setIsOpen(true)}
          aria-label={`${label}: ${draft == null ? "Not rated" : draft.toFixed(1)}. Click to edit`}
          className='rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-dr-accent disabled:opacity-50'
        >
          <StarRating value={draft} readOnly label={label} />
        </button>
        {saving && <span role='status' className='text-xs text-dr-text-muted'>Saving…</span>}
      </div>
      {loading && <p role='status' className='text-xs text-dr-text-muted'>Loading rating…</p>}
      {message && <p role='status' className='text-xs text-dr-text-muted'>{message}</p>}
      {error && (
        <p role='alert' className='text-xs text-dr-danger'>
          {error}{" "}
          <button
            type='button'
            onClick={() => {
              if (draft !== rating && draft !== null) setError("");
              else setAttempt((value) => value + 1);
            }}
            className='underline'
          >
            Retry
          </button>
        </p>
      )}
      <Modal
        open={isOpen}
        onClose={() => setIsOpen(false)}
        title={label}
        role='dialog'
        aria-modal='true'
        aria-label={label}
      >
        <div className='mx-auto flex max-w-sm flex-col items-center gap-5'>
          <StarRating value={draft} readOnly label={label} />
          <RatingSlider value={draft ?? 1} onChange={updateDraft} disabled={loading || saving} label={label} />
          {rating !== null && (
            <button
              type='button'
              disabled={saving || loading}
              onClick={() => {
                updateDraft(null);
                setIsOpen(false);
                save(null);
              }}
              className='rounded-lg px-3 py-2 text-sm font-medium text-dr-danger hover:bg-dr-danger/10 disabled:opacity-40'
            >
              Clear review
            </button>
          )}
          {saving && <span role='status' className='text-xs text-dr-text-muted'>Saving…</span>}
          {error && <p role='alert' className='text-sm text-dr-danger'>{error}</p>}
        </div>
      </Modal>
    </form>
  );
}

function RatingSlider({ value, onChange, disabled, label }) {
  const trackRef = useRef(null);
  const current = Math.max(1, Math.min(5, value));
  const percent = ((current - 1) / 4) * 100;
  const updateFromPointer = (event) => {
    const bounds = trackRef.current.getBoundingClientRect();
    const position = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    onChange(Math.round((1 + position * 4) * 10) / 10);
  };

  return (
    <div className='w-full px-3'>
      <div
        ref={trackRef}
        role='slider'
        tabIndex={disabled ? -1 : 0}
        aria-label={`${label} slider`}
        aria-valuemin={1}
        aria-valuemax={5}
        aria-valuenow={current}
        aria-valuetext={`${current.toFixed(1)} out of 5 stars`}
        aria-disabled={disabled}
        onPointerDown={(event) => {
          if (disabled || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          updateFromPointer(event);
        }}
        onPointerMove={(event) => {
          if (!disabled && event.currentTarget.hasPointerCapture(event.pointerId)) updateFromPointer(event);
        }}
        onKeyDown={(event) => {
          if (disabled) return;
          const next = {
            ArrowRight: current + 0.1,
            ArrowUp: current + 0.1,
            ArrowLeft: current - 0.1,
            ArrowDown: current - 0.1,
            Home: 1,
            End: 5,
          }[event.key];
          if (next !== undefined) {
            event.preventDefault();
            onChange(next);
          }
        }}
        className={`relative my-5 h-2 w-full touch-none rounded-full bg-dr-border outline-none ${disabled ? "opacity-50" : "cursor-pointer focus-visible:ring-2 focus-visible:ring-dr-accent focus-visible:ring-offset-4"}`}
      >
        <span className='absolute inset-y-0 left-0 rounded-full bg-amber-500' style={{ width: `${percent}%` }} />
        <span
          className='absolute top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-amber-500 bg-dr-surface shadow-md transition-shadow hover:shadow-lg'
          style={{ left: `${percent}%` }}
        />
      </div>
      <div className='flex justify-between text-xs tabular-nums text-dr-text-muted' aria-hidden='true'>
        <span>1</span><span>5</span>
      </div>
    </div>
  );
}
