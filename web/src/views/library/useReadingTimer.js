import { useEffect, useRef, useState } from "react";
import { libraryRequest } from "./libraryApi";

const CHECKPOINT_MS = 10000;

function newSessionId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function formatReadingTime(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return [hours, minutes, seconds % 60].map((value) => String(value).padStart(2, "0")).join(":");
}

export function useReadingTimer(bookId, userId) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [running, setRunning] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const controls = useRef(null);

  useEffect(() => {
    if (!userId) return undefined;
    setReady(false);
    setRunning(false);
    setElapsedMs(0);
    setError("");
    const path = `/books/${bookId}/reading-time`;
    const prefix = `book-reading-time:${userId}:${bookId}:`;
    const sessionId = newSessionId();
    const key = prefix + sessionId;
    let active = true;
    let started = false;
    let playing = false;
    let base = 0;
    let accumulated = 0;
    let since = 0;
    let saved = 0;
    let lastAttempt = 0;
    let resumeAfterPageShow = false;

    const elapsed = () => accumulated + (playing ? Math.max(0, performance.now() - since) : 0);
    const store = (value) => {
      try { localStorage.setItem(key, String(value)); return true; } catch { return false; }
    };
    const send = async (id, value) => libraryRequest(path, {
      method: "PUT",
      body: JSON.stringify({ sessionId: id, elapsedMs: value }),
      keepalive: true,
    });
    const checkpoint = () => {
      if (!started) return;
      const value = Math.floor(elapsed());
      if (value <= saved) return;
      const stored = store(value);
      lastAttempt = Date.now();
      send(sessionId, value).then(() => {
        saved = Math.max(saved, value);
        try {
          if (Number(localStorage.getItem(key)) <= value) localStorage.removeItem(key);
        } catch { /* The server has already saved this checkpoint. */ }
        if (active) setError("");
      }).catch(() => {
        if (active && value > saved) setError(stored ? "Reading time could not be saved. Retrying…" : "Reading time could not be saved or stored locally. Check your connection.");
      });
    };

    const start = async () => {
      try {
        const pending = [];
        try {
          for (let index = 0; index < localStorage.length; index += 1) {
            const pendingKey = localStorage.key(index);
            if (!pendingKey?.startsWith(prefix)) continue;
            const id = pendingKey.slice(prefix.length);
            const value = Number(localStorage.getItem(pendingKey));
            if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) && Number.isSafeInteger(value) && value >= 0) pending.push({ key: pendingKey, id, value });
          }
        } catch { /* Local storage is optional when the server is reachable. */ }
        for (const item of pending) {
          await send(item.id, item.value);
          try {
            if (Number(localStorage.getItem(item.key)) <= item.value) localStorage.removeItem(item.key);
          } catch { /* The server has already restored this checkpoint. */ }
        }
        const result = await libraryRequest(path);
        if (!active) return;
        base = result.elapsedMs;
        started = true;
        playing = true;
        since = performance.now();
        setElapsedMs(base);
        setRunning(true);
        setReady(true);
        setError("");
      } catch {
        if (active) setError("Could not load or restore reading time. Check your connection and retry.");
      }
    };

    controls.current = {
      toggle: () => {
        if (!started) return;
        if (playing) {
          accumulated = elapsed();
          playing = false;
          setElapsedMs(base + accumulated);
          setRunning(false);
          checkpoint();
        } else {
          since = performance.now();
          playing = true;
          setRunning(true);
        }
      },
      checkpoint,
    };
    start();
    const interval = setInterval(() => {
      if (!started) return;
      const value = elapsed();
      if (playing) {
        setElapsedMs(base + value);
        store(Math.floor(value));
      }
      if (value > saved && Date.now() - lastAttempt >= CHECKPOINT_MS) checkpoint();
    }, 1000);
    const onVisibility = () => { if (document.visibilityState === "hidden") checkpoint(); };
    const onPageHide = () => {
      resumeAfterPageShow = playing;
      if (playing) { accumulated = elapsed(); playing = false; }
      checkpoint();
    };
    const onPageShow = () => {
      if (resumeAfterPageShow && started) { since = performance.now(); playing = true; }
      resumeAfterPageShow = false;
    };
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibility);
      checkpoint();
      controls.current = null;
    };
  }, [bookId, userId, attempt]);

  return {
    elapsedMs,
    running,
    ready,
    error,
    toggle: () => controls.current?.toggle(),
    retry: () => { if (ready) controls.current?.checkpoint(); else setAttempt((value) => value + 1); },
  };
}