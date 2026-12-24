/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { BookPageDetails } from "./BookPageDetails";
import { useBookPageEditor } from "./BookPageEditor";
import { LibraryDialog } from "./LibraryDialog";
import { libraryRequest } from "./libraryApi";

export function BookEditDialog({ book, categories, lists, shelves = [], onClose, onSaved, onDelete }) {
  const [busy, setBusy] = useState(false);
  const [chapterStatus, setChapterStatus] = useState("");
  const [full, setFull] = useState(null);
  const [loadError, setLoadError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    libraryRequest(`/books/${book.id}`, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setFull(result.book || null);
      })
      .catch((err) => {
        if (err.name !== "AbortError") setLoadError(err.message);
      });
    return () => controller.abort();
  }, [book.id]);
  const editor = useBookPageEditor(full || book, onSaved);
  const saving = busy || editor.status === "Saving…";
  const close = () => {
    if (editor.status === "Unsaved changes" && !window.confirm("Changes are still waiting to save. Close the editor anyway?")) return;
    onClose();
  };

  return <LibraryDialog title='Edit book' busy={saving} onClose={close}>
    {loadError && <p role='alert' className='mb-3 text-sm text-dr-danger'>{loadError}</p>}
    {!full && !loadError && <p role='status' className='mb-3 text-sm text-dr-text-muted'>Loading book…</p>}
    {full && <>
      {chapterStatus && <p role='status' className='mb-3 text-sm text-dr-text-muted'>{chapterStatus}</p>}
      <BookPageDetails
        book={full}
        editor={editor}
        categories={categories}
        lists={lists}
        shelves={shelves}
        modal
        onBusyChange={setBusy}
        onDelete={onDelete}
        onChapterStatus={setChapterStatus}
        onChaptersGenerated={async (chapters, warning) => {
          editor.change({ chapters });
          setChapterStatus(`Chapter summaries generated; saving automatically.${warning ? ` ${warning}` : ""}`);
        }}
      />
    </>}
  </LibraryDialog>;
}