import { API_LIBRARY } from "@constants";
import { authHeaders } from "@utils";

export async function libraryRequest(path = "", options = {}) {
  const response = await fetch(`${API_LIBRARY}${path}`, {
    ...options,
    headers: authHeaders(options.body instanceof FormData ? null : "application/json"),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) {
    throw new Error(result?.errors || result?.error || `Library request failed (${response.status}). Please try again.`);
  }
  return result.data;
}

export function categoryPath(category, categories) {
  const names = [];
  const seen = new Set();
  let current = category;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    names.unshift(current.name);
    current = categories.find((item) => item.id === current.parentId);
  }
  return names.join(" → ");
}

export function descendantIds(id, categories) {
  const ids = new Set([Number(id)]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const item of categories) {
      if (ids.has(item.parentId) && !ids.has(item.id)) { ids.add(item.id); changed = true; }
    }
  }
  return ids;
}