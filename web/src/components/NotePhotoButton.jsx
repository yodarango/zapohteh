/* eslint-disable react/prop-types */
import { useRef, useState } from "react";
import { API_NOTE_OCR } from "@constants";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";
import { prepareBookCover } from "../views/library/prepareBookCover";

// NotePhotoButton lets the owner fill a note draft from a photograph of a typed
// or handwritten note. It transcribes and corrects the note via the server AI
// and hands the resulting text to `onText`.
export function NotePhotoButton({ onText, disabled = false, className = "", title = "Add note from photo", label = "Add from photo" }) {
  const { showToast } = useAppContext();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const prepared = await prepareBookCover(file);
      const body = new FormData();
      body.append("file", prepared);
      const res = await fetch(API_NOTE_OCR, { method: "POST", headers: authHeaders(null), body });
      const result = await res.json();
      if (!res.ok || !result.success || result.error || result.errors || typeof result.data?.text !== "string") {
        throw new Error(result.error || result.errors || "Could not read the note photo");
      }
      onText(result.data.text);
    } catch (err) {
      showToast({ type: "danger", message: err.message || "Could not read the note photo" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <input ref={input} type="file" accept="image/jpeg,image/png" hidden onChange={handleFile} />
      <button type="button" onClick={() => { if (!disabled && !busy) input.current?.click(); }} disabled={disabled || busy} title={title} aria-busy={busy} className={className}>
        <ion-icon name={busy ? "sync-outline" : "camera-outline"} className={busy ? "animate-spin" : ""} />
        {label ? <span>{busy ? "Reading photo…" : label}</span> : null}
      </button>
    </>
  );
}
