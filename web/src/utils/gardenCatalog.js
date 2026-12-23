import { getAuthToken } from "./authHeaders";

const storageKey = "garden.tags.v1";
let pendingToken = "";
let pending = null;
let fetchedToken = "";
let labels = {};
export const gardenPartLabel = id => labels[id] || "Reference";

export function gardenTags() {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (value?.owner === getAuthToken() && Array.isArray(value.tags)) { labels = value.keys || {}; return value.tags; }
    return [];
  } catch { return []; }
}

export function refreshGardenTags(token, apiBase = "/api") {
  if (!token) { localStorage.removeItem(storageKey); fetchedToken = ""; return Promise.resolve([]); }
  if (fetchedToken === token) return Promise.resolve(gardenTags());
  if (pending && pendingToken === token) return pending;
  pendingToken = token;
  const current = fetch(`${apiBase}/garden/tags`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" })
    .then(async response => { const body = await response.json(); if (!response.ok || !body.success || !Array.isArray(body.data?.tags)) throw new Error("Catalog unavailable"); return body.data; })
    .then(data => { if (getAuthToken() === token) { labels = data.keys || {}; localStorage.setItem(storageKey, JSON.stringify({ owner: token, tags: data.tags, keys: labels })); fetchedToken = token; } return data.tags; })
    .catch(() => gardenTags())
    .finally(() => { if (pending === current) pending = null; });
  pending = current;
  return current;
}