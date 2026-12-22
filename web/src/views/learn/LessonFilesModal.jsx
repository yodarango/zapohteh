import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { API_BASE, getLayerZIndex } from "@constants";
import { authHeaders } from "@utils";
import { Button } from "@ds";

const allowed = ["pdf", "txt", "md", "png", "webp", "jpeg", "jpg", "svg", "mp3", "mp4", "mov", "html", "htm"];
const bytes = (value) => value < 1024 * 1024 ? `${Math.max(1, Math.round(value / 1024))} KB` : `${(value / (1024 * 1024)).toFixed(1)} MB`;

async function checkedResponse(response) {
  if (response.ok && response.headers.get("content-type")?.includes("application/json")) {
    const result = await response.clone().json();
    if (!result.success) throw new Error(result.errors || result.error || "Please sign in again.");
  }
  if (!response.ok) {
    const text = response.headers.get("content-type")?.includes("application/json") ? await response.json() : null;
    throw new Error(text?.errors || text?.error || (response.status === 413 ? "The server rejected this file size. Please check the upload limit." : `Request failed (${response.status})`));
  }
  return response;
}

export const LessonFilesModal = ({ topic, canManage, onClose }) => {
  const dialog = useRef(null);
  const input = useRef(null);
  const uploadRequest = useRef(null);
  const requestState = useRef({ counter: 0 });
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [uploadProgress, setUploadProgress] = useState(null);
  const [pending, setPending] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [preview, setPreview] = useState(null);
  const query = `topic=${encodeURIComponent(topic)}`;

  useEffect(() => {
    const element = dialog.current;
    const requests = requestState.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element.showModal();
    return () => {
      requests.counter++;
      uploadRequest.current?.abort();
      element.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetch(`${API_BASE}/lesson-files?${query}`, { headers: authHeaders(), signal: controller.signal })
      .then(checkedResponse).then((response) => response.json()).then((result) => {
        if (!result.success) throw new Error(result.errors || "Could not load files");
        setFiles(result.data);
      }).catch((err) => { if (err.name !== "AbortError") setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query]);

  const upload = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || uploadRequest.current) return;
    setError(""); setMessage("");
    const extension = file.name.split(".").pop().toLowerCase();
    if (!allowed.includes(extension)) { setError("This file type is not supported."); return; }
    if (!file.size || file.size > 50 * 1024 * 1024) { setError("Choose a nonempty file up to 50 MB."); return; }
    if (["png", "webp", "jpeg", "jpg"].includes(extension) && file.size > 10 * 1024 * 1024) { setError("Images must be 10 MiB or smaller."); return; }
    const request = new XMLHttpRequest();
    const body = new FormData(); body.append("file", file);
    request.open("POST", `${API_BASE}/lesson-files?${query}`);
    request.setRequestHeader("Authorization", authHeaders().Authorization);
    request.timeout = 10 * 60 * 1000;
    uploadRequest.current = request;
    setUploadProgress(0);
    request.upload.onprogress = (progress) => { if (progress.lengthComputable) setUploadProgress(Math.round(progress.loaded * 100 / progress.total)); };
    request.onload = () => {
      try {
        const result = JSON.parse(request.responseText);
        if (request.status >= 400 || !result.success) throw new Error(result.errors || "Upload failed");
        setFiles((current) => [result.data, ...current]);
        setMessage(`${file.name} uploaded.`);
      } catch (err) { setError(request.status === 413 ? "The server rejected this file size. Check the proxy upload limit." : err.message); }
    };
    request.onerror = () => setError("Upload failed. Check your connection and try again.");
    request.ontimeout = () => setError("Upload timed out. Please try again.");
    request.onloadend = () => { uploadRequest.current = null; setUploadProgress(null); };
    request.send(body);
  };

  const openFile = async (file, isPreview) => {
    const counter = ++requestState.current.counter;
    setPending(file.id); setError(""); setMessage("");
    try {
      const response = await checkedResponse(await fetch(`${API_BASE}/lesson-files/${file.id}?${query}${isPreview ? "&preview=1" : ""}`, { headers: authHeaders() }));
      if (isPreview) {
        const html = await response.text();
        if (counter === requestState.current.counter) setPreview({ file, html });
      } else {
        const blob = await response.blob();
        if (counter !== requestState.current.counter) return;
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a"); link.href = url; link.download = file.name;
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (err) { if (counter === requestState.current.counter) setError(err.message); }
    finally { if (counter === requestState.current.counter) setPending(null); }
  };

  const removeFile = async (file) => {
    setPending(file.id); setError("");
    try {
      const response = await checkedResponse(await fetch(`${API_BASE}/lesson-files/${file.id}?${query}`, { method: "DELETE", headers: authHeaders() }));
      const result = await response.json();
      if (!result.success) throw new Error(result.errors || "Could not delete file");
      setFiles((current) => current.filter((item) => item.id !== file.id)); setConfirmDelete(null);
      setMessage("File deleted.");
    } catch (err) { setError(err.message); }
    finally { setPending(null); }
  };

  return createPortal(
    <dialog ref={dialog} aria-labelledby='lesson-files-title' onCancel={(event) => { event.preventDefault(); if (preview) setPreview(null); else onClose(); }}
      style={{ zIndex: getLayerZIndex("modal") }}
      className={`fixed inset-0 m-auto w-[calc(100%-1rem)] overflow-hidden rounded-2xl border border-dr-border bg-dr-surface p-0 text-dr-text shadow-xl backdrop:bg-dr-text/50 ${preview ? "h-[calc(100dvh-1rem)] max-w-none" : "max-h-[calc(100dvh-2rem)] max-w-2xl"}`}>
      <div className={`flex min-h-0 flex-col ${preview ? "h-full" : "max-h-[calc(100dvh-2rem)]"}`}>
        <header className='flex shrink-0 items-center justify-between gap-3 border-b border-dr-border p-4 sm:px-6'>
          <div className='min-w-0'><h2 id='lesson-files-title' className='truncate text-lg font-bold'>{preview ? preview.file.name : "Lesson files"}</h2><p className='mt-1 truncate text-xs text-dr-text-muted'>{preview ? "Isolated interactive HTML preview" : topic}</p></div>
          <button type='button' aria-label={preview ? "Back to lesson files" : "Close lesson files"} onClick={() => { if (preview) setPreview(null); else onClose(); }} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-2xl hover:bg-dr-surface-light'><ion-icon name={preview ? "arrow-back-outline" : "close-outline"} /></button>
        </header>
        {preview ? <iframe title={`Preview of ${preview.file.name}`} sandbox='allow-scripts' srcDoc={preview.html} referrerPolicy='no-referrer' allow="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'; payment 'none'; usb 'none'" className='min-h-0 w-full flex-1 border-0 bg-white' /> : (
          <div className='min-h-0 overflow-y-auto p-4 sm:p-6'>
            {canManage && <div className='rounded-2xl border border-dashed border-dr-border bg-dr-surface-light p-4'>
              <input ref={input} type='file' accept={allowed.map((extension) => `.${extension}`).join(",")} onChange={upload} className='sr-only' aria-label='Upload lesson file' disabled={uploadProgress !== null} />
              <Button type='button' secondary disabled={uploadProgress !== null || loading} onClick={() => input.current?.click()} className='min-h-12 w-full'><ion-icon name='cloud-upload-outline' className='mr-2 text-xl' />{uploadProgress !== null ? uploadProgress === 100 ? "Processing upload…" : `Uploading ${uploadProgress}%` : "Upload file"}</Button>
              {uploadProgress !== null && <progress max={100} value={uploadProgress} aria-label='File upload progress' className='mt-3 h-2 w-full accent-dr-accent' />}
              <p className='mt-3 text-xs leading-relaxed text-dr-text-muted'>PDF, TXT, MD, PNG, WebP, JPEG, SVG, MP3, MP4, MOV and HTML. Raster images: up to 10 MiB; other files: up to 50 MiB. 100 files / 500 MiB per lesson.</p>
            </div>}
            <p className='mt-4 text-xs leading-relaxed text-dr-text-muted'>Files are available to the lesson owner and accepted collaborators, not public share links. Static raster images are compressed; other downloads are unchanged. HTML previews run isolated scripts with external resources, navigation, forms and popups restricted. Only open files you trust.</p>
            {error && <p role='alert' className='mt-4 rounded-xl bg-dr-danger/10 p-3 text-sm text-dr-danger'>{error}</p>}
            {message && <p role='status' className='mt-4 rounded-xl bg-dr-accent-light p-3 text-sm'>{message}</p>}
            {loading ? <p role='status' className='py-10 text-center text-dr-text-muted'>Loading files…</p> : files.length === 0 ? <p className='py-10 text-center text-sm text-dr-text-muted'>No files attached to this lesson yet.</p> : <ul className='mt-4 divide-y divide-dr-border'>
              {files.map((file) => <li key={file.id} className='py-4'>
                <div className='flex items-start gap-3'><ion-icon name='document-attach-outline' className='mt-1 shrink-0 text-2xl text-dr-accent' /><div className='min-w-0 flex-1'><p className='break-all text-sm font-semibold'>{file.name}</p><p className='mt-1 text-xs text-dr-text-muted'>{file.extension.slice(1).toUpperCase()} · {bytes(file.size)}</p></div></div>
                <div className='mt-3 flex flex-wrap gap-2'>
                  {[".html", ".htm"].includes(file.extension) && <Button type='button' secondary disabled={pending !== null} onClick={() => openFile(file, true)} className='min-h-11 text-sm'><ion-icon name='expand-outline' className='mr-2' />Preview</Button>}
                  <Button type='button' secondary disabled={pending !== null} onClick={() => openFile(file, false)} className='min-h-11 text-sm'><ion-icon name='download-outline' className='mr-2' />{pending === file.id ? "Working…" : "Download"}</Button>
                  {canManage && <button type='button' disabled={pending !== null} aria-label={`Delete ${file.name}`} onClick={() => setConfirmDelete(file.id)} className='flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-dr-border text-dr-danger disabled:opacity-50'><ion-icon name='trash-outline' /></button>}
                </div>
                {confirmDelete === file.id && <div className='mt-3 rounded-xl bg-dr-surface-light p-3'><p className='mb-3 text-sm'>Permanently delete this file?</p><div className='flex gap-2'><Button type='button' danger disabled={pending !== null} onClick={() => removeFile(file)} className='text-sm'>Delete</Button><Button type='button' secondary disabled={pending !== null} onClick={() => setConfirmDelete(null)} className='text-sm'>Cancel</Button></div></div>}
              </li>)}
            </ul>}
          </div>
        )}
      </div>
    </dialog>, document.body,
  );
};