import { descendantIds } from "./library/libraryApi";

export const CONTENT_FILTER_KEYS = ["created", "started", "finished", "subject", "shelf", "title", "author", "status"];
export const STATUS_OPTIONS = ["Complete", "In progress", "Not started", "Incomplete"];

const keys = {
  "date created": "created", created: "created",
  "date started": "started", started: "started",
  "date finished": "finished", finished: "finished",
  "subject category": "subject", subject: "subject", category: "subject",
  shelf: "shelf",
  title: "title", author: "author", status: "status", sort: "sort",
};

export function contentFilterKey(name) {
  return keys[String(name || "").trim().toLocaleLowerCase().replace(/^@/, "")] || "invalid";
}

export function parseContentFilters(query) {
  return (query || "").split(",").map((part) => part.trim()).filter(Boolean).map((text, index) => {
    if (!text.startsWith("@")) return { index, text, key: "search", value: text };
    const body = text.slice(1);
    const colon = body.indexOf(":");
    if (colon < 0) return { index, text, key: keys[body.trim().toLocaleLowerCase()] || "invalid", value: "" };
    const name = body.slice(0, colon).trim().toLocaleLowerCase();
    return { index, text, key: keys[name] || "invalid", value: body.slice(colon + 1).trim() };
  });
}

// True when the query has an @-prefixed filter that still lacks a value, meaning
// it must not be committed or fetched until the user finishes typing the value.
export function hasIncompleteFilter(query) {
  return (query || "").split(",").some((part) => {
    const trimmed = part.trim();
    if (!trimmed || !trimmed.startsWith("@")) return false;
    const body = trimmed.slice(1);
    const colon = body.indexOf(":");
    if (colon < 0) return true;
    return body.slice(colon + 1).trim() === "";
  });
}

const normalized = (value) => String(value || "").trim().toLocaleLowerCase();
const statusName = (value) => normalized(value).replace(/[-_]+/g, " ").replace(/\s+/g, " ");

export function matchesContentFilters(item, filters, subjects = [], { allowSort = false, shelves = [] } = {}) {
  return filters.every(({ key, value }) => {
    const wanted = normalized(value);
    if (!wanted) return true;
    if (key === "sort") return allowSort;
    if (key === "invalid") return false;
    if (key === "search") return [item.title, item.author].some((text) => normalized(text).includes(wanted));
    if (key === "title") return normalized(item.title).includes(wanted);
    if (key === "author") return normalized(item.author).includes(wanted);
    if (key === "shelf") {
      const matching = shelves.filter((shelf) => normalized(shelf.name).includes(wanted));
      if (["none", "no shelf", "unassigned", "unshelved"].includes(wanted) && !matching.some((shelf) => normalized(shelf.name) === wanted)) return item.shelfId == null || item.shelfId === "";
      return matching.some((shelf) => String(item.shelfId) === String(shelf.id)) || normalized(item.shelfName).includes(wanted);
    }
    if (key === "subject") {
      const all = [...subjects];
      for (const subject of item.subjects || []) if (!all.some((entry) => entry.id === subject.id)) all.push(subject);
      const matching = all.filter((subject) => normalized(subject.name).includes(wanted));
      return matching.some((subject) => [...descendantIds(subject.id, all)].some((id) => (item.subjectIds || []).includes(id)));
    }
    if (key === "status") {
      const status = statusName(value);
      if (["complete", "completed", "finished", "read"].includes(status)) return !!item.isRead;
      if (["in progress", "started"].includes(status)) return !item.isRead && !!item.started;
      if (["not started", "unstarted"].includes(status)) return !item.isRead && !item.started;
      if (["incomplete", "not complete", "unread"].includes(status)) return !item.isRead;
      if (["review", "needs review", "review required", "to review"].includes(status)) return !!item.reviewRequired;
      return false;
    }
    const date = { created: item.createdAt, started: item.startedAt, finished: item.finishedAt }[key];
    if (!date || !/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(wanted)) return false;
    const localDate = new Date(date);
    if (Number.isNaN(localDate.getTime())) return false;
    const formatted = `${localDate.getFullYear()}-${String(localDate.getMonth() + 1).padStart(2, "0")}-${String(localDate.getDate()).padStart(2, "0")}`;
    return formatted.startsWith(wanted);
  });
}

const sortFields = {
  date: "createdAt", created: "createdAt", "date created": "createdAt",
  started: "startedAt", "date started": "startedAt",
  finished: "finishedAt", "date finished": "finishedAt",
  "last read": "lastReadAt", lastread: "lastReadAt",
  name: "name", title: "name", author: "author",
};

export function parseContentSorts(filters) {
  return filters.filter((filter) => filter.key === "sort" && filter.value.trim()).map((filter) => {
    const match = normalized(filter.value).match(/^([a-z ]+?)(?:\s*:\s*|\s+)(asc|desc)$/);
    const field = match && sortFields[match[1].trim().replace(/\s+/g, " ")];
    return { ...filter, field: field || null, direction: match?.[2] || null };
  });
}

// Earlier sort clauses take precedence; later clauses break ties. Missing values
// always sort last, and equal items retain their original order.
export function sortContentItems(items, sorts) {
  const active = sorts.filter((sort) => sort.field);
  if (!active.length) return [...items];
  const textFields = new Set(["name", "author"]);
  return [...items].sort((a, b) => {
    for (const { field, direction } of active) {
      const asText = textFields.has(field);
      const getValue = (item) => {
        const raw = field === "lastReadOrCreatedAt" ? (item.lastReadAt || item.createdAt) : item[field];
        if (raw == null || raw === "") return null;
        if (asText) return String(raw);
        const date = Date.parse(raw);
        return Number.isNaN(date) || date <= 0 ? null : date;
      };
      const left = getValue(a), right = getValue(b);
      if (left == null && right == null) continue;
      if (left == null) return 1;
      if (right == null) return -1;
      const comparison = asText ? left.localeCompare(right, undefined, { sensitivity: "base" }) : left - right;
      if (comparison) return direction === "desc" ? -comparison : comparison;
    }
    return 0;
  });
}

