import { useCallback, useState } from "react";

// Shared multiple-selection mode for the content pages. The checkmark button
// cycles through three phases: "off" -> "on" (selection mode, nothing selected)
// -> "all" (every filtered item selected) -> "off". While active, a capture
// click handler intercepts every click inside a card (links and buttons
// included) and toggles the card selected through its data-select-id attribute.
export function useContentSelection() {
  const [phase, setPhase] = useState("off");
  const [selected, setSelected] = useState(() => new Set());
  const selecting = phase !== "off";

  const cycleSelecting = useCallback((ids = []) => {
    if (phase === "off") {
      setPhase("on");
      setSelected(new Set());
    } else if (phase === "on") {
      // Select every item matching the active tab and filters, regardless of
      // whether its card has been rendered on the page yet.
      setSelected(new Set(ids.map((id) => String(id))));
      setPhase("all");
    } else {
      setPhase("off");
      setSelected(new Set());
    }
  }, [phase]);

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
  const finish = useCallback(() => { setPhase("off"); setSelected(new Set()); }, []);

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

  return { phase, selecting, selected, cycleSelecting, toggle, clear, finish, selectCapture, cardClass };
}
