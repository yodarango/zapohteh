/* eslint-disable react/prop-types */
import { useState } from "react";
import { BookPageDetails } from "./BookPageDetails";
import { useBookPageEditor } from "./BookPageEditor";
import { LibraryDialog } from "./LibraryDialog";

export function BookEditDialog({ book, categories, lists, shelves = [], onClose, onSaved, onDelete }) {
  const [busy, setBusy] = useState(false);
  const [chapterStatus, setChapterStatus] = useState("");
  const editor = useBookPageEditor(book, onSaved);
  const saving = busy || editor.status === "Saving…";
  const close = () => {
    if (editor.status === "Unsaved changes" && !window.confirm("Changes are still waiting to save. Close the editor anyway?")) return;
    onClose();
  };

  return <LibraryDialog title='Edit book' busy={saving} onClose={close}>
    {chapterStatus && <p role='status' className='mb-3 text-sm text-dr-text-muted'>{chapterStatus}</p>}
    <BookPageDetails
      book={book}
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
  </LibraryDialog>;
}