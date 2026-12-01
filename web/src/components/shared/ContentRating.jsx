/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { API_BASE } from "@constants";
import { authHeaders } from "@utils";
import { StarRating } from "./StarRating";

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
  if (result.data.completed)
    window.dispatchEvent(
      new CustomEvent("asset-completion-saved", {
        detail: {
          kind: "course",
          id: result.data.id,
          completed: true,
          firstCompletion: result.data.firstCompletion,
        },
      }),
    );
  return result.data.rating;
}

export function ContentRating({
  contentType,
  contentId,
  byTitle = false,
  label = "Your rating",
}) {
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
  const origin = useRef({});

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    requestRating(path, { signal: controller.signal })
      .then((value) => {
        setRating(value);
        setDraft(value);
      })
      .catch((err) => {
        if (err.name !== "AbortError") setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    const sync = (event) => {
      if (event.detail.path !== path || event.detail.origin === origin.current)
        return;
      setRating(event.detail.rating);
      setDraft(event.detail.rating);
    };
    window.addEventListener("content-rating-saved", sync);
    return () => {
      controller.abort();
      window.removeEventListener("content-rating-saved", sync);
    };
  }, [path, attempt]);

  const save = async (value) => {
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
      if (value === null) setDraft(rating);
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (loading || saving || error || draft === rating || draft === null)
      return;
    const timer = setTimeout(() => save(draft), 2000);
    return () => clearTimeout(timer);
    // Serialize saves so that a newer draft cannot be overwritten by an older request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, rating, loading, saving, error, path]);

  return (
    <form
      onSubmit={(event) => event.preventDefault()}
      className='space-y-1.5'
      aria-label={label}
    >
      <div className='flex flex-wrap items-center gap-2'>
        <StarRating
          value={draft}
          onChange={(value) => {
            setDraft(value);
            setMessage("");
            setError("");
          }}
          disabled={loading}
          label={label}
        />
        {saving && (
          <span role='status' className='text-xs text-dr-text-muted'>
            Saving…
          </span>
        )}
        {rating !== null && (
          <button
            type='button'
            disabled={saving || loading}
            onClick={() => {
              setDraft(null);
              save(null);
            }}
            className='rounded-lg px-2 py-1 text-xs text-dr-text-muted hover:text-dr-danger disabled:opacity-40'
          >
            Clear
          </button>
        )}
      </div>
      {loading && (
        <p role='status' className='text-xs text-dr-text-muted'>
          Loading rating…
        </p>
      )}
      {message && (
        <p role='status' className='text-xs text-dr-text-muted'>
          {message}
        </p>
      )}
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
    </form>
  );
}
