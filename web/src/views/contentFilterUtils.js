import { descendantIds } from "./library/libraryApi";

const keys = {
  "date created": "created", created: "created",
  "date started": "started", started: "started",
  "date finished": "finished", finished: "finished",
  "subject category": "subject", subject: "subject", category: "subject",
  title: "title", author: "author", status: "status",
};

export function parseContentFilters(query) {
  return (query || "").split(",").map((part) => part.trim()).filter(Boolean).map((text, index) => {
    const colon = text.indexOf(":");
    if (colon < 0) return { index, text, key: "search", value: text };
    const name = text.slice(0, colon).trim().toLocaleLowerCase();
    return { index, text, key: keys[name] || "invalid", value: text.slice(colon + 1).trim() };
  });
}

const normalized = (value) => String(value || "").trim().toLocaleLowerCase();
const statusName = (value) => normalized(value).replace(/[-_]+/g, " ").replace(/\s+/g, " ");

export function matchesContentFilters(item, filters, subjects = []) {
  return filters.every(({ key, value }) => {
    const wanted = normalized(value);
    if (!wanted) return true;
    if (key === "invalid") return false;
    if (key === "search") return [item.title, item.author].some((text) => normalized(text).includes(wanted));
    if (key === "title") return normalized(item.title).includes(wanted);
    if (key === "author") return normalized(item.author).startsWith(wanted);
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

