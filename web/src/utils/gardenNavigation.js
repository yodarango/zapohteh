import { bookPath, lessonPath } from "@constants";

// Only server-resolved, fixed destination types are navigable. No marker text,
// external URL or displayed label is ever used to construct an origin.
export function gardenDestination(destination) {
  if (!destination || !/^[1-9][0-9]*$/.test(destination.id || "") || typeof destination.title !== "string") return null;
  if (["book", "book_note", "book_excerpt"].includes(destination.type) && /^[1-9][0-9]*$/.test(destination.book_id || "")) {
    const state = destination.type === "book_note" ? { searchNoteId: destination.id } : destination.type === "book_excerpt" ? { searchExcerptId: destination.id } : undefined;
    return { path: bookPath({ id: destination.book_id, title: destination.title }), state };
  }
  if (["lesson", "lesson_note", "lesson_highlight"].includes(destination.type) && ["ai", "doc", "web"].includes(destination.source)) {
    const state = destination.type === "lesson_note" ? { searchNoteId: destination.id } : destination.type === "lesson_highlight" ? { searchHighlightId: destination.id } : undefined;
    return { path: lessonPath(destination.title, destination.source), state };
  }
  return null;
}