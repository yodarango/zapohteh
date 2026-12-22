/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { useBlocker } from "react-router-dom";
import { Input, Switch } from "@ds";
import { libraryRequest, normalizeBookIdentity } from "./libraryApi";
import { prepareBookCover } from "./prepareBookCover";

export function BookBatch({ onPendingChange, autoSubjects, autoChapters }) {
  const [items, setItems] = useState([]);
  const [artistic, setArtistic] = useState(false);
  const [error, setError] = useState("");
  const queue = useRef([]);
  const working = useRef(false);
  const request = useRef(null);
  const input = useRef(null);
  const pending = items.some((item) => item.status !== "saved");
  const blocker = useBlocker(pending);
  useEffect(() => { onPendingChange(pending); }, [pending, onPendingChange]);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm("Leave this page? Unfinished book photos will be lost.")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  const refresh = () => setItems(queue.current.map((item) => ({ ...item })));
  useEffect(() => {
    const warn = (event) => {
      if (queue.current.some((item) => item.status !== "saved")) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); request.current?.abort(); };
  }, []);

  const run = async () => {
    if (working.current) return;
    working.current = true;
    try {
      for (;;) {
        const item = queue.current.find((entry) => entry.status === "queued");
        if (!item) break;
        const controller = new AbortController();
        request.current = controller;
        const post = (path, payload) => libraryRequest(path, { method: "POST", body: JSON.stringify(payload), signal: controller.signal });
        const stage = (message) => { item.status = "processing"; item.message = message; refresh(); };
        try {
          if (!item.imageId) {
            stage("Preparing photo…");
            item.file = await prepareBookCover(item.file, { signal: controller.signal });
            stage("Uploading photo…");
            const body = new FormData(); body.append("file", item.file);
            const image = await libraryRequest("/images", { method: "POST", body, signal: controller.signal });
            item.imageId = image.id;
          }
          if (!item.metadata) {
            stage("Identifying book…");
            const identified = await post("/ai/identify", { imageId: item.imageId });
            item.metadata = normalizeBookIdentity(identified, { filename: item.name });
          }
          if (item.autoChapters && !item.chapters) {
            stage("Researching chapters…");
            try {
              const result = await post("/ai/chapters", { title: item.metadata.title, author: item.metadata.author, isbn: item.metadata.isbn || "", publicationDate: item.metadata.publicationDate || "" });
              item.chapters = result.chapters;
              item.warning = [item.metadata.warning, result.warning || (!result.chapters.length ? "AI could not reliably identify chapters for this edition." : "")].filter(Boolean).join(" ");
            } catch (chapterErr) {
              if (controller.signal.aborted) return;
              item.chapters = [];
              item.warning = [item.metadata.warning, "Chapter summaries could not be generated online for this book."].filter(Boolean).join(" ");
              if (chapterErr.name === "AbortError") return;
            }
          }
          if (!item.coverId) {
            stage("Reconstructing cover…");
            try {
              const cover = await post("/ai/cover", { imageId: item.imageId, title: item.metadata.title, author: item.metadata.author, artistic: item.artistic });
              item.coverId = cover.id;
            } catch (coverErr) {
              if (controller.signal.aborted) return;
              item.warning = [item.warning || item.metadata.warning, "An AI cover could not be generated; the source photo was used instead."].filter(Boolean).join(" ");
              item.coverId = item.imageId;
            }
          }
          stage("Saving book…");
          const saved = await post("/books", { title: item.metadata.title, author: item.metadata.author, description: item.metadata.description || "", isbn: item.metadata.isbn || "", publicationDate: item.metadata.publicationDate || "", totalPages: item.metadata.pageCount > 0 ? item.metadata.pageCount : null, coverImageId: item.coverId, originalImageId: item.imageId, categoryIds: [], listIds: [], chapters: item.chapters || [], reviewRequired: true, reviewWarning: item.warning || item.metadata.warning || "", batchKey: item.id });
          if (item.autoSubjects) {
            stage("Selecting subjects with AI…");
            try { await post(`/books/${saved.id}/auto-subjects`, {}); }
            catch { if (controller.signal.aborted) return; item.warning = [item.warning, "Automatic subject selection failed; choose subjects manually after review."].filter(Boolean).join(" "); }
          }
          item.status = "saved";
          item.message = item.warning || item.metadata.warning ? `Saved for review. ${item.warning || item.metadata.warning}` : "Saved for review";
          item.file = null;
        } catch (err) {
          if (controller.signal.aborted) return;
          item.status = "failed";
          item.message = err.message;
        } finally {
          request.current = null;
          if (!controller.signal.aborted) refresh();
        }
      }
    } finally { working.current = false; }
  };

  const add = (files) => {
    const selected = Array.from(files || []);
    const valid = selected.filter((file) => ["image/jpeg", "image/png"].includes(file.type) && file.size > 0);
    setError(valid.length !== selected.length ? "Some files were not added. Choose nonempty JPEG or PNG photos; export HEIC photos as JPEG first." : "");
    queue.current.push(...valid.map((file) => ({ id: crypto.randomUUID(), name: file.name, file, artistic, autoSubjects, autoChapters, status: "queued", message: "Waiting" })));
    refresh();
    run();
  };

  return <section className='space-y-4 rounded-xl border border-dr-border bg-dr-bg p-4'>
    <h3 className='font-semibold'>Batch processing</h3>
    <p className='text-sm text-dr-text-muted'>Add photos as quickly as you like. Books are processed one at a time and saved for review. Keep this page open until the queue finishes; leaving or refreshing loses unfinished photos.</p>
    <div className='flex items-center gap-3 text-sm'><Switch id='batch-artistic-cover' size='small' checked={artistic} onChange={setArtistic} /><label htmlFor='batch-artistic-cover'>Allow artistic AI covers for photos added from now on (adapt classical nudity or reinterpret artwork that cannot be copied).</label></div>
    <div onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); add(event.dataTransfer.files); }}>
      <Input ref={input} type='file' accept='image/jpeg,image/png' multiple className='sr-only' aria-label='Add book cover photos to queue' onChange={(event) => { add(event.target.files); event.target.value = ""; }} />
      <button type='button' onClick={() => input.current?.click()} className='flex min-h-28 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-dr-border bg-dr-surface-light p-3 text-sm text-dr-text-muted hover:border-dr-accent'><ion-icon name='cloud-upload-outline' className='text-2xl' aria-hidden='true' />Click or drop cover photos to add to queue<span className='text-xs'>JPEG or PNG · Large photos are resized in your browser · Sent to the compression service and AI provider</span></button>
    </div>
    {error && <p role='alert' className='text-sm text-dr-danger'>{error}</p>}
    {items.length > 0 && <ol className='space-y-2' aria-label='Book processing queue'>{items.map((item) => <li key={item.id} className='rounded-lg border border-dr-border bg-dr-surface p-3 text-sm'>
      <p className='break-all font-semibold'>{item.name}</p><p role={item.status === "failed" ? "alert" : undefined} className={item.status === "failed" ? "text-dr-danger" : "text-dr-text-muted"}>{item.message}</p>
      {item.status === "failed" && <button type='button' className='mr-4 mt-2 font-semibold text-dr-accent underline' onClick={() => { const entry = queue.current.find((value) => value.id === item.id); entry.status = "queued"; entry.message = "Waiting"; refresh(); run(); }}>Retry</button>}
      {item.status !== "processing" && <button type='button' className='mt-2 text-dr-text-muted underline' onClick={() => { queue.current = queue.current.filter((value) => value.id !== item.id); refresh(); }}>Remove from queue</button>}
    </li>)}</ol>}
  </section>;
}