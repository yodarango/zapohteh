import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { API_BASE, ROUTE_AUDIBLES } from "@constants";
import { CompletionButton, ContentRating, ContentLinks } from "@components/shared";
import { Tooltip } from "@ds";
import { authHeaders } from "@utils";
import { categoryPath, libraryRequest } from "../library/libraryApi";

const control = "w-full rounded-xl border border-dr-border bg-dr-surface px-3 py-2 text-dr-text";

async function audibleRequest(path = "", options = {}) {
  const response = await fetch(`${API_BASE}/audibles${path}`, { ...options, headers: authHeaders(options.body instanceof FormData ? null : "application/json") });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) throw new Error(result?.errors || result?.error || "Could not process audible request.");
  return result.data;
}

export function AudiblesView() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(null);
  const [audioURL, setAudioURL] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    audibleRequest("", { signal: controller.signal }).then(setItems).catch((err) => { if (err.name !== "AbortError") setError(err.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!playing) return undefined;
    const controller = new AbortController(); let url;
    setAudioURL(""); setError("");
    fetch(`${API_BASE}/audibles/${playing.id}/audio`, { headers: authHeaders(null), signal: controller.signal }).then((response) => { if (!response.ok) throw new Error("Could not load audio."); return response.blob(); }).then((blob) => { if (!controller.signal.aborted) { url = URL.createObjectURL(blob); setAudioURL(url); } }).catch((err) => { if (err.name !== "AbortError") setError(err.message); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [playing]);

  const remove = async (item) => {
    if (!window.confirm(`Delete “${item.title}”?`)) return;
    try { await audibleRequest(`/${item.id}`, { method: "DELETE" }); setItems((current) => current.filter((a) => a.id !== item.id)); if (playing?.id === item.id) setPlaying(null); }
    catch (err) { setError(err.message); }
  };

  return <main className='mx-auto max-w-7xl p-5 sm:p-8'>
    <header className='mb-6 flex items-center justify-between gap-4'><h1 className='text-2xl font-bold text-dr-text'>Audibles</h1><Link to={`${ROUTE_AUDIBLES}/new`} className='rounded-xl bg-dr-accent px-4 py-2 font-semibold text-white'>Create audible</Link></header>
    {error && <p role='alert' className='mb-4 text-dr-danger'>{error}</p>}
    {loading ? <p role='status'>Loading audibles…</p> : !items.length ? <p className='text-dr-text-muted'>No audibles yet. Upload an audio file to get started.</p> : <div className='grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'>
      {items.map((item) => <article key={item.id} className='min-w-0'>
        <div className='relative aspect-square overflow-hidden rounded-xl bg-dr-accent-light'>
          <button type='button' onClick={() => setPlaying(item)} aria-label={`Play ${item.title}`} className='flex h-full w-full items-center justify-center text-dr-accent hover:bg-dr-accent/10'>{item.coverImagePath ? <img src={item.coverImagePath} alt='' className='h-full w-full object-cover' /> : <ion-icon name='headset-outline' className='text-6xl' aria-hidden='true' />}</button>
          <CompletionButton kind='audible' id={item.id} className='absolute right-2 top-2 z-10' />
        </div>
        <Tooltip align='auto' className='mt-2 w-full min-w-0 font-semibold text-dr-text' hoverTrigger={<span tabIndex={0} className='block w-full truncate'>{item.title}</span>}>{item.title}</Tooltip>
        <ContentRating contentType='audible' contentId={item.id} label={`Your rating for ${item.title}`} />
      </article>)}
    </div>}
    {playing && <section className='fixed inset-x-0 bottom-0 z-30 border-t border-dr-border bg-dr-surface p-4 shadow-lg' aria-label={`Playing ${playing.title}`}><div className='mx-auto flex max-w-4xl flex-wrap items-center gap-3'><strong className='min-w-0 flex-1 truncate'>{playing.title}</strong>{audioURL ? <audio controls autoPlay src={audioURL} className='max-w-full' /> : <span role='status'>{error ? "Audio unavailable" : "Loading audio…"}</span>}<Link className='text-sm text-dr-accent' to={`${ROUTE_AUDIBLES}/${playing.id}/edit`}>Edit</Link><button type='button' className='text-sm text-dr-danger' onClick={() => remove(playing)}>Delete</button><button type='button' aria-label='Close player' onClick={() => setPlaying(null)}><ion-icon name='close-outline' className='text-2xl' /></button></div></section>}
  </main>;
}

export function AudibleFormView() {
  const { id } = useParams(); const navigate = useNavigate();
  const [categories, setCategories] = useState([]); const [title, setTitle] = useState(""); const [materialType, setMaterialType] = useState(""); const [subjectId, setSubjectId] = useState(""); const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([libraryRequest("", { signal: controller.signal }), id ? audibleRequest("", { signal: controller.signal }) : Promise.resolve([])]).then(([library, items]) => {
      setCategories(library.categories);
      if (id) { const item = items.find((entry) => String(entry.id) === id); if (!item) throw new Error("Audible not found."); setTitle(item.title); setMaterialType(item.materialType); setSubjectId(item.subjectId ? String(item.subjectId) : ""); }
    }).catch((err) => { if (err.name !== "AbortError") setError(err.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id]);
  const submit = async (event) => {
    event.preventDefault(); setError("");
    if (!id && (!file || file.size === 0 || file.size > 100 * 1024 * 1024)) { setError("Choose an audio file up to 100 MB."); return; }
    setBusy(true);
    try {
      if (id) await audibleRequest(`/${id}`, { method: "PUT", body: JSON.stringify({ title: title.trim(), materialType, subjectId: Number(subjectId) }) });
      else { const body = new FormData(); body.append("title", title.trim()); body.append("materialType", materialType); body.append("subjectId", subjectId); body.append("file", file); await audibleRequest("", { method: "POST", body }); }
      navigate(ROUTE_AUDIBLES);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return <main className='mx-auto max-w-2xl p-5 sm:p-8'><Link to={ROUTE_AUDIBLES} className='text-sm text-dr-accent'>Back to audibles</Link><h1 className='my-5 text-2xl font-bold'>{id ? "Edit audible" : "Create audible"}</h1>{error && <p role='alert' className='mb-4 text-dr-danger'>{error}</p>}{loading ? <p>Loading…</p> : <form onSubmit={submit} className='space-y-5'>
    <label className='block space-y-1'><span className='font-semibold'>Type *</span><select required value={materialType} onChange={(event) => setMaterialType(event.target.value)} className={control}><option value=''>Choose a type</option><option value='book'>Book</option><option value='article'>Article</option><option value='blog'>Blog</option></select></label>
    <label className='block space-y-1'><span className='font-semibold'>Name {id ? "*" : "(optional)"}</span><input required={!!id} maxLength={500} value={title} onChange={(event) => setTitle(event.target.value)} placeholder='Defaults to the filename' className={control} /></label>
    <label className='block space-y-1'><span className='font-semibold'>Subject *</span><select required value={subjectId} onChange={(event) => setSubjectId(event.target.value)} className={control}><option value=''>Choose a subject</option>{categories.map((category) => <option key={category.id} value={category.id}>{categoryPath(category, categories)}</option>)}</select>{!categories.length && <span className='block text-sm text-dr-text-muted'>Create a subject in Organization first.</span>}</label>
    {!id && <label className='block space-y-1'><span className='font-semibold'>Audio file * (100 MB maximum)</span><input required type='file' accept='audio/*,.mp3,.m4a,.wav,.ogg,.flac' onChange={(event) => setFile(event.target.files?.[0] || null)} className={control} /></label>}
    {id && <ContentLinks kind='audible' id={id} />}
    <button type='submit' disabled={busy} className='rounded-xl bg-dr-accent px-5 py-2 font-semibold text-white disabled:opacity-50'>{busy ? "Saving…" : "Save audible"}</button>
  </form>}</main>;
}