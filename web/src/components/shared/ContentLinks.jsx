/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { API_BASE } from "@constants";
import { authHeaders } from "@utils";
import { notifyLinkedRefresh } from "./linkedStatus";

export function ContentLinks({ kind, id, byTitle = false, autoSave = false }) {
  const [links, setLinks] = useState({}); const [options, setOptions] = useState([]); const [queries, setQueries] = useState({}); const [error, setError] = useState(""); const [saving, setSaving] = useState(false); const [loaded, setLoaded] = useState(false);
  const pending = useRef(null); const timer = useRef(null); const active = useRef(false);
  const path = `${API_BASE}/content-links/${kind}/${encodeURIComponent(id)}${byTitle ? "?byTitle=1" : ""}`;
  useEffect(() => {
    const controller = new AbortController(); setLoaded(false); setError("");
    fetch(path, { headers: authHeaders(), signal: controller.signal }).then(async (response) => { const result = await response.json(); if (!response.ok || !result.success) throw new Error(result.errors || "Could not load linked content."); setLinks(result.data.links); setOptions(result.data.options); setLoaded(true); }).catch((err) => { if (err.name !== "AbortError") setError(err.message); });
    return () => controller.abort();
  }, [path]);
  const save = async (value = links) => {
    if (active.current) { pending.current = value; return; }
    active.current = true; pending.current = null;
    setSaving(true); setError("");
    let failed = false;
    try { const response = await fetch(path, { method: "PUT", headers: authHeaders(), body: JSON.stringify(value) }); const result = await response.json(); if (!response.ok || !result.success) throw new Error(result.errors || "Could not save links."); notifyLinkedRefresh(result.data.targets); }
    catch (err) { failed = true; pending.current = pending.current || value; setError(err.message); } finally { active.current = false; setSaving(false); if (!failed && pending.current) { clearTimeout(timer.current); timer.current = setTimeout(() => saveRef.current(pending.current), 3000); } }
  };
  const saveRef = useRef(save); saveRef.current = save;
  const changeLinks = (type, value) => {
    const next = { ...links, [type]: value }; setLinks(next);
    if (autoSave) { pending.current = next; clearTimeout(timer.current); timer.current = setTimeout(() => saveRef.current(next), 3000); }
  };
  useEffect(() => {
    const warn = (event) => { if (autoSave && (pending.current || active.current)) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); clearTimeout(timer.current); if (autoSave && pending.current) saveRef.current(pending.current); };
  }, [autoSave]);
  return <section className='space-y-3 rounded-xl border border-dr-border p-3'><h3 className='font-semibold'>Linked content</h3><p className='text-xs text-dr-text-muted'>Choose one of each type. Ratings and finished status are shared. When linking items, the latest rating and any finished status are carried over. Links are saved separately from other changes.</p>{error && <p role='alert' className='text-sm text-dr-danger'>{error}</p>}{loaded && <>
    {["book", "course", "virtual", "audible"].filter((type) => type !== kind).map((type) => <div key={type} className='space-y-1 text-sm'><label className='block capitalize' htmlFor={`links-search-${kind}-${id}-${type}`}>Search {type}s</label><input id={`links-search-${kind}-${id}-${type}`} type='search' value={queries[type] || ""} onChange={(event) => setQueries((current) => ({ ...current, [type]: event.target.value }))} className='w-full rounded-lg border border-dr-border bg-dr-surface px-3 py-2' /><select aria-label={`Linked ${type}`} value={links[type] || ""} onChange={(event) => changeLinks(type, event.target.value ? Number(event.target.value) : null)} className='w-full rounded-lg border border-dr-border bg-dr-surface px-3 py-2'><option value=''>None</option>{options.filter((item) => item.kind === type && (item.id === links[type] || item.title.toLowerCase().includes((queries[type] || "").toLowerCase()))).map((item) => <option key={item.id} value={item.id}>{item.title} (#{item.id})</option>)}</select></div>)}
    {autoSave ? <>{saving && <p role='status' className='text-sm text-dr-text-muted'>Saving links…</p>}{error && <button type='button' onClick={() => save(links)} className='text-sm text-dr-accent'>Retry</button>}</> : <button type='button' disabled={saving} onClick={() => save()} className='text-sm font-semibold text-dr-accent disabled:opacity-50'>{saving ? "Saving links…" : "Save links"}</button>}
  </>}</section>;
}