/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { API_BASE, ROUTE_LEARN, ROUTE_VIRTUAL_READER } from "@constants";
import { authHeaders } from "@utils";
import { Magnify } from "@ds";

const types = { ".pdf": "application/pdf", ".txt": "text/plain", ".md": "text/plain", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml", ".mp3": "audio/mpeg", ".mp4": "video/mp4", ".mov": "video/quicktime" };

export function LessonAssetView({ virtual = false }) {
  const { topic = "", asset = "" } = useParams();
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const lesson = `${virtual ? ROUTE_VIRTUAL_READER : ROUTE_LEARN}/${encodeURIComponent(topic)}`;
  const id = /^([a-f0-9]{64}|[a-f0-9]{32})-/.exec(asset)?.[1];
  const endpoint = id?.length === 64 ? "lesson-generated-files" : "lesson-files";
  const query = `topic=${encodeURIComponent(topic)}`;

  useEffect(() => {
    const controller = new AbortController();
    let url;
    setPreview(null); setError(""); setLoading(true);
    const load = async () => {
      if (!id) throw new Error("Asset not found.");
      const listResponse = await fetch(`${API_BASE}/${endpoint}?${query}`, { headers: authHeaders(), signal: controller.signal });
      const list = await listResponse.json();
      if (!listResponse.ok || !list.success) throw new Error(list.errors || list.error || "Could not load assets");
      const file = list.data?.find((item) => item.id === id);
      if (!file) throw new Error("Asset not found.");
      const html = [".html", ".htm"].includes(file.extension);
      const response = await fetch(`${API_BASE}/${endpoint}/${file.id}?${query}${html ? "&preview=1" : ""}`, { headers: authHeaders(), signal: controller.signal });
      if (!response.ok) { const result = await response.json().catch(() => null); throw new Error(result?.errors || "Could not open asset"); }
      if (html) {
        const content = await response.text();
        if (!controller.signal.aborted) setPreview({ file, html: content });
      } else {
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(new Blob([blob], { type: types[file.extension] || "application/octet-stream" }));
        setPreview({ file, url });
      }
    };
    load().catch((err) => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [id, query, endpoint]);

  return <main className='flex h-dvh flex-col bg-dr-surface p-4'>
    <header className='mb-3 flex items-center justify-between gap-3'><h2 className='truncate font-bold'>{preview?.file.name || "Asset preview"}</h2><Link to={lesson} aria-label='Close preview' className='rounded-lg p-2'><ion-icon name='close-outline' className='text-2xl' /></Link></header>
    {loading ? <p role='status' className='text-sm text-dr-text-muted'>Loading asset…</p> : error ? <p role='alert' className='text-sm text-dr-danger'>{error}</p> : preview && (preview.html !== undefined ? <iframe title={preview.file.name} sandbox='allow-scripts' srcDoc={preview.html} className='min-h-0 w-full flex-1 bg-white' /> : [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"].includes(preview.file.extension) ? <Magnify src={preview.url} alt={preview.file.name} className='min-h-0 flex-1' /> : [".mp3", ".mp4", ".mov"].includes(preview.file.extension) ? <video src={preview.url} controls className='min-h-0 w-full flex-1' /> : preview.file.extension === ".pdf" ? <iframe title={preview.file.name} src={preview.url} referrerPolicy='no-referrer' className='min-h-0 w-full flex-1 bg-white' /> : <iframe title={preview.file.name} sandbox='' src={preview.url} className='min-h-0 w-full flex-1 bg-white' />)}
  </main>;
}