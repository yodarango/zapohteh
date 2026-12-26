/* eslint-disable react/prop-types */
import { useRef, useState } from "react";
import { Switch } from "@ds";
import { LibraryImage } from "./LibraryImage";
import { libraryRequest } from "./libraryApi";
import { prepareBookCover } from "./prepareBookCover";

export function BookCoverEditor({
  draft,
  disabled = false,
  onSave,
  className = "",
  coverClassName = "aspect-[2/3] w-full rounded-lg bg-dr-bg shadow-md",
}) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [artistic, setArtistic] = useState(false);
  const file = useRef(null);
  const regenerating = busy === "Regenerating cover…";

  const upload = async (image) => {
    if (!image) return;
    if (!["image/jpeg", "image/png"].includes(image.type) || !image.size) {
      setError(
        "Choose a nonempty JPEG or PNG image. Export HEIC photographs as JPEG first.",
      );
      return;
    }
    setBusy("Preparing cover…");
    setError("");
    try {
      const prepared = await prepareBookCover(image);
      setBusy("Uploading cover…");
      const body = new FormData();
      body.append("file", prepared);
      const result = await libraryRequest("/images", { method: "POST", body });
      onSave({
        coverImageId: result.id,
        originalImageId: result.id,
        coverKind: "photo",
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  };

  const regenerate = async () => {
    if (
      busy ||
      (!draft.originalImageId && !artistic) ||
      !draft.title.trim() ||
      !draft.author.trim()
    )
      return;
    setBusy("Regenerating cover…");
    setError("");
    try {
      const result = await libraryRequest("/ai/cover", {
        method: "POST",
        body: JSON.stringify({
          imageId: draft.originalImageId,
          title: draft.title,
          author: draft.author,
          artistic,
        }),
      });
      onSave({ coverImageId: result.id, coverKind: result.kind });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  };

  return (
    <div className={`relative ${className}`}>
      <LibraryImage
        id={draft.coverImageId}
        alt={`Cover of ${draft.title}`}
        className={coverClassName}
      />
      {!disabled && (
        <div className='absolute right-2 top-2 flex gap-1'>
          <input
            ref={file}
            type='file'
            accept='image/jpeg,image/png'
            className='hidden'
            onChange={(event) => {
              upload(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <button
            type='button'
            onClick={() => file.current?.click()}
            disabled={!!busy}
            aria-label='Upload book cover'
            title='Upload book cover'
            className='flex h-9 w-9 items-center justify-center rounded-lg border border-dr-border bg-dr-surface text-dr-accent shadow-sm disabled:opacity-50'
          >
            <ion-icon
              name='cloud-upload-outline'
              className='text-xl'
              aria-hidden='true'
            />
          </button>
          <button
            type='button'
            onClick={regenerate}
            disabled={
              !!busy ||
              (!draft.originalImageId && !artistic) ||
              !draft.title.trim() ||
              !draft.author.trim()
            }
            aria-label={
              regenerating ? "Regenerating book cover" : "Regenerate book cover"
            }
            aria-busy={regenerating}
            title={
              regenerating
                ? "Regenerating book cover"
                : !draft.originalImageId && !artistic
                  ? "Upload a cover photo or allow artistic AI cover"
                  : "Regenerate book cover"
            }
            className='flex h-9 w-9 items-center justify-center rounded-lg border border-dr-border bg-dr-surface text-dr-accent shadow-sm disabled:opacity-50'
          >
            <ion-icon
              name={regenerating ? "sync-outline" : "refresh-outline"}
              className={regenerating ? "animate-spin text-xl" : "text-xl"}
              aria-hidden='true'
            />
          </button>
        </div>
      )}
      {!disabled && (
        <div
          className='mt-2 flex items-center justify-center gap-2 text-xs text-dr-text-muted'
          title='Reserved for books whose cover art can be adapted or reimagined without blocking cover generation.'
        >
          <Switch id='book-cover-artistic-cover' size='small' checked={artistic} onChange={setArtistic} />
          <label htmlFor='book-cover-artistic-cover'>Creative Art</label>
        </div>
      )}
      {error && (
        <p role='alert' className='mt-2 text-xs text-dr-danger'>
          {error}
        </p>
      )}
    </div>
  );
}
