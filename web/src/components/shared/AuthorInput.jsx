/* eslint-disable react/prop-types */
import { useEffect, useId, useRef, useState } from "react";
import { Input, Portal } from "@ds";
import { API_BASE, getLayerZIndex } from "@constants";
import { authHeaders } from "@utils";

export function AuthorInput({ value, onChange, ...props }) {
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [matches, setMatches] = useState([]);
  const [active, setActive] = useState(-1);
  const [position, setPosition] = useState({});
  const input = useRef(null);
  const list = useRef(null);
  const id = useId();
  const query = value.trim();

  useEffect(() => {
    if (!focused || !query || dismissed) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`${API_BASE}/authors?q=${encodeURIComponent(query)}`, { headers: authHeaders(), signal: controller.signal });
        if (!response.ok) throw new Error("Could not search authors");
        const result = await response.json();
        if (controller.signal.aborted) return;
        setMatches(Array.isArray(result.data) ? result.data : []);
        setActive(-1);
      } catch (error) {
        if (error.name !== "AbortError") setMatches([]);
      }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, focused, dismissed]);

  const open = focused && !dismissed && !!query && matches.length > 0;
  useEffect(() => {
    if (!open) return;
    const update = () => {
      const rect = input.current?.getBoundingClientRect();
      if (rect) {
        const below = window.innerHeight - rect.bottom - 12;
        const flip = below < 120 && rect.top > below;
        setPosition({ top: flip ? rect.top - 4 : rect.bottom + 4, left: rect.left, width: rect.width, maxHeight: Math.max(0, Math.min(240, flip ? rect.top - 12 : below)), transform: flip ? "translateY(-100%)" : undefined });
      }
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => { window.removeEventListener("scroll", update, true); window.removeEventListener("resize", update); };
  }, [open]);

  const select = (name) => {
    onChange({ target: { value: name } });
    setDismissed(true);
    setActive(-1);
    input.current?.focus();
  };

  return <>
    <Input {...props} ref={input} value={value} autoComplete='off' role='combobox' aria-autocomplete='list' aria-expanded={open} aria-controls={open ? id : undefined} aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
      onFocus={() => { setFocused(true); setDismissed(false); }}
      onBlur={(event) => { if (!list.current?.contains(event.relatedTarget)) setFocused(false); }}
      onChange={(event) => { setMatches([]); setActive(-1); setDismissed(false); onChange(event); }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setDismissed(true); }
        else if (event.key === "ArrowDown" && open) { event.preventDefault(); setActive((index) => (index + 1) % matches.length); }
        else if (event.key === "ArrowUp" && open) { event.preventDefault(); setActive((index) => (index <= 0 ? matches.length - 1 : index - 1)); }
        else if (event.key === "Enter" && open && active >= 0) { event.preventDefault(); select(matches[active]); }
      }} />
    {open && <Portal container={input.current?.closest("dialog[open]") || undefined}><div ref={list} id={id} role='listbox' className='fixed overflow-y-auto rounded-xl border border-dr-border bg-dr-surface py-1 shadow-lg' style={{ ...position, zIndex: getLayerZIndex("overlay") }}>
      {matches.map((name, index) => <div key={name} id={`${id}-${index}`} role='option' aria-selected={index === active} onMouseDown={(event) => event.preventDefault()} onClick={() => select(name)} onMouseEnter={() => setActive(index)} className={`cursor-pointer px-4 py-2 text-sm text-dr-text ${index === active ? "bg-dr-surface-light" : ""}`}>{name}</div>)}
    </div></Portal>}
  </>;
}