/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { API_BASE } from "@constants";
import { authHeaders } from "@utils";
import { Confetti } from "@ds";

export function CompletionButton({ kind, id, byTitle = false, className = "" }) {
  const [completed, setCompleted] = useState(false);
  const [resolved, setResolved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [celebrate, setCelebrate] = useState(false);
  const origin = useRef({});
  const path = `${API_BASE}/completion/${kind}/${encodeURIComponent(id)}${byTitle ? "?byTitle=1" : ""}`;
  useEffect(() => {
    const controller = new AbortController();
    setBusy(true); setError("");
    fetch(path, { headers: authHeaders(), signal: controller.signal }).then(async (response) => {
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.errors || result.error || "Could not load read status");
      setCompleted(result.data.completed); setResolved(result.data.id);
    }).catch((err) => { if (err.name !== "AbortError") setError(err.message); }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [path]);
  useEffect(() => {
    const sync = (event) => {
      if (event.detail.kind !== kind || event.detail.origin === origin.current) return;
      if (event.detail.topic && byTitle && event.detail.topic === String(id)) { setCompleted(event.detail.completed); return; }
      if (String(event.detail.id) !== String(resolved)) return;
      setCompleted(event.detail.completed);
      if (event.detail.firstCompletion && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) setCelebrate(true);
    };
    window.addEventListener("asset-completion-saved", sync);
    return () => window.removeEventListener("asset-completion-saved", sync);
  }, [kind, resolved, byTitle, id]);
  useEffect(() => {
    if (!celebrate) return;
    const timer = setTimeout(() => setCelebrate(false), 3500);
    return () => clearTimeout(timer);
  }, [celebrate]);
  const toggle = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(path, { method: completed ? "DELETE" : "PUT", headers: authHeaders() });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.errors || result.error || "Could not save read status");
      setCompleted(result.data.completed); setResolved(result.data.id);
      if (result.data.firstCompletion && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) setCelebrate(true);
      window.dispatchEvent(new CustomEvent("asset-completion-saved", { detail: { ...result.data, kind, origin: origin.current } }));
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return <div className={className}>
    {celebrate && <Confetti />}
    <button type='button' onClick={toggle} disabled={busy} aria-label={completed ? "Mark unread" : "Mark read"} aria-pressed={completed} title={error || (completed ? "Mark unread" : "Mark read")} className={`flex h-10 w-10 items-center justify-center rounded-full border shadow-sm disabled:opacity-50 ${completed ? "border-dr-success bg-dr-success text-white" : "border-dr-border bg-dr-surface text-dr-text-muted hover:text-dr-success"}`}><ion-icon name={completed ? "checkmark-outline" : "ellipse-outline"} className='text-xl' /></button>
    {error && <span role='alert' className='absolute right-0 top-full z-20 mt-1 w-48 rounded-lg bg-dr-surface p-2 text-xs text-dr-danger shadow-lg'>{error}</span>}
  </div>;
}