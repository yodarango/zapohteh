/* eslint-disable react/prop-types */
import { useCallback, useEffect, useRef, useState } from "react";
import { API_NOTE_IMAGE_TO_TEXT } from "@constants";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";
import { prepareBookCover } from "../views/library/prepareBookCover";

const DB_NAME = "zapohteh-note-photos";
const STORE = "queue";

// Pending photos are stored as File blobs in IndexedDB so a reload does not lose
// photos that have not been read yet. Once a photo is read the entry is dropped,
// so nothing is retained after the AI reading is fulfilled.
function openQueueDB() {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") { resolve(null); return; }
    let request;
    try { request = indexedDB.open(DB_NAME, 1); } catch { resolve(null); return; }
    request.onupgradeneeded = () => {
      try {
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: "id" });
      } catch { /* Storage may be unavailable. */ }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

async function persistPending(queueKey, pending) {
  const db = await openQueueDB();
  if (!db) return;
  try {
    const transaction = db.transaction(STORE, "readwrite");
    const store = transaction.objectStore(STORE);
    if (pending.length) store.put({ id: queueKey, files: pending });
    else store.delete(queueKey);
  } catch { /* Storage may be unavailable or full. */ }
  db.close();
}

async function restorePending(queueKey) {
  const db = await openQueueDB();
  if (!db) return [];
  const files = await new Promise((resolve) => {
    try {
      const transaction = db.transaction(STORE, "readonly");
      const request = transaction.objectStore(STORE).get(queueKey);
      request.onsuccess = () => resolve(request.result?.files || []);
      request.onerror = () => resolve([]);
    } catch { resolve([]); }
  });
  db.close();
  return files;
}

// NotePhotoButton lets the owner fill a note draft from a photograph of a typed
// or handwritten note. It transcribes and corrects each photo via the server AI
// and hands the resulting text to `onText`. Photos can be selected many at once;
// while any photo is being read the button shows a spinning wheel and a blinking
// "annotating…" label and is disabled, with no preview thumbnail.
export function NotePhotoButton({ onText, disabled = false, className = "", title = "Add note from photo", label = "Add from photo", multiple = true, queueKey = "note-photo", iconOnly = false }) {
  const { showToast } = useAppContext();
  const input = useRef(null);
  const [items, setItems] = useState([]);
  const mounted = useRef(false);
  const restoring = useRef(true);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  const processItem = useCallback(async (item) => {
    setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, status: "reading", error: "" } : entry));
    try {
      const prepared = await prepareBookCover(item.file);
      const body = new FormData();
      body.append("file", prepared);
      const response = await fetch(API_NOTE_IMAGE_TO_TEXT, { method: "POST", headers: authHeaders(null), body });
      const result = await response.json();
      if (!response.ok || !result.success || result.error || result.errors || typeof result.data?.text !== "string") {
        throw new Error(result.error || result.errors || "Could not read the note photo");
      }
      if (!mounted.current) return;
      onTextRef.current(result.data.text);
      setItems((current) => current.filter((entry) => entry.id !== item.id));
    } catch (err) {
      if (!mounted.current) return;
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      showToastRef.current({ type: "danger", message: err.message || "Could not read the note photo" });
    }
  }, []);

  // Restore photos that were still pending when the page was last closed.
  useEffect(() => {
    let cancelled = false;
    restoring.current = true;
    setItems([]);
    restorePending(queueKey).then((files) => {
      if (cancelled) return;
      restoring.current = false;
      if (!files.length) return;
      const restored = files.map(({ id, name, file }) => ({ id, name, file, status: "reading", error: "" }));
      setItems((current) => [...restored, ...current]);
      restored.forEach((entry) => processItem(entry));
    });
    return () => { cancelled = true; };
  }, [queueKey, processItem]);

  // Keep only unread photos so a reload can resume them.
  useEffect(() => {
    if (restoring.current) return;
    persistPending(queueKey, items.filter((entry) => entry.file).map(({ id, name, file }) => ({ id, name, file })));
  }, [queueKey, items]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const addFiles = (files) => {
    const valid = Array.from(files || []).filter((file) => ["image/jpeg", "image/png"].includes(file.type) && file.size > 0);
    if (!valid.length) return;
    const next = valid.map((file) => ({ id: crypto.randomUUID(), name: file.name, file, status: "reading", error: "" }));
    setItems((current) => [...current, ...next]);
    next.forEach((entry) => processItem(entry));
  };

  const processing = items.some((entry) => entry.status === "reading");
  const openPicker = () => { if (!disabled && !processing) input.current?.click(); };
  const handleFile = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (files.length) addFiles(files);
  };

  return (
    <>
      <input ref={input} type="file" accept="image/jpeg,image/png" multiple={multiple} hidden onChange={handleFile} disabled={disabled || processing} />
      {iconOnly ? (
        <button type="button" onClick={openPicker} disabled={disabled || processing} title={title} aria-label={title} aria-busy={processing} className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-inherit transition-colors hover:bg-black/10 disabled:opacity-40 ${className}`}>
          <ion-icon name={processing ? "sync-outline" : "camera-outline"} className={`text-lg ${processing ? "animate-spin" : ""}`} aria-hidden="true" />
        </button>
      ) : (
        <button type="button" onClick={openPicker} disabled={disabled || processing} title={title} className={`flex h-20 w-20 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-dr-border bg-dr-bg text-dr-text-muted transition-colors hover:border-dr-accent hover:text-dr-accent disabled:opacity-50 ${className}`}>
          <ion-icon name={processing ? "sync-outline" : "camera-outline"} className={`text-2xl ${processing ? "animate-spin" : ""}`} aria-hidden="true" />
          <span className={`px-1 text-center text-[10px] leading-tight ${processing ? "animate-pulse" : ""}`}>{processing ? "annotating…" : label}</span>
        </button>
      )}
    </>
  );
}
