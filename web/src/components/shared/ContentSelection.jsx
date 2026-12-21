import { useCallback, useState } from "react";

// Shared multiple-selection mode for the content pages. While active, a capture
// click handler intercepts every click inside a card (links and buttons
// included) and toggles the card selected through its data-select-id attribute.
export function useContentSelection() {
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState(() => new Set());

  const toggleSelecting = useCallback(() => {
    setSelecting((current) => {
      if (current) setSelected(new Set());
      return !current;
    });
  }, []);

  const toggle = useCallback((id) => {
    const key = String(id);
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const clear = useCallback(() => setSelected(new Set()), []);
  const finish = useCallback(() => { setSelecting(false); setSelected(new Set()); }, []);

  const selectCapture = useCallback((event) => {
    if (!selecting) return;
    const target = event.target instanceof Element ? event.target.closest("[data-select-id]") : null;
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    toggle(target.getAttribute("data-select-id"));
  }, [selecting, toggle]);

  const cardClass = useCallback((id, extra = "") => {
    const base = extra ? `${extra} ` : "";
    if (!selecting) return extra;
    return `${base}cursor-pointer transition-transform duration-150 ${selected.has(String(id)) ? "scale-[.99] ring-2 ring-dr-accent" : ""}`.trim();
  }, [selecting, selected]);

  return { selecting, selected, toggleSelecting, toggle, clear, finish, selectCapture, cardClass };
}
