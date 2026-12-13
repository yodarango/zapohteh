/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { API_BASE } from "@constants";
import { ConfirmationModal } from "@ds";
import { authHeaders } from "@utils";

const extensions = [".pdf", ".txt", ".md", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".mp3", ".mp4", ".mov", ".html", ".htm"];

export function LessonAssets({ topic, canManage }) {
  const [files, setFiles] = useState([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(null);
  const { pathname } = useLocation();
  const input = useRef(null);
  const uploadController = useRef(null);
  const query = `topic=${encodeURIComponent(topic)}`;
  useEffect(() => {
    const controller = new AbortController();
    setBusy(false); setDeleting(null); setUploadProgress(null); setError(""); setMessage("");
    Promise.allSettled(["lesson-files", "lesson-generated-files"].map(async (endpoint) => {
      const response = await fetch(`${API_BASE}/${endpoint}?${query}`, { headers: authHeaders(), signal: controller.signal });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.errors || result.error || "Could not load assets");
      return result.data || [];
    })).then((results) => {
      if (controller.signal.aborted) return;
      setFiles(results.flatMap((result) => result.status === "fulfilled" ? result.value : []));
      const failures = results.filter((result) => result.status === "rejected");
      if (failures.length) setError(failures.map((result) => result.reason.message).join("\n"));
    });
    return () => { controller.abort(); uploadController.current?.abort(); uploadController.current = null; };
  }, [query]);

  const upload = async (selectedFiles) => {
    const selected = Array.from(selectedFiles || []);
    if (!selected.length || busy || uploadController.current) return;
    const controller = new AbortController();
    uploadController.current = controller;
    setBusy(true); setError(""); setMessage("");
    const failures = [];
    let uploaded = 0;
    try {
      for (const [index, file] of selected.entries()) {
        setUploadProgress({ current: index + 1, total: selected.length });
        const extension = file.name.split(".").pop().toLowerCase();
        if (!extensions.includes(`.${extension}`) || !file.size || file.size > 50 * 1024 * 1024) {
          failures.push(`${file.name}: Choose a supported, nonempty file up to 50 MiB.`); continue;
        }
        if (["png", "webp", "jpeg", "jpg"].includes(extension) && file.size > 10 * 1024 * 1024) {
          failures.push(`${file.name}: Images must be 10 MiB or smaller.`); continue;
        }
        try {
          const body = new FormData(); body.append("file", file);
          const response = await fetch(`${API_BASE}/lesson-files?${query}`, { method: "POST", headers: { Authorization: authHeaders().Authorization }, body, signal: controller.signal });
          const result = await response.json().catch(() => null);
          if (!response.ok || !result?.success) throw new Error(result?.errors || (response.status === 413 ? "The server rejected this file size." : "Upload failed"));
          if (controller.signal.aborted) return;
          setFiles((current) => [result.data, ...current]);
          uploaded++;
        } catch (err) {
          if (controller.signal.aborted) return;
          failures.push(`${file.name}: ${err.message}`);
        }
      }
      if (uploaded) setMessage(`${uploaded} ${uploaded === 1 ? "file" : "files"} uploaded.`);
      if (failures.length) setError(failures.join("\n"));
    } finally {
      if (uploadController.current === controller) {
        uploadController.current = null;
        setUploadProgress(null); setBusy(false);
      }
    }
  };
  const download = async (file) => {
    setBusy(true); setError("");
    try {
      const endpoint = file.generated ? "lesson-generated-files" : "lesson-files";
      const response = await fetch(`${API_BASE}/${endpoint}/${file.id}?${query}`, { headers: authHeaders() });
      if (!response.ok) { const result = await response.json().catch(() => null); throw new Error(result?.errors || "Could not open asset"); }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url; link.download = file.name; document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!deleting || busy) return;
    const file = deleting;
    setBusy(true); setError("");
    try {
      const response = await fetch(`${API_BASE}/lesson-files/${file.id}?${query}`, { method: "DELETE", headers: authHeaders() });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.errors || "Could not delete asset");
      setFiles((current) => current.filter((item) => item.id !== file.id));
    } catch (err) { setError(err.message); } finally { setDeleting(null); setBusy(false); }
  };

  return <div className='min-h-0 overflow-y-auto'>
    {canManage && <div onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); upload(event.dataTransfer.files); }} className='mb-3'>
      <input ref={input} type='file' accept={extensions.join(",")} multiple className='sr-only' aria-label='Upload assets' disabled={busy} onChange={(event) => { upload(event.target.files); event.target.value = ""; }} />
      <button type='button' disabled={busy} onClick={() => input.current?.click()} className='flex h-[150px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-dr-border bg-dr-surface-light text-sm text-dr-text-muted disabled:opacity-50'><ion-icon name='cloud-upload-outline' className='text-2xl' />{uploadProgress ? `Uploading ${uploadProgress.current} of ${uploadProgress.total}…` : busy ? "Working…" : "Click or drop assets"}<span className='text-xs'>Images up to 10 MiB; other files up to 50 MiB</span></button>
    </div>}
    {error && <p role='alert' className='mb-3 whitespace-pre-wrap text-sm text-dr-danger'>{error}</p>}
    {message && <p role='status' className='mb-3 text-sm text-dr-text-muted'>{message}</p>}
    {!files.length && <p className='text-sm text-dr-text-muted'>No assets attached.</p>}
    <ul className='space-y-2'>{files.map((file) => <li key={file.id} className='flex items-center rounded-xl border border-dr-border bg-dr-surface'>
      {busy ? <span className='flex min-w-0 flex-1 items-center gap-2 p-3 text-left text-sm opacity-50'><ion-icon name='document-attach-outline' className='shrink-0 text-lg text-dr-accent' /><span className='break-all'>{file.name}</span></span> : <Link to={`${pathname.replace(/\/$/, "")}/assets/${file.id}-${encodeURIComponent(file.name)}`} className='flex min-w-0 flex-1 items-center gap-2 p-3 text-left text-sm hover:bg-dr-surface-light'><ion-icon name='document-attach-outline' className='shrink-0 text-lg text-dr-accent' /><span className='break-all'>{file.name}{file.generated && <span className='ml-2 text-xs text-dr-text-muted'>(Lesson media)</span>}</span></Link>}
      <button type='button' disabled={busy} onClick={() => download(file)} aria-label={`Download ${file.name}`} className='p-3 text-dr-accent'><ion-icon name='download-outline' /></button>
      {canManage && !file.generated && <button type='button' disabled={busy} onClick={() => setDeleting(file)} aria-label={`Delete ${file.name}`} className='p-3 text-dr-danger'><ion-icon name='trash-outline' /></button>}
    </li>)}</ul>
    <ConfirmationModal open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} title='Delete asset?' message={`Are you sure you want to delete "${deleting?.name || ""}"? This action cannot be undone.`} confirmText='Delete' confirmVariant='danger' isLoading={busy} zIndex={60} />
  </div>;
}