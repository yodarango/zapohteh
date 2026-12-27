/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { API_BASE } from "@constants";
import { authHeaders } from "@utils";
import { Confetti } from "@ds";
import { isLinkedTarget, notifyLinkedCompletion } from "./linkedStatus";

export function CompletionButton({ kind, id, byTitle = false, className = "", action = false, visible = true, showLabel = true, roundedRectangle = false, onStatusChange, initialCompleted, initialStarted, label: labelOverride }) {
  const seeded = initialCompleted !== undefined;
  const [completed, setCompleted] = useState(seeded ? !!initialCompleted : false);
  const [started, setStarted] = useState(seeded ? !!initialStarted : false);
  const [resolved, setResolved] = useState(seeded ? String(id) : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [celebrate, setCelebrate] = useState(false);
  const origin = useRef({});
  const path = `${API_BASE}/completion/${kind}/${encodeURIComponent(id)}${byTitle ? "?byTitle=1" : ""}`;
  useEffect(() => {
    if (!seeded) return;
    setCompleted(!!initialCompleted);
    setStarted(!!initialStarted);
    setResolved(String(id));
  }, [seeded, initialCompleted, initialStarted, id]);
  useEffect(() => {
    if (seeded) return;
    const controller = new AbortController();
    setBusy(true); setError("");
    fetch(path, { headers: authHeaders(), signal: controller.signal }).then(async (response) => {
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.errors || result.error || "Could not load read status");
      setCompleted(result.data.completed); setStarted(!!result.data.started); setResolved(result.data.id); onStatusChange?.(result.data.completed);
    }).catch((err) => { if (err.name !== "AbortError") setError(err.message); }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [seeded, path, onStatusChange]);
  useEffect(() => {
    const sync = (event) => {
      if (event.detail.kind !== kind || event.detail.origin === origin.current) return;
      if (event.detail.topic && byTitle && event.detail.topic === String(id)) { setCompleted(event.detail.completed); onStatusChange?.(event.detail.completed); return; }
      if (String(event.detail.id) !== String(resolved)) return;
      setCompleted(event.detail.completed);
      setStarted(!!event.detail.started);
      onStatusChange?.(event.detail.completed);
      if (event.detail.firstCompletion && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) setCelebrate(true);
    };
    window.addEventListener("asset-completion-saved", sync);
    return () => window.removeEventListener("asset-completion-saved", sync);
  }, [kind, resolved, byTitle, id, onStatusChange]);
  useEffect(() => {
    const refresh = (event) => {
      if (!isLinkedTarget(event.detail.targets, kind, resolved)) return;
      fetch(path, { headers: authHeaders() }).then((response) => response.json()).then((result) => {
        if (!result.success) return;
        setCompleted(result.data.completed); setStarted(!!result.data.started); onStatusChange?.(result.data.completed);
        window.dispatchEvent(new CustomEvent("asset-completion-saved", { detail: { ...result.data, kind, origin: origin.current } }));
      }).catch(() => {});
    };
    window.addEventListener("linked-status-refresh", refresh);
    return () => window.removeEventListener("linked-status-refresh", refresh);
  }, [kind, resolved, path, onStatusChange]);
  useEffect(() => {
    if (!celebrate) return;
    const timer = setTimeout(() => setCelebrate(false), 3500);
    return () => clearTimeout(timer);
  }, [celebrate]);
  const toggle = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(path, { method: completed ? "DELETE" : kind === "book" && !started ? "PATCH" : "PUT", headers: authHeaders() });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.errors || result.error || "Could not save read status");
      setCompleted(result.data.completed); setStarted(!!result.data.started); setResolved(result.data.id); onStatusChange?.(result.data.completed);
      if (result.data.firstCompletion && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) setCelebrate(true);
      const source = { ...result.data, kind, origin: origin.current };
      if (result.data.targets?.length) notifyLinkedCompletion(result.data.targets, result.data.completed, source);
      else window.dispatchEvent(new CustomEvent("asset-completion-saved", { detail: source }));
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const inProgress = kind === "book" && started && !completed;
  const actionLabel = completed ? (kind === "book" ? "Finished. Mark not started" : "Mark unread") : inProgress ? "In progress. Mark finished" : kind === "book" ? "Not started. Start reading" : "Mark read";
  const label = labelOverride ?? actionLabel;
  return <div className={className}>
    {celebrate && <Confetti />}
    <div hidden={!visible}>
      <button type='button' onClick={toggle} disabled={busy} aria-label={actionLabel} aria-pressed={kind === "book" ? undefined : completed} title={error || actionLabel} className={`flex items-center border disabled:opacity-50 ${action ? `h-10 ${roundedRectangle ? "rounded-xl" : "rounded-full"} font-semibold ${showLabel ? "w-full min-w-0 justify-center gap-1 px-1.5 text-xs" : "w-12 justify-center text-sm"}` : "h-10 w-10 justify-center rounded-full shadow-sm"} ${completed ? "border-dr-success bg-dr-success text-white" : inProgress ? "border-yellow-400 bg-yellow-400 text-black" : "border-dr-border bg-dr-surface text-dr-text-muted hover:text-dr-success"}`}><ion-icon name={completed ? "checkmark-outline" : inProgress ? "hourglass-outline" : "ellipse-outline"} className={`shrink-0 ${action && showLabel ? "text-lg" : "text-xl"}`} aria-hidden='true' />{action && showLabel && <span className='min-w-0 truncate'>{label}</span>}</button>
      {error && <span role='alert' className='mt-1 block rounded-lg bg-dr-surface p-2 text-xs text-dr-danger shadow-lg'>{error}</span>}
    </div>
  </div>;
}