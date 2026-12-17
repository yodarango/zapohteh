/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { useBlocker } from "react-router-dom";
import { Button, TextArea } from "@ds";
import { libraryRequest } from "./libraryApi";

export function ReferenceBatch({ autoSubjects, autoChapters, onPendingChange }) {
  const [text, setText] = useState("");
  const [items, setItems] = useState([]);
  const queue = useRef([]);
  const working = useRef(false);
  const request = useRef(null);
  const pending = items.some((item) => item.status !== "saved");
  const blocker = useBlocker(pending);
  const refresh = () => setItems(queue.current.map((item) => ({ ...item })));

  useEffect(() => { onPendingChange(pending); }, [pending, onPendingChange]);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm("Leave this page? Unfinished references will be lost; saved books will remain.")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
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
        const post = (path, payload = {}) => libraryRequest(path, { method: "POST", body: JSON.stringify(payload), signal: controller.signal });
        const stage = (message) => { item.status = "processing"; item.message = message; refresh(); };
        try {
          if (!item.metadata) {
            stage("Identifying book from reference…");
            const metadata = await post("/ai/reference", { reference: item.reference });
            if (!metadata.title?.trim() || !metadata.author?.trim()) throw new Error(metadata.warning || "Could not identify the title and author.");
            item.metadata = metadata;
          }
          if (item.autoChapters && !item.chapters) {
            stage("Researching chapter summaries…");
            const result = await post("/ai/chapters", { title: item.metadata.title, author: item.metadata.author, isbn: item.metadata.isbn || "", publicationDate: item.metadata.publicationDate || "" });
            item.chapters = result.chapters;
            item.chapterWarning = result.warning || (!result.chapters.length ? "AI could not reliably identify chapters for this edition." : "");
          }
          if (!item.bookId) {
            stage("Saving book for review…");
            const metadata = item.metadata;
            const saved = await post("/books", { title: metadata.title, author: metadata.author, description: metadata.description || "", isbn: metadata.isbn || "", publicationDate: metadata.publicationDate || "", location: "", coverImageId: "", originalImageId: "", categoryIds: [], listIds: [], chapters: item.chapters || [], reviewRequired: true, reviewWarning: [metadata.warning, item.chapterWarning].filter(Boolean).join(" "), batchKey: item.id });
            item.bookId = saved.id;
          }
          if (item.autoSubjects && !item.subjectsDone) {
            stage("Selecting subjects with AI…");
            await post(`/books/${item.bookId}/auto-subjects`);
            item.subjectsDone = true;
          }
          if (!item.originalImageId) {
            stage("Finding a likely web cover…");
            const image = await post(`/books/${item.bookId}/web-cover`);
            item.originalImageId = image.id;
          }
          if (!item.generatedImageId) {
            stage("Reconstructing cover…");
            const cover = await post("/ai/cover", { imageId: item.originalImageId, title: item.metadata.title, author: item.metadata.author, artistic: false });
            item.generatedImageId = cover.id;
          }
          stage("Saving reconstructed cover…");
          await post(`/books/${item.bookId}/reconstructed-cover`, { imageId: item.generatedImageId, originalImageId: item.originalImageId });
          item.status = "saved";
          item.message = ["Saved for review.", item.metadata.warning, item.chapterWarning].filter(Boolean).join(" ");
        } catch (err) {
          if (controller.signal.aborted) return;
          item.status = "failed";
          item.message = `${item.bookId ? "Book saved for review. " : ""}${err.message}`;
        } finally {
          request.current = null;
          if (!controller.signal.aborted) refresh();
        }
      }
    } finally { working.current = false; }
  };

  const add = (event) => {
    event.preventDefault();
    const references = text.split(/\r\n|\n|\r/).map((line) => line.trim()).filter(Boolean);
    if (!references.length) return;
    queue.current.push(...references.map((reference) => ({ id: crypto.randomUUID(), reference, autoSubjects, autoChapters, status: "queued", message: "Waiting" })));
    setText("");
    refresh();
    run();
  };

  return <section className='space-y-4 rounded-xl border border-dashed border-dr-border bg-dr-bg p-4'>
    <h3 className='font-semibold'>Create books from references</h3>
    <p className='text-sm text-dr-text-muted'>Enter one Chicago, Turabian, APA, MLA, or other reference per line. Blank lines are ignored. Each book is saved for review, optionally classified, then a likely cover is retrieved from Open Library and sent to the AI provider for reconstruction. Matches and generated covers may be inaccurate. Keep this page open until processing finishes.</p>
    <form onSubmit={add} className='space-y-3'>
      <label htmlFor='book-references' className='text-sm font-semibold'>Book references</label>
      <TextArea id='book-references' required minRows={4} maxCharacters={10000} value={text} onChange={(event) => setText(event.target.value)} />
      <Button secondary type='submit' disabled={!text.trim()}>Add references to queue</Button>
    </form>
    {items.length > 0 && <ol className='space-y-2' aria-label='Reference processing queue'>{items.map((item) => <li key={item.id} className='rounded-lg border border-dr-border bg-dr-surface p-3 text-sm'>
      <p className='break-words font-semibold'>{item.reference}</p>
      <p role={item.status === "failed" ? "alert" : undefined} className={item.status === "failed" ? "text-dr-danger" : "text-dr-text-muted"}>{item.message}</p>
      {item.status === "failed" && <button type='button' className='mr-4 mt-2 font-semibold text-dr-accent underline' onClick={() => { const entry = queue.current.find((value) => value.id === item.id); entry.status = "queued"; entry.message = "Waiting"; refresh(); run(); }}>Retry</button>}
      {item.status !== "processing" && <button type='button' className='mt-2 text-dr-text-muted underline' onClick={() => { queue.current = queue.current.filter((value) => value.id !== item.id); refresh(); }}>Remove from queue</button>}
    </li>)}</ol>}
  </section>;
}