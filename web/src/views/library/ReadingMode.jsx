/* eslint-disable react/prop-types */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Portal, Select, Tabs, TabItem, TabContent } from "@ds";
import { ChatModal } from "../learn/ChatModal";
import {
  API_GET_HIGHLIGHTS,
  API_NOTE_IMAGE_TO_TEXT,
  getLayerZIndex,
} from "@constants";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";
import { LibraryImage } from "./LibraryImage";
import { BookProgressEditor } from "./BookProgressEditor";
import { formatReadingTime, useReadingTimer } from "./useReadingTimer";
import { libraryRequest } from "./libraryApi";
import { prepareBookCover } from "./prepareBookCover";
import { GardenNoteInput } from "../../components/GardenNoteInput";

const READ_ACTIONS = [
  { id: "note", label: "Note", icon: "document-text-outline" },
  { id: "excerpt", label: "Excerpt", icon: "bookmark-outline" },
  {
    id: "excerptNote",
    label: "Excerpt note",
    icon: "chatbox-ellipses-outline",
  },
];

const iconButton =
  "flex h-10 w-10 items-center justify-center rounded-full text-2xl transition hover:bg-dr-accent-light focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dr-accent disabled:opacity-40";

// Transcribes and corrects a photographed note without saving it. This shares the
// same server endpoint as the note panel's photo button.
async function noteImageToText(file) {
  const prepared = await prepareBookCover(file);
  const body = new FormData();
  body.append("file", prepared);
  const response = await fetch(API_NOTE_IMAGE_TO_TEXT, {
    method: "POST",
    headers: authHeaders(null),
    body,
  });
  const result = await response.json();
  if (
    !response.ok ||
    !result.success ||
    result.error ||
    result.errors ||
    typeof result.data?.text !== "string"
  ) {
    throw new Error(
      result.error || result.errors || "Could not read the note photo",
    );
  }
  return result.data.text;
}

function excerptLabel(item) {
  const reference = item.pageReference ? `${item.pageReference} · ` : "";
  const text = String(item.content || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48);
  return `${reference}${text || "Excerpt"}`;
}

function CapturePanel({
  bookId,
  action,
  highlights,
  colorsError,
  excerpts,
  excerptsLoading,
  excerptsError,
  onClose,
  onSaved,
}) {
  const { showToast } = useAppContext();
  const [tab, setTab] = useState(0);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [color, setColor] = useState("");
  const [excerptId, setExcerptId] = useState("");
  const [highlightId, setHighlightId] = useState("");
  const [content, setContent] = useState("");
  const [pageReference, setPageReference] = useState("");
  const [comment, setComment] = useState("");
  const fileRef = useRef(null);

  const colorOptions = useMemo(() => {
    const seen = new Set();
    const options = [{ value: "", label: "No color" }];
    for (const highlight of highlights || []) {
      if (!highlight?.color || seen.has(highlight.color)) continue;
      seen.add(highlight.color);
      options.push({
        value: highlight.color,
        label: highlight.label || highlight.color,
        color: highlight.color,
      });
    }
    return options;
  }, [highlights]);

  const excerptOptions = useMemo(
    () =>
      (excerpts || []).map((item) => ({
        value: String(item.id),
        label: excerptLabel(item),
      })),
    [excerpts],
  );

  const categoryOptions = useMemo(
    () =>
      (highlights || []).map((item) => ({
        value: String(item.id),
        label: item.label || item.color,
        color: item.color,
      })),
    [highlights],
  );

  // Default the excerpt note to the latest excerpt (the list is newest first).
  useEffect(() => {
    if (!excerpts?.length) return;
    setExcerptId((current) => current || String(excerpts[0].id));
  }, [excerpts]);

  const title =
    action === "note"
      ? "Book note"
      : action === "excerpt"
        ? "Excerpt"
        : "Excerpt note";
  const showsColor = action === "note";
  const needsExcerpt = action === "excerptNote";
  const needsCategory = action === "excerpt";

  const runAutomatic = async (file) => {
    if (busy || !file) return;
    if (!["image/jpeg", "image/png"].includes(file.type) || !file.size) {
      setError(
        "Choose a nonempty JPEG or PNG photograph. Export HEIC photos as JPEG first.",
      );
      return;
    }
    if (needsExcerpt && !excerptId) {
      setError("Choose an excerpt first.");
      return;
    }
    if (needsCategory && !highlightId) {
      setError("Choose a category before uploading an image.");
      return;
    }
    setError("");
    try {
      if (action === "note") {
        setBusy("Reading note with AI…");
        const text = await noteImageToText(file);
        setBusy("Saving note…");
        await libraryRequest(`/books/${bookId}/notes`, {
          method: "POST",
          body: JSON.stringify({
            body: text,
            color,
            comment: "",
            isPrivate: false,
          }),
        });
        showToast({ type: "success", message: "Note saved" });
      } else if (action === "excerpt") {
        setBusy("Reading excerpt with AI…");
        const prepared = await prepareBookCover(file);
        const reading = new FormData();
        reading.append("file", prepared);
        const result = await libraryRequest(
          `/books/${bookId}/excerpts/image-to-text`,
          {
            method: "POST",
            body: reading,
          },
        );
        setBusy("Saving excerpt…");
        const saveBody = new FormData();
        saveBody.append("file", prepared);
        saveBody.append("content", result.text || "");
        saveBody.append("pageReference", result.pageReference || "");
        saveBody.append("comment", comment.trim());
        saveBody.append("highlightId", highlightId);
        await libraryRequest(`/books/${bookId}/excerpts`, {
          method: "POST",
          body: saveBody,
        });
        showToast({ type: "success", message: "Excerpt saved" });
        onSaved();
      } else {
        setBusy("Reading note with AI…");
        const text = await noteImageToText(file);
        setBusy("Saving excerpt note…");
        await libraryRequest(`/books/${bookId}/excerpts/${excerptId}/comment`, {
          method: "PUT",
          body: JSON.stringify({ comment: text }),
        });
        showToast({ type: "success", message: "Excerpt note saved" });
        onSaved();
      }
      onClose();
    } catch (err) {
      setError(err.message || "Could not process the photo");
    } finally {
      setBusy("");
    }
  };

  const runManual = async () => {
    if (busy) return;
    setError("");
    if (needsExcerpt && !excerptId) {
      setError("Choose an excerpt first.");
      return;
    }
    if (needsCategory && !highlightId) {
      setError("Choose a category before saving.");
      return;
    }
    if (!content.trim()) {
      setError(
        action === "excerpt"
          ? "Write an excerpt first."
          : "Write a note first.",
      );
      return;
    }
    try {
      if (action === "note") {
        setBusy("Saving note…");
        await libraryRequest(`/books/${bookId}/notes`, {
          method: "POST",
          body: JSON.stringify({
            body: content.trim(),
            color,
            comment: "",
            isPrivate: false,
          }),
        });
        showToast({ type: "success", message: "Note saved" });
      } else if (action === "excerpt") {
        setBusy("Saving excerpt…");
        await libraryRequest(`/books/${bookId}/excerpts`, {
          method: "POST",
          body: JSON.stringify({
            content: content.trim(),
            pageReference: pageReference.trim(),
            comment: comment.trim(),
            highlightId: Number(highlightId),
          }),
        });
        showToast({ type: "success", message: "Excerpt saved" });
        onSaved();
      } else {
        setBusy("Saving excerpt note…");
        await libraryRequest(`/books/${bookId}/excerpts/${excerptId}/comment`, {
          method: "PUT",
          body: JSON.stringify({ comment: content.trim() }),
        });
        showToast({ type: "success", message: "Excerpt note saved" });
        onSaved();
      }
      onClose();
    } catch (err) {
      setError(err.message || "Could not save");
    } finally {
      setBusy("");
    }
  };

  const canSubmitPhoto = !busy && (!needsExcerpt || !!excerptId);
  const requestPhoto = () => {
    if (busy) return;
    if (needsCategory && !highlightId) {
      setError("Choose a category before uploading an image.");
      return;
    }
    setError("");
    fileRef.current?.click();
  };

  const automatic = (
    <div className='space-y-4'>
      {showsColor && (
        <Select
          label='Note color (optional)'
          placeholder='Choose a note color'
          value={color}
          onChange={setColor}
          disabled={!!busy}
          options={colorOptions}
          aria-label='Note color'
        />
      )}
      {showsColor && !highlights?.length && (
        <p className='text-xs text-dr-text-muted'>
          {colorsError ||
            "No note colors yet. Create highlight colors on the Highlights page first."}
        </p>
      )}
      {needsExcerpt && (
        <Select
          label='Excerpt'
          placeholder={
            excerptsLoading ? "Loading excerpts…" : "Choose an excerpt"
          }
          value={excerptId}
          onChange={setExcerptId}
          disabled={!!busy || excerptsLoading || !excerptOptions.length}
          options={excerptOptions}
          aria-label='Excerpt'
        />
      )}
      {needsExcerpt && !excerptsLoading && !excerptOptions.length && (
        <p className='text-xs text-dr-text-muted'>
          {excerptsError || "No excerpts yet. Add an excerpt first."}
        </p>
      )}
      {needsCategory && (
        <>
          <Select
            label='Category'
            placeholder='Choose a category'
            value={highlightId}
            onChange={setHighlightId}
            disabled={!!busy}
            options={categoryOptions}
            aria-label='Excerpt category'
          />
          {!highlights?.length && (
            <p className='text-xs text-dr-text-muted'>
              {colorsError ||
                "No note colors yet. Create highlight colors on the Highlights page first."}
            </p>
          )}
        </>
      )}
      <div className='flex flex-col items-center gap-3 rounded-xl border border-dashed border-dr-border p-5'>
        <input
          ref={fileRef}
          type='file'
          accept='image/jpeg,image/png'
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) runAutomatic(file);
          }}
        />
        <button
          type='button'
          disabled={!canSubmitPhoto}
          onClick={requestPhoto}
          title='Add from photo'
          className='flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-dr-border bg-dr-bg text-dr-text-muted transition-colors hover:border-dr-accent hover:text-dr-accent disabled:opacity-50'
        >
          <ion-icon
            name={busy ? "sync-outline" : "camera-outline"}
            className={`text-2xl ${busy ? "animate-spin" : ""}`}
            aria-hidden='true'
          />
          <span
            className={`px-1 text-center text-[10px] leading-tight ${busy ? "animate-pulse" : ""}`}
          >
            {busy || "Add from photo"}
          </span>
        </button>
        <p className='text-center text-xs text-dr-text-muted'>
          The photo is read by AI and the result is saved automatically. The
          photo is used only for reading and is not kept unless it is an
          excerpt.
        </p>
      </div>
      {action === "excerpt" && (
        <label className='flex flex-col gap-1.5 text-sm font-medium'>
          Footnote (optional)
          <GardenNoteInput value={comment} onChange={setComment} disabled={!!busy} maxLength={10000} rows={3} placeholder='Add a footnote…' className='w-full resize-y rounded-xl border border-dr-border bg-dr-surface px-3 py-2.5 text-sm text-dr-text outline-none focus:border-dr-accent focus:ring-2 focus:ring-dr-accent/20 disabled:opacity-50' />
        </label>
      )}
    </div>
  );

  const manual = (
    <div className='space-y-4'>
      {showsColor && (
        <Select
          label='Note color (optional)'
          placeholder='Choose a note color'
          value={color}
          onChange={setColor}
          disabled={!!busy}
          options={colorOptions}
          aria-label='Note color'
        />
      )}
      {showsColor && !highlights?.length && (
        <p className='text-xs text-dr-text-muted'>
          {colorsError ||
            "No note colors yet. Create highlight colors on the Highlights page first."}
        </p>
      )}
      {needsExcerpt && (
        <Select
          label='Excerpt'
          placeholder={
            excerptsLoading ? "Loading excerpts…" : "Choose an excerpt"
          }
          value={excerptId}
          onChange={setExcerptId}
          disabled={!!busy || excerptsLoading || !excerptOptions.length}
          options={excerptOptions}
          aria-label='Excerpt'
        />
      )}
      {needsCategory && (
        <>
          <Select
            label='Category'
            placeholder='Choose a category'
            value={highlightId}
            onChange={setHighlightId}
            disabled={!!busy}
            options={categoryOptions}
            aria-label='Excerpt category'
          />
          {!highlights?.length && (
            <p className='text-xs text-dr-text-muted'>
              {colorsError ||
                "No note colors yet. Create highlight colors on the Highlights page first."}
            </p>
          )}
        </>
      )}
      {action === "excerpt" ? (
        <label className='flex flex-col gap-1.5 text-sm font-medium'>
          Excerpt
          <textarea
            required
            maxLength={10000}
            rows={4}
            value={content}
            onChange={(event) => setContent(event.target.value)}
            disabled={!!busy}
            placeholder='Write an excerpt…'
            className='w-full resize-y rounded-xl border border-dr-border bg-dr-surface px-3 py-2.5 text-sm text-dr-text outline-none focus:border-dr-accent focus:ring-2 focus:ring-dr-accent/20 disabled:opacity-50'
          />
        </label>
      ) : (
        <label className='flex flex-col gap-1.5 text-sm font-medium'>
          {action === "excerptNote" ? "Footnote" : "Note"}
          <GardenNoteInput value={content} onChange={setContent} disabled={!!busy} maxLength={10000} rows={4} placeholder={action === "excerptNote" ? "Write a footnote…" : "Write your note…"} className='w-full resize-y rounded-xl border border-dr-border bg-dr-surface px-3 py-2.5 text-sm text-dr-text outline-none focus:border-dr-accent focus:ring-2 focus:ring-dr-accent/20 disabled:opacity-50' />
        </label>
      )}
      {action === "excerpt" && (
        <label className='flex flex-col gap-1.5 text-sm font-medium'>
          Page or location (optional)
          <input
            maxLength={100}
            value={pageReference}
            onChange={(event) => setPageReference(event.target.value)}
            disabled={!!busy}
            placeholder='e.g. page 42'
            className='w-full rounded-xl border border-dr-border bg-dr-surface px-3 py-2.5 text-sm text-dr-text outline-none focus:border-dr-accent focus:ring-2 focus:ring-dr-accent/20 disabled:opacity-50'
          />
        </label>
      )}
      {action === "excerpt" && (
        <label className='flex flex-col gap-1.5 text-sm font-medium'>
          Footnote (optional)
          <GardenNoteInput value={comment} onChange={setComment} disabled={!!busy} maxLength={10000} rows={3} placeholder='Add a footnote…' className='w-full resize-y rounded-xl border border-dr-border bg-dr-surface px-3 py-2.5 text-sm text-dr-text outline-none focus:border-dr-accent focus:ring-2 focus:ring-dr-accent/20 disabled:opacity-50' />
        </label>
      )}
      <Button
        primary
        type='button'
        disabled={!!busy || !content.trim()}
        onClick={runManual}
        className='w-full'
      >
        {busy ? busy : "Save"}
      </Button>
    </div>
  );

  return (
    <Portal>
      <div
        className='fixed inset-0 flex items-center justify-center p-4'
        style={{ zIndex: getLayerZIndex("modal") }}
      >
        <div
          className='absolute inset-0 bg-black/50'
          onClick={() => {
            if (!busy) onClose();
          }}
          aria-hidden='true'
        />
        <section
          role='dialog'
          aria-modal='true'
          aria-label={title}
          className='relative max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-3xl border border-dr-border bg-dr-surface p-5 text-dr-text shadow-xl'
        >
          <header className='mb-2 flex items-center justify-between gap-4'>
            <h2 className='text-lg font-bold'>{title}</h2>
            <button
              type='button'
              onClick={onClose}
              disabled={!!busy}
              aria-label='Close'
              className={iconButton}
            >
              <ion-icon name='close-outline' aria-hidden='true' />
            </button>
          </header>
          <Tabs
            aria-label={`${title} entry method`}
            activeIndex={tab}
            onChange={setTab}
            compact
          >
            <TabItem>Automatic</TabItem>
            <TabItem>Manual</TabItem>
            <TabContent>{automatic}</TabContent>
            <TabContent>{manual}</TabContent>
          </Tabs>
          {error && (
            <p
              role='alert'
              className='mt-2 rounded-xl bg-dr-danger/10 p-3 text-sm text-dr-danger'
            >
              {error}
            </p>
          )}
        </section>
      </div>
    </Portal>
  );
}
export function ReadingMode({
  book,
  onPageChange,
  onClose,
  progressError,
  onRetryProgress,
}) {
  const { state } = useAppContext();
  const timer = useReadingTimer(book.id, state.user.id);
  const [action, setAction] = useState(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [highlights, setHighlights] = useState([]);
  const [highlightsError, setHighlightsError] = useState("");
  const [excerpts, setExcerpts] = useState(null);
  const [excerptsLoading, setExcerptsLoading] = useState(false);
  const [excerptsError, setExcerptsError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch(API_GET_HIGHLIGHTS, {
          headers: authHeaders(),
          signal: controller.signal,
        });
        const result = await response.json();
        if (!response.ok || !result.success || !Array.isArray(result.data)) {
          throw new Error("Could not load note colors");
        }
        setHighlights(result.data);
      } catch (err) {
        if (err.name !== "AbortError")
          setHighlightsError(err.message || "Could not load note colors");
      }
    })();
    return () => controller.abort();
  }, []);

  // Load excerpts only when the excerpt-note action needs them.
  useEffect(() => {
    if (action !== "excerptNote" || excerpts !== null) return undefined;
    const controller = new AbortController();
    setExcerptsLoading(true);
    setExcerptsError("");
    libraryRequest(`/books/${book.id}/excerpts`, { signal: controller.signal })
      .then((data) => setExcerpts(Array.isArray(data) ? data : []))
      .catch((err) => {
        if (err.name !== "AbortError")
          setExcerptsError(err.message || "Could not load excerpts");
      })
      .finally(() => {
        if (!controller.signal.aborted) setExcerptsLoading(false);
      });
    return () => controller.abort();
  }, [action, excerpts, book.id]);

  const refreshExcerpts = useCallback(() => {
    libraryRequest(`/books/${book.id}/excerpts`)
      .then((data) => setExcerpts(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, [book.id]);

  return (
    <div className='min-h-screen bg-dr-bg text-dr-text'>
      <div className='mx-auto flex min-h-screen w-full max-w-md flex-col px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]'>
        <header className='grid grid-cols-[2.5rem_1fr_2.5rem] items-center'>
          <span aria-hidden='true' />
          <span aria-label={timer.ready ? `Reading time ${formatReadingTime(timer.elapsedMs)}` : "Loading reading time"} className='text-center text-lg font-semibold tabular-nums text-dr-text'>
            {timer.ready ? formatReadingTime(timer.elapsedMs) : "--:--:--"}
          </span>
          <button
            type='button'
            onClick={onClose}
            aria-label='Close reading mode'
            className={iconButton}
          >
            <ion-icon name='close-outline' aria-hidden='true' />
          </button>
        </header>

        <div className='mx-auto mt-4 w-full max-w-[200px]'>
          <LibraryImage
            id={book?.coverImageId}
            alt={`Cover of ${book?.title || "book"}`}
            className='aspect-[2/3] w-full rounded-2xl bg-dr-surface shadow-lg'
          />
        </div>

        <h1
          className='mt-5 truncate whitespace-nowrap text-center text-2xl font-bold leading-tight'
          title={book?.title}
        >
          {book?.title}
        </h1>
        <p
          className='mt-1 truncate text-center text-sm text-dr-text-muted'
          title={book?.author}
        >
          {book?.author}
        </p>

        <section className='mt-6' aria-label='Page progress'>
          <h2 className='text-sm font-semibold'>Page</h2>
          <BookProgressEditor
            currentPage={book.currentPage}
            totalPages={book.totalPages}
            onChange={onPageChange}
          />
          {progressError && (
            <p role='alert' className='mt-2 text-sm text-dr-danger'>
              {progressError}{" "}
              <button
                type='button'
                onClick={onRetryProgress}
                className='underline'
              >
                Retry
              </button>
            </p>
          )}
        </section>

        <div className='mt-4 flex flex-col items-center gap-2'>
          <Button secondary type='button' onClick={timer.toggle} disabled={!timer.ready} aria-label={timer.running ? "Pause reading timer" : "Resume reading timer"} className='h-20 w-20 !p-0 disabled:opacity-50'>
            <ion-icon name={timer.running ? "pause-outline" : "play-outline"} className='text-[40px]' aria-hidden='true' />
          </Button>
          {timer.error && <p role='alert' className='text-center text-sm text-dr-danger'>{timer.error} <button type='button' onClick={timer.retry} className='underline'>Retry</button></p>}
        </div>

        <div className='mt-auto grid grid-cols-4 gap-3 pt-6'>
          {READ_ACTIONS.map((item) => (
            <Button
              key={item.id}
              secondary
              type='button'
              onClick={() => setAction(item.id)}
              aria-haspopup='dialog'
              className='h-12 min-w-0 gap-1 !px-2 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dr-accent sm:text-sm'
            >
              <ion-icon
                name={item.icon}
                className='shrink-0 text-base text-dr-accent'
                aria-hidden='true'
              />
              <span className='text-center leading-tight max-[799px]:hidden'>{item.label}</span>
            </Button>
          ))}
          {!action && (
            <Button
              secondary
              type='button'
              onClick={() => setChatOpen(true)}
              aria-haspopup='dialog'
              aria-label='Ask about this book'
              title='Ask about this book'
              className='h-12 min-w-0 !px-2'
            >
              <ion-icon
                name='chatbubble-ellipses-outline'
                className='shrink-0 text-lg text-dr-accent'
                aria-hidden='true'
              />
            </Button>
          )}
        </div>
      </div>

      {action && (
        <CapturePanel
          key={action}
          bookId={book.id}
          action={action}
          highlights={highlights}
          colorsError={highlightsError}
          excerpts={excerpts}
          excerptsLoading={excerptsLoading}
          excerptsError={excerptsError}
          onClose={() => setAction(null)}
          onSaved={refreshExcerpts}
        />
      )}
      <ChatModal
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        bookId={book.id}
      />
    </div>
  );
}
