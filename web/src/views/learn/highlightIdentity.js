// Native course-highlight IDs are supplied by the existing API. Do not match
// on quote, chapter, or style: distinct highlights can share all three.
const sameId = (item, id) => item.id != null && id != null && String(item.id) === String(id);

export const findHighlightById = (items, id) => items.find((item) => sameId(item, id));

export const replaceHighlightById = (items, id, changes) => items.map((item) =>
  sameId(item, id) ? { ...item, ...changes, id: item.id } : item,
);

export const removeHighlightById = (items, id) => items.filter((item) => !sameId(item, id));