import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE } from "@constants";
import { getAuthToken, VICARIOUS_AUTH_TOKEN_KEY } from "@utils";

// Serialize writes for a user and view, including writes surviving navigation.
const pendingWrites = new Map();
const unsavedWrites = new Map();

async function request(url, token, options = {}) {
  const response = await fetch(url, { ...options, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.errors || "Could not sync filters.");
  return result.data;
}

export function useContentFilters(kind, defaults) {
  const [values, setValues] = useState(defaults);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const initial = useRef(defaults);
  const current = useRef(defaults);
  const dirty = useRef(false);
  const changed = useRef(new Set());
  const loaded = useRef(false);
  const mounted = useRef(false);
  const sequence = useRef(0);
  const url = `${API_BASE}/content-filters/${kind}`;
  const token = getAuthToken();
  const readOnly = !!localStorage.getItem(VICARIOUS_AUTH_TOKEN_KEY);
  const key = `${token}:${kind}`;

  const save = useCallback((next) => {
    if (readOnly) return;
    const version = ++sequence.current;
    const persisted = Object.fromEntries(Object.keys(initial.current).map((field) => [field, next[field]]));
    unsavedWrites.set(key, persisted);
    const previous = pendingWrites.get(key) || Promise.resolve();
    const operation = previous.catch(() => {}).then(() => request(url, token, { method: "PUT", body: JSON.stringify(persisted), keepalive: true }));
    pendingWrites.set(key, operation);
    operation.then(() => {
      if (version === sequence.current) {
        dirty.current = false;
        changed.current.clear();
        if (unsavedWrites.get(key) === persisted) unsavedWrites.delete(key);
        if (mounted.current) setError("");
      }
    }, () => {
      if (version === sequence.current && mounted.current) setError("Could not save filters across devices. Retry to sync.");
    }).finally(() => { if (pendingWrites.get(key) === operation) pendingWrites.delete(key); });
  }, [key, url, token, readOnly]);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    const load = async () => {
      try {
        await (pendingWrites.get(key) || Promise.resolve()).catch(() => {});
        const saved = await request(url, token, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const restored = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
        const pending = unsavedWrites.get(key);
        const merged = { ...initial.current, ...restored, ...pending };
        changed.current.forEach((field) => { merged[field] = current.current[field]; });
        current.current = merged;
        setValues(merged);
        loaded.current = true;
        setReady(true);
        setError(pending ? "Could not save filters across devices. Retry to sync." : "");
        if (dirty.current) save(current.current);
      } catch (err) {
        if (err.name !== "AbortError") setError("Could not load saved filters. Retry to sync.");
      }
    };
    load();
    return () => { mounted.current = false; controller.abort(); };
  }, [key, url, token, attempt, save]);

  const update = useCallback((field, value) => {
    const nextValue = typeof value === "function" ? value(current.current[field]) : value;
    current.current = { ...current.current, [field]: nextValue };
    dirty.current = true;
    changed.current.add(field);
    setValues(current.current);
    if (loaded.current) save(current.current);
  }, [save]);

  const retry = useCallback(() => {
    if (loaded.current) save(current.current);
    else setAttempt((value) => value + 1);
  }, [save]);

  return { values, update, ready, error, retry };
}