/* eslint-disable react/prop-types */
import { useEffect, useId, useRef, useState } from "react";
import { Portal } from "@ds";
import { API_BASE, getLayerZIndex } from "@constants";
import { authHeaders } from "@utils";
import { notifyLinkedRefresh } from "./linkedStatus";

const KINDS = ["book", "course", "virtual", "audible"];
const KIND_LABELS = { book: "Book", course: "Course", virtual: "Virtual", audible: "Audible" };

export function ContentLinks({ kind, id, byTitle = false, autoSave = false }) {
  const [links, setLinks] = useState({});
  const [options, setOptions] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [position, setPosition] = useState({});
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const listId = useId();
  const pending = useRef(null);
  const timer = useRef(null);
  const active = useRef(false);
  const path = `${API_BASE}/content-links/${kind}/${encodeURIComponent(id)}${byTitle ? "?byTitle=1" : ""}`;

  useEffect(() => {
    const controller = new AbortController();
    setLoaded(false);
    setError("");
    fetch(path, { headers: authHeaders(), signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.errors || "Could not load linked content.");
        setLinks(result.data.links);
        setOptions(result.data.options);
        setLoaded(true);
      })
      .catch((err) => { if (err.name !== "AbortError") setError(err.message); });
    return () => controller.abort();
  }, [path]);

  const save = async (value = links) => {
    if (active.current) { pending.current = value; return; }
    active.current = true;
    pending.current = null;
    setSaving(true);
    setError("");
    let failed = false;
    try {
      const response = await fetch(path, { method: "PUT", headers: authHeaders(), body: JSON.stringify(value) });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.errors || "Could not save links.");
      notifyLinkedRefresh(result.data.targets);
    } catch (err) {
      failed = true;
      pending.current = pending.current || value;
      setError(err.message);
    } finally {
      active.current = false;
      setSaving(false);
      if (!failed && pending.current) { clearTimeout(timer.current); timer.current = setTimeout(() => saveRef.current(pending.current), 3000); }
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  const changeLinks = (type, value) => {
    const next = { ...links, [type]: value };
    setLinks(next);
    if (autoSave) { pending.current = next; clearTimeout(timer.current); timer.current = setTimeout(() => saveRef.current(next), 3000); }
  };

  useEffect(() => {
    const warn = (event) => { if (autoSave && (pending.current || active.current)) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); clearTimeout(timer.current); if (autoSave && pending.current) saveRef.current(pending.current); };
  }, [autoSave]);

  const linkedEntries = KINDS
    .filter((type) => type !== kind)
    .map((type) => ({ type, option: options.find((item) => item.kind === type && item.id === links[type]) }))
    .filter((entry) => entry.option);

  const trimmed = query.trim().toLowerCase();
  const matches = trimmed ? options.filter((item) => item.kind !== kind && item.title.toLowerCase().includes(trimmed)) : [];
  const showList = open && matches.length > 0;

  useEffect(() => {
    if (!showList) return;
    const update = () => {
      const rect = inputRef.current?.getBoundingClientRect();
      if (!rect) return;
      const below = window.innerHeight - rect.bottom - 12;
      const flip = below < 200 && rect.top > below;
      setPosition({ top: flip ? rect.top - 4 : rect.bottom + 4, left: rect.left, width: rect.width, maxHeight: Math.max(0, Math.min(320, flip ? rect.top - 12 : below)), transform: flip ? "translateY(-100%)" : undefined });
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => { window.removeEventListener("scroll", update, true); window.removeEventListener("resize", update); };
  }, [showList]);

  const select = (item) => {
    changeLinks(item.kind, item.id);
    setQuery("");
    setOpen(false);
    setActiveIndex(-1);
    inputRef.current?.focus();
  };

  const removeLink = (type) => changeLinks(type, null);
  return (
    <section className='space-y-3'>
      <p className='text-sm text-dr-text-muted'>Link related items to navigate between them. When linking items, the latest rating and any finished status are carried over. Later changes to a title, author or subjects are shared with linked items; courses do not have authors. Links are saved separately from other changes.</p>
      {error && <p role='alert' className='text-sm text-dr-danger'>{error}</p>}
      {loaded && (
        <>
          {linkedEntries.length > 0 && (
            <ul className='space-y-2'>
              {linkedEntries.map(({ type, option }) => (
                <li key={type} className='flex items-center gap-2 rounded-lg border border-dr-border bg-dr-surface px-3 py-2 text-sm'>
                  <span className='shrink-0 rounded-full bg-dr-surface-light px-2 py-0.5 text-xs font-semibold text-dr-text-muted'>{KIND_LABELS[type]}</span>
                  <span className='min-w-0 flex-1 truncate text-dr-text'>{option.title}</span>
                  <button type='button' onClick={() => removeLink(type)} aria-label={`Remove linked ${KIND_LABELS[type]}`} className='flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-dr-text-muted hover:bg-dr-surface-light hover:text-dr-danger'>
                    <ion-icon name='close-outline' className='text-lg' aria-hidden='true' />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className='relative'>
            <input
              ref={inputRef}
              type='search'
              value={query}
              onChange={(event) => { setQuery(event.target.value); setOpen(true); setActiveIndex(-1); }}
              onFocus={() => setOpen(true)}
              onBlur={(event) => { if (!listRef.current?.contains(event.relatedTarget)) setOpen(false); }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && showList) { event.preventDefault(); event.stopPropagation(); setOpen(false); }
                else if (event.key === "ArrowDown" && showList) { event.preventDefault(); setActiveIndex((index) => (index + 1) % matches.length); }
                else if (event.key === "ArrowUp" && showList) { event.preventDefault(); setActiveIndex((index) => (index <= 0 ? matches.length - 1 : index - 1)); }
                else if (event.key === "Enter" && showList && activeIndex >= 0) { event.preventDefault(); select(matches[activeIndex]); }
              }}
              role='combobox'
              aria-autocomplete='list'
              aria-expanded={showList}
              aria-controls={showList ? listId : undefined}
              aria-activedescendant={showList && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
              placeholder='Search books, courses, virtuals, and audibles…'
              className='w-full rounded-lg border border-dr-border bg-dr-surface px-3 py-2 text-sm text-dr-text outline-none placeholder:text-dr-text-muted focus:border-dr-accent'
            />
            {showList && (
              <Portal container={inputRef.current?.closest("dialog[open]") || undefined}>
                <div ref={listRef} id={listId} role='listbox' className='fixed overflow-y-auto rounded-xl border border-dr-border bg-dr-surface py-1 shadow-lg' style={{ ...position, zIndex: getLayerZIndex("overlay") }}>
                  {matches.map((item, index) => (
                    <div
                      key={`${item.kind}-${item.id}`}
                      id={`${listId}-${index}`}
                      role='option'
                      aria-selected={index === activeIndex}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => select(item)}
                      onMouseEnter={() => setActiveIndex(index)}
                      className={`flex cursor-pointer items-center gap-2 px-3 py-2 text-sm text-dr-text ${index === activeIndex ? "bg-dr-surface-light" : ""}`}
                    >
                      <span className='shrink-0 rounded-full bg-dr-surface-light px-2 py-0.5 text-xs font-semibold text-dr-text-muted'>{KIND_LABELS[item.kind]}</span>
                      <span className='min-w-0 truncate'>{item.title}</span>
                    </div>
                  ))}
                </div>
              </Portal>
            )}
          </div>
          {autoSave ? (
            <>{saving && <p role='status' className='text-sm text-dr-text-muted'>Saving links…</p>}{error && <button type='button' onClick={() => save(links)} className='text-sm text-dr-accent'>Retry</button>}</>
          ) : (
            <button type='button' disabled={saving} onClick={() => save()} className='text-sm font-semibold text-dr-accent disabled:opacity-50'>{saving ? "Saving links…" : "Save links"}</button>
          )}
        </>
      )}
    </section>
  );
}