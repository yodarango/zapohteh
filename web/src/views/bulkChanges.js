// Shared optimistic-update helpers for bulk content actions.

// Maps a bulk status value to the item fields each view renders/filters on.
// startedField is "readingStarted" for books/courses and "listeningStarted" for audibles.
export function bulkStatusPatch(item, status, startedField) {
  if (status === "complete") {
    return { isRead: true, [startedField]: true, finishedAt: item.finishedAt || new Date().toISOString() };
  }
  if (status === "in-progress") {
    return { isRead: false, [startedField]: true, finishedAt: null };
  }
  const patch = { isRead: false, [startedField]: false, finishedAt: null };
  if ("currentPage" in item) patch.currentPage = 0;
  return patch;
}

// Fields that restore the patched keys to the item's pre-change values.
export function revertPatch(item, patch) {
  return Object.fromEntries(Object.keys(patch).map((key) => [key, item[key]]));
}
