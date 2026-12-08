/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { API_BASE } from "@constants";
import { authHeaders } from "@utils";

const types = { ".pdf": "application/pdf", ".txt": "text/plain", ".md": "text/plain", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".mp3": "audio/mpeg", ".mp4": "video/mp4", ".mov": "video/quicktime" };
const extensions = [...Object.keys(types), ".html", ".htm"];

export function LessonAssets({ topic, canManage }) {
  const [files, setFiles] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const input = useRef(null);
  const query = `topic=${encodeURIComponent(topic)}`;
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE}/lesson-files?${query}`, { headers: authHeaders(), signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.errors || "Could not load assets");
        setFiles(result.data || []);
      }).catch((err) => { if (err.name !== "AbortError") setError(err.message); });
    return () => controller.abort();
  }, [query]);
  useEffect(() => () => { if (preview?.url) URL.revokeObjectURL(preview.url); }, [preview]);

  const upload = async (file) => {
    if (!file || busy) return;
    if (!extensions.includes(`.${file.name.split(".").pop().toLowerCase()}`) || !file.size || file.size > 50 * 1024 * 1024) {
      setError("Choose a supported, nonempty file up to 50 MB."); return;
    }
    if (["png", "webp", "jpeg", "jpg"].includes(file.name.split(".").pop().toLowerCase()) && file.size > 10 * 1024 * 1024) {
      setError("Images must be 10 MiB or smaller."); return;
    }
    setBusy(true); setError("");
    try {
      const body = new FormData(); body.append("file", file);
      const response = await fetch(`${API_BASE}/lesson-files?${query}`, { method: "POST", headers: { Authorization: authHeaders().Authorization }, body });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.errors || "Upload failed");
      setFiles((current) => [result.data, ...current]);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const open = async (file, download) => {
    setBusy(true); setError("");
    try {
      const html = [".html", ".htm"].includes(file.extension);
      const response = await fetch(`${API_BASE}/lesson-files/${file.id}?${query}${!download && html ? "&preview=1" : ""}`, { headers: authHeaders() });
      if (!response.ok) { const result = await response.json().catch(() => null); throw new Error(result?.errors || "Could not open asset"); }
      if (!download && html) setPreview({ file, html: await response.text() });
      else {
        const blob = await response.blob();
        const url = URL.createObjectURL(download ? blob : new Blob([blob], { type: types[file.extension] || "application/octet-stream" }));
        if (download) {
          const link = document.createElement("a"); link.href = url; link.download = file.name; document.body.appendChild(link); link.click(); link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        } else setPreview({ file, url });
      }
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const remove = async (file) => {
    if (!window.confirm(`Delete ${file.name}?`)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`${API_BASE}/lesson-files/${file.id}?${query}`, { method: "DELETE", headers: authHeaders() });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.errors || "Could not delete asset");
      setFiles((current) => current.filter((item) => item.id !== file.id));
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return <div className='min-h-0 overflow-y-auto'>
    {canManage && <div onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); upload(event.dataTransfer.files?.[0]); }} className='mb-3'>
      <input ref={input} type='file' accept={extensions.join(",")} className='sr-only' aria-label='Upload asset' disabled={busy} onChange={(event) => { upload(event.target.files?.[0]); event.target.value = ""; }} />
      <button type='button' disabled={busy} onClick={() => input.current?.click()} className='flex h-[150px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-dr-border bg-dr-surface-light text-sm text-dr-text-muted disabled:opacity-50'><ion-icon name='cloud-upload-outline' className='text-2xl' />{busy ? "Working…" : "Click or drop an asset"}<span className='text-xs'>Images up to 10 MiB; other files up to 50 MiB</span></button>
    </div>}
    {error && <p role='alert' className='mb-3 text-sm text-dr-danger'>{error}</p>}
    {!files.length && <p className='text-sm text-dr-text-muted'>No assets attached.</p>}
    <ul className='space-y-2'>{files.map((file) => <li key={file.id} className='flex items-center rounded-xl border border-dr-border bg-dr-surface'>
      <button type='button' disabled={busy} onClick={() => open(file, false)} className='flex min-w-0 flex-1 items-center gap-2 p-3 text-left text-sm hover:bg-dr-surface-light'><ion-icon name='document-attach-outline' className='shrink-0 text-lg text-dr-accent' /><span className='break-all'>{file.name}</span></button>
      <button type='button' disabled={busy} onClick={() => open(file, true)} aria-label={`Download ${file.name}`} className='p-3 text-dr-accent'><ion-icon name='download-outline' /></button>
      {canManage && <button type='button' disabled={busy} onClick={() => remove(file)} aria-label={`Delete ${file.name}`} className='p-3 text-dr-danger'><ion-icon name='trash-outline' /></button>}
    </li>)}</ul>
    {preview && createPortal(<div role='dialog' aria-modal='true' aria-label={`Preview ${preview.file.name}`} className='fixed inset-0 z-[100] flex flex-col bg-dr-surface p-4'>
      <header className='mb-3 flex items-center justify-between gap-3'><h2 className='truncate font-bold'>{preview.file.name}</h2><button type='button' onClick={() => setPreview(null)} aria-label='Close preview' className='rounded-lg p-2'><ion-icon name='close-outline' className='text-2xl' /></button></header>
      {preview.html !== undefined ? <iframe title={preview.file.name} sandbox='allow-scripts' srcDoc={preview.html} className='min-h-0 w-full flex-1 bg-white' /> : [".png", ".jpg", ".jpeg", ".webp", ".svg"].includes(preview.file.extension) ? <img src={preview.url} alt={preview.file.name} className='min-h-0 flex-1 object-contain' /> : [".mp3", ".mp4", ".mov"].includes(preview.file.extension) ? <video src={preview.url} controls className='min-h-0 w-full flex-1' /> : <iframe title={preview.file.name} sandbox='' src={preview.url} className='min-h-0 w-full flex-1 bg-white' />}
    </div>, document.body)}
  </div>;
}