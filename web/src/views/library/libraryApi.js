import { API_LIBRARY } from "@constants";
import { authHeaders } from "@utils";

export async function libraryRequest(path = "", options = {}) {
  const operation = {
    "/images": "uploading the cover photo",
    "/ai/identify": "identifying the book and edition",
    "/ai/reference": "identifying the book from the reference",
    "/ai/chapters": "researching chapter summaries",
    "/ai/cover": "generating the AI cover",
    ...(path.endsWith("/web-cover") ? { [path]: "finding a web cover" } : {}),
    ...(path.endsWith("/reconstructed-cover") ? { [path]: "saving the reconstructed cover" } : {}),
  }[path] || "processing the library request";
  let response;
  try {
    response = await fetch(`${API_LIBRARY}${path}`, {
      ...options,
      headers: authHeaders(options.body instanceof FormData ? null : "application/json"),
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error(`Network connection failed while ${operation}. Check your connection and try again.`);
  }

  const contentType = response.headers.get("content-type") || "";
  const body = await response.text();
  let result = null;
  if (contentType.includes("application/json") && body) {
    try { result = JSON.parse(body); } catch { /* Use the status-specific message below. */ }
  }
  if (!response.ok || !result?.success) {
    if (response.status === 524) {
      throw new Error(`The AI service took too long while ${operation} (gateway timeout 524). Try again or use manual entry.`);
    }
    if (response.status === 429) {
      throw new Error(`Another AI request is already running. Wait for it to finish before ${operation}.`);
    }
    if (response.status === 413) {
      throw new Error(result?.errors || result?.error || `The server or proxy rejected the request size while ${operation}.`);
    }
    if (response.status === 502) {
      throw new Error(result?.errors || result?.error || `The AI provider could not complete ${operation}. Try again or use manual entry.`);
    }
    if (response.status >= 500) {
      throw new Error(`The server could not finish ${operation} (HTTP ${response.status}). Try again shortly.`);
    }
    throw new Error(result?.errors || result?.error || `Could not finish ${operation} (HTTP ${response.status}).`);
  }
  return result.data;
}

export const BOOK_NOT_FOUND_ONLINE_WARNING = "This book was not found online, so its title and author could not be verified. Please review and correct them before continuing.";

const fallbackTitle = (reference = "", filename = "") => {
  const fromReference = String(reference || "").trim();
  if (fromReference) return Array.from(fromReference).slice(0, 500).join("");
  const fromFilename = String(filename || "").replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  if (fromFilename) return Array.from(fromFilename).slice(0, 500).join("");
  return "Untitled book";
};

export function normalizeBookIdentity(metadata = {}, { reference = "", filename = "" } = {}) {
  let title = String(metadata.title || "").trim();
  let author = String(metadata.author || "").trim();
  let warning = String(metadata.warning || "").trim();
  let pageCount = Number(metadata.pageCount);
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 1000000) pageCount = 0;
  let fallback = false;
  if (!title || Array.from(title).length > 500) {
    title = fallbackTitle(reference, filename);
    fallback = true;
  }
  if (!author || Array.from(author).length > 500) {
    author = "Unknown author";
    fallback = true;
  }
  if (fallback && !/not found online/i.test(warning)) {
    warning = [warning, BOOK_NOT_FOUND_ONLINE_WARNING].filter(Boolean).join(" ");
  }
  return { ...metadata, title, author, pageCount, warning };
}

export function shelfLocationLabel(shelfId, shelfSectionId, shelves = []) {
  const shelf = shelves.find((item) => item.id === shelfId);
  if (!shelf) return "";
  const section = (shelf.sections || []).find((item) => item.id === shelfSectionId);
  return section ? `${shelf.name} · ${section.name}` : shelf.name;
}

export function bookLocationLabel(book, shelves = []) {
  const resolved = shelfLocationLabel(book?.shelfId, book?.shelfSectionId, shelves);
  if (resolved) return resolved;
  if (book?.shelfName) return book.shelfSectionName ? `${book.shelfName} · ${book.shelfSectionName}` : book.shelfName;
  return book?.location || "";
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