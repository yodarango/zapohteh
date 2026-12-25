// Private covers never travel in image URLs: every download carries the same
// bearer header as an API request and reaches the UI as a blob URL. Three
// layers keep a page of covers from fetching what it already has, without
// letting either memory or the device fill up:
//
//   1. Cache Storage keeps validated covers per identity, so a reload, a new
//      tab or a later visit shows the cover without a single request.
//   2. An in-memory LRU of blob URLs makes remounts, re-renders and scrolling
//      back to an already downloaded cover instant.
//   3. A queue of at most MAX_PARALLEL downloads shares one request between
//      cards that want the same id, and a card that unmounts stops waiting
//      instead of aborting a download other cards may still need.
//
// Cache Storage is partitioned by the auth token and opening a partition
// removes the others, so covers downloaded under one identity are never reused
// by another, and signing out clears the device (see clearLibraryImages).
import { API_LIBRARY } from "@constants";
import { authHeaders, getAuthToken } from "./authHeaders";

const MAX_PARALLEL = 4;
const MAX_CACHED = 120;
const MAX_STORED = 160;
const STORE_PREFIX = "zap-library-images-";
const ENTRY_PREFIX = "/__library-image/";

const cache = new Map(); // id -> { url, token }, least recently used first
const pending = new Map(); // id -> the promise cards share
const wanted = new Map(); // id -> cards still waiting for it
const shown = new Map(); // blob url -> mounted images displaying it
const stale = new Set(); // evicted blob urls a mounted image still displays
const queue = [];
let running = 0;
let generation = 0;
let session = { token: null, opening: null };

function revokeWhenUnused(url) {
  if (shown.has(url)) stale.add(url);
  else URL.revokeObjectURL(url);
}

function remember(id, url, token) {
  const previous = cache.get(id);
  if (previous) {
    cache.delete(id);
    if (previous.url !== url) revokeWhenUnused(previous.url);
  }
  cache.set(id, { url, token });
  while (cache.size > MAX_CACHED) {
    const oldest = cache.keys().next().value;
    const entry = cache.get(oldest);
    cache.delete(oldest);
    revokeWhenUnused(entry.url);
  }
  return url;
}

// Blob URLs belong to the identity that downloaded them, so signing out and in
// as somebody else starts from an empty cache.
function cached(id) {
  const entry = cache.get(id);
  if (!entry) return null;
  if (entry.token !== getAuthToken()) {
    cache.delete(id);
    URL.revokeObjectURL(entry.url);
    return null;
  }
  cache.delete(id);
  cache.set(id, entry);
  return entry.url;
}

export const cachedLibraryImage = cached;

// A mounted image reports the blob URL it displays so eviction revokes a URL
// only after the last image using it is gone.
export function showLibraryImage(url) {
  shown.set(url, (shown.get(url) || 0) + 1);
}

export function hideLibraryImage(url) {
  const count = (shown.get(url) || 1) - 1;
  if (count > 0) {
    shown.set(url, count);
    return;
  }
  shown.delete(url);
  if (!stale.delete(url)) return;
  URL.revokeObjectURL(url);
}

export function wantLibraryImage(id) {
  wanted.set(id, (wanted.get(id) || 0) + 1);
}

function fingerprint(value) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

const entryKey = (id) => `${ENTRY_PREFIX}${id}`;

async function openStore(token) {
  const name = `${STORE_PREFIX}${fingerprint(token)}`;
  try {
    const names = await caches.keys();
    const others = names.filter((key) => key.startsWith(STORE_PREFIX) && key !== name);
    await Promise.all(others.map((key) => caches.delete(key)));
    return await caches.open(name);
  } catch {
    return null; // Private mode or a full disk: covers stay in memory only.
  }
}

function imageStore(token) {
  if (typeof caches === "undefined" || !token) return Promise.resolve(null);
  if (session.token !== token) session = { token, opening: openStore(token) };
  return session.opening;
}

async function stored(id, token) {
  const store = await imageStore(token);
  if (!store) return null;
  try {
    const hit = await store.match(entryKey(id));
    if (!hit) return null;
    const blob = await hit.blob();
    const existing = cache.get(id);
    if (existing && existing.token === token) return existing.url;
    return remember(id, URL.createObjectURL(blob), token);
  } catch {
    return null;
  }
}

// Keep a validated cover for the next page load; a quota or storage failure
// only costs a refetch later, so it never interrupts the download.
async function persist(id, blob, token, mark) {
  const store = await imageStore(token);
  if (!store || mark !== generation) return;
  try {
    const headers = { "Content-Type": blob.type || "image/webp" };
    await store.put(entryKey(id), new Response(blob, { headers }));
    const keys = await store.keys();
    if (keys.length > MAX_STORED) {
      const excess = keys.slice(0, keys.length - MAX_STORED);
      await Promise.all(excess.map((request) => store.delete(request)));
    }
  } catch {
    /* See above. */
  }
}

function pump() {
  while (running < MAX_PARALLEL && queue.length) {
    const next = queue.shift();
    running += 1;
    next.task().then(next.resolve, next.reject).finally(() => { running -= 1; pump(); });
  }
}

async function download(id) {
  const token = getAuthToken();
  const mark = generation;
  const response = await fetch(`${API_LIBRARY}/images/${id}`, { headers: authHeaders() });
  const type = response.headers.get("content-type") || "";
  if (!response.ok || !["image/png", "image/webp"].some((prefix) => type.startsWith(prefix))) {
    throw new Error("Image unavailable");
  }
  const blob = await response.blob();
  if (mark !== generation) throw new Error("Image no longer needed");
  const url = remember(id, URL.createObjectURL(blob), token);
  persist(id, blob, token, mark);
  return url;
}

export function loadLibraryImage(id) {
  const known = cached(id);
  if (known) return Promise.resolve(known);
  const inflight = pending.get(id);
  if (inflight) return inflight;
  const token = getAuthToken();
  const request = (async () => {
    const restored = await stored(id, token);
    if (restored) return restored;
    if (!wanted.has(id)) throw new Error("Image no longer needed");
    return new Promise((resolve, reject) => {
      queue.push({ id, resolve, reject, task: () => download(id) });
      pump();
    });
  })();
  pending.set(id, request);
  return request.finally(() => { if (pending.get(id) === request) pending.delete(id); });
}

// Drop queued downloads nobody waits for any more; running ones finish and stay
// cached.
export function releaseLibraryImage(id) {
  const count = (wanted.get(id) || 1) - 1;
  if (count > 0) {
    wanted.set(id, count);
    return;
  }
  wanted.delete(id);
  const index = queue.findIndex((item) => item.id === id);
  if (index < 0) return;
  const [dropped] = queue.splice(index, 1);
  pending.delete(id);
  dropped.reject(new Error("Image no longer needed"));
}

// Signing out removes every cover this device stored.
export async function clearLibraryImages() {
  generation += 1;
  for (const entry of cache.values()) revokeWhenUnused(entry.url);
  cache.clear();
  session = { token: null, opening: null };
  if (typeof caches === "undefined") return;
  try {
    const names = await caches.keys();
    const owned = names.filter((name) => name.startsWith(STORE_PREFIX));
    await Promise.all(owned.map((name) => caches.delete(name)));
  } catch {
    /* Nothing left to clear. */
  }
}
