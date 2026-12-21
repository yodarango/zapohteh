/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Input, Switch } from "@ds";
import { AuthorInput, CategoryTree } from "@components/shared";
import { API_BASE, ROUTE_AUDIBLES } from "@constants";
import { authHeaders } from "@utils";
import { libraryRequest } from "../library/libraryApi";

const MODES = [
  { value: "manual", label: "Manual entry", icon: "pencil-outline" },
  { value: "tanjreen", label: "From Tanjreen", icon: "cloud-upload-outline" },
  { value: "link", label: "From link", icon: "link-outline" },
];

const MATERIAL_TYPES = [
  { value: "book", label: "Book", icon: "book-outline" },
  { value: "article", label: "Article", icon: "newspaper-outline" },
  { value: "blog", label: "Blog", icon: "globe-outline" },
];

async function audibleRequest(path = "", options = {}) {
  const response = await fetch(`${API_BASE}/audibles${path}`, { ...options, headers: authHeaders(options.body instanceof FormData ? null : "application/json") });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) throw new Error(result?.errors || result?.error || "Could not process audible request.");
  return result.data;
}

const optionClass = (active) => `flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 py-2 text-center text-sm font-medium transition-colors ${active ? "border-dr-accent bg-dr-accent-light text-dr-accent" : "border-dr-border text-dr-text-muted hover:border-dr-accent/50"}`;

export function AudibleCreateForm({ onQueued }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState("manual");
  const [categories, setCategories] = useState([]);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [materialType, setMaterialType] = useState("");
  const [subjectIds, setSubjectIds] = useState([]);
  const [file, setFile] = useState(null);
  const [textFile, setTextFile] = useState(null);
  const [zip, setZip] = useState(null);
  const [createVirtual, setCreateVirtual] = useState(false);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const zipInput = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    libraryRequest("", { signal: controller.signal })
      .then((library) => setCategories(library.categories))
      .catch((err) => { if (err.name !== "AbortError") setError(err.message); });
    return () => controller.abort();
  }, []);

  const changeMode = (value) => {
    if (busy) return;
    setMode(value);
    setError("");
    setMessage("");
  };

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (mode === "link") {
      if (!link.trim()) { setError("Enter a web page link."); return; }
      setBusy(true);
      try {
        await audibleRequest("/from-link", { method: "POST", body: JSON.stringify({ url: link.trim(), title: title.trim(), author: author.trim() }) });
        setLink("");
        setTitle("");
        setAuthor("");
        setMessage("Narration started. Follow its progress in the creation queue.");
        onQueued?.();
      } catch (err) { setError(err.message); } finally { setBusy(false); }
      return;
    }
    if (mode === "tanjreen") {
      if (!zip || zip.size > 150 * 1024 * 1024) { setError("Choose a Tanjreen ZIP file up to 150 MB."); return; }
      setBusy(true);
      try {
        const body = new FormData();
        body.append("file", zip);
        body.append("author", author.trim());
        body.append("createVirtual", String(createVirtual));
        const result = await audibleRequest("/tanjreen", { method: "POST", body });
        setMessage(result.warning || (createVirtual ? "Audible created. The Virtual has been queued; check the creation queue for progress." : "Audible created."));
        setZip(null);
        setAuthor("");
        if (zipInput.current) zipInput.current.value = "";
        onQueued?.();
      } catch (err) { setError(err.message); } finally { setBusy(false); }
      return;
    }
    if (!materialType) { setError("Choose a type."); return; }
    if (!file || file.size === 0 || file.size > 100 * 1024 * 1024) { setError("Choose an audio file up to 100 MB."); return; }
    if (!textFile || textFile.size === 0 || textFile.size > 25 * 1024 * 1024) { setError("Choose a narration text file up to 25 MB."); return; }
    setBusy(true);
    try {
      const body = new FormData();
      body.append("title", title.trim());
      body.append("author", author.trim());
      body.append("materialType", materialType);
      subjectIds.forEach((subjectId) => body.append("subjectIds", String(subjectId)));
      body.append("file", file);
      body.append("text", textFile);
      await audibleRequest("", { method: "POST", body });
      onQueued?.();
      navigate(ROUTE_AUDIBLES);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return <form onSubmit={submit} className='flex flex-col gap-4'>
    <fieldset disabled={busy} className='flex min-w-0 flex-col gap-3'>
      <div className='flex flex-col gap-2'>
        <span className='text-sm font-medium text-dr-text'>Creation method</span>
        <div className='flex flex-wrap gap-3'>
          {MODES.map((option) => <label key={option.value} className={optionClass(mode === option.value)}>
            <input type='radio' name='audible-mode' value={option.value} checked={mode === option.value} onChange={() => changeMode(option.value)} className='sr-only' />
            <ion-icon name={option.icon} aria-hidden='true' />
            {option.label}
          </label>)}
        </div>
      </div>
      {message && <p role='status' className='rounded-xl bg-dr-accent-light p-3 text-sm text-dr-text'>{message}</p>}

      {mode === "manual" && <>
        <fieldset className='flex flex-col gap-2'>
          <legend className='mb-2 text-sm font-medium text-dr-text'>Type <span className='text-dr-danger'>*</span></legend>
          <div className='flex flex-wrap gap-3'>
            {MATERIAL_TYPES.map((option) => <label key={option.value} className={optionClass(materialType === option.value)}>
              <input type='radio' name='audible-type' value={option.value} checked={materialType === option.value} onChange={() => setMaterialType(option.value)} required className='sr-only' />
              <ion-icon name={option.icon} aria-hidden='true' />
              {option.label}
            </label>)}
          </div>
        </fieldset>
        <Input aria-label='Name' maxLength={500} value={title} onChange={(event) => setTitle(event.target.value)} placeholder='Name (optional, defaults to the filename)' />
        <label className='block space-y-1'><span className='text-sm font-medium text-dr-text'>Author</span><AuthorInput maxLength={500} value={author} onChange={(event) => setAuthor(event.target.value)} placeholder='Required to complete review' /><span className='text-xs text-dr-text-muted'>Without an author, this audible remains marked to review.</span></label>
        <fieldset className='flex flex-col gap-2'>
          <legend className='mb-2 text-sm font-medium text-dr-text'>Subjects</legend>
          {categories.length ? <CategoryTree categories={categories} selectedIds={subjectIds} onToggle={(value) => setSubjectIds((current) => current.includes(value) ? current.filter((id) => id !== value) : [...current, value])} disabled={busy} /> : <p className='text-xs text-dr-text-muted'>Create subjects in Organization to organize audibles.</p>}
        </fieldset>
        <label className='block space-y-1'><span className='text-sm font-medium text-dr-text'>Audio file <span className='text-dr-danger'>*</span> (100 MB maximum)</span><Input required type='file' accept='audio/*,.mp3,.m4a,.wav,.ogg,.flac' onChange={(event) => setFile(event.target.files?.[0] || null)} /></label>
        <label className='block space-y-1'><span className='text-sm font-medium text-dr-text'>Narration text <span className='text-dr-danger'>*</span> (UTF-8, 25 MB maximum)</span><Input required type='file' accept='.txt,.md,text/plain,text/markdown' onChange={(event) => setTextFile(event.target.files?.[0] || null)} /><span className='text-xs text-dr-text-muted'>Upload the text corresponding to this recording.</span></label>
      </>}


      {mode === "tanjreen" && <>
        <p className='text-xs text-dr-text-muted'>Upload a finished Tanjreen ZIP with its audio, text, cover and description. The description and your subjects are sent to the AI provider to select one subject. The audible type will be Book.</p>
        <label className='block space-y-1'><span className='text-sm font-medium text-dr-text'>Tanjreen ZIP <span className='text-dr-danger'>*</span> (150 MB maximum)</span><Input ref={zipInput} required type='file' accept='.zip,application/zip' onChange={(event) => { setZip(event.target.files?.[0] || null); setMessage(""); }} /></label>
        <label className='block space-y-1'><span className='text-sm font-medium text-dr-text'>Author</span><AuthorInput maxLength={500} value={author} onChange={(event) => setAuthor(event.target.value)} placeholder='Required to complete review' /><span className='text-xs text-dr-text-muted'>Without an author, this audible remains marked to review.</span></label>
        <div className='flex items-center justify-between'><label htmlFor='tanjreen-create-virtual' className='text-sm font-medium text-dr-text'>Create virtual from original</label><Switch id='tanjreen-create-virtual' primary size='small' checked={createVirtual} onChange={setCreateVirtual} /></div>
      </>}

      {mode === "link" && <>
        <p className='text-xs text-dr-text-muted'>Send a public web page to Tanjreen for narration. The finished audio is saved as an Article; you can edit its details later.</p>
        <Input aria-label='Web page link' required type='url' maxLength={4096} value={link} onChange={(event) => setLink(event.target.value)} placeholder='https://example.com/article' />
        <Input aria-label='Name' maxLength={500} value={title} onChange={(event) => setTitle(event.target.value)} placeholder='Name (optional, defaults to the page title)' />
        <label className='block space-y-1'><span className='text-sm font-medium text-dr-text'>Author</span><AuthorInput maxLength={500} value={author} onChange={(event) => setAuthor(event.target.value)} placeholder='Optional' /></label>
      </>}
    </fieldset>
    {error && <p role='alert' className='rounded-xl bg-dr-danger/10 p-3 text-sm text-dr-danger'>{error}</p>}
    {busy ? (
      <div className='flex items-center justify-center gap-2 py-2.5 text-dr-text-muted animate-pulse'>
        <ion-icon name='headset-outline' className='text-dr-accent' aria-hidden='true' />
        <span>Submitting your audible...</span>
      </div>
    ) : (
      <Button type='submit' primary className='w-full'>{mode === "tanjreen" ? "Import audible" : "Create audible"}</Button>
    )}
  </form>;
}

