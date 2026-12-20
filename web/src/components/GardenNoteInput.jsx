/* eslint-disable react/prop-types */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { API_BASE } from "@constants";
import { authHeaders } from "@utils";
import { gardenTriggerAtCaret, isGardenId, parseGardenReferences } from "../utils/gardenReferences";
import { GardenText } from "./GardenText";

// The textarea remains the authoritative raw value, so paste, undo and IME use
// the browser's native editing behavior. A resolved preview is available below.
export function GardenNoteInput({ value = "", onChange, textareaRef, onBlur, onKeyDown, className = "", minHeight, maxHeight, minRows, maxLength, ...props }) {
  const input = useRef(null);
  const composing = useRef(false);
  const inserting = useRef(false);
  const interaction = useRef(false);
  const serial = useRef(0);
  const currentValue = useRef(value);
  currentValue.current = value;
  const [trigger, setTrigger] = useState(null);
  const [items, setItems] = useState([]);
  const [resultKey, setResultKey] = useState("");
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [active, setActive] = useState(0);
  const [choosing, setChoosing] = useState(null);
  const [retry, setRetry] = useState(0);
  const [position, setPosition] = useState(null);
  const [rawMode, setRawMode] = useState(false);
  const [searchGeneration, setSearchGeneration] = useState(0);
  const ensureBusy = useRef(false);
  const searchOwner = useRef(null);
  const listId = useId();
  const isOpen = !!trigger;
  const triggerKind = trigger?.kind;
  const triggerQuery = trigger?.query;
  const key = trigger ? JSON.stringify([trigger.start, trigger.end, triggerKind, triggerQuery]) : "";
  const focusRef = useCallback((el) => {
    input.current = el;
    if (typeof textareaRef === "function") textareaRef(el);
    else if (textareaRef) textareaRef.current = el;
  }, [textareaRef]);
  const updatePosition = () => {
    if (!input.current) return;
    const rect = input.current.getBoundingClientRect();
    const width = Math.min(360, window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const below = window.innerHeight - rect.bottom - 12;
    const above = rect.top - 12;
    const placeAbove = below < 200 && above > below;
    const maxHeight = Math.max(70, Math.min(300, placeAbove ? above : below));
    setPosition({ left, width, maxHeight, ...(placeAbove ? { bottom: window.innerHeight - rect.top + 4 } : { top: Math.max(8, rect.bottom + 4) }) });
  };
  const updateTrigger = (el, draftChanged = false) => {
    if (composing.current) return;
    const next = gardenTriggerAtCaret(el.value, el.selectionStart, el.selectionEnd);
    const candidate = next && { ...next, typed: el.value.slice(next.start, next.end) };
    const token = localStorage.getItem("auth");
    const changed = (draftChanged && (!!candidate || !!trigger)) || JSON.stringify(candidate) !== JSON.stringify(trigger) || token !== searchOwner.current;
    searchOwner.current = token;
    if (changed) { serial.current++; setSearchGeneration((n) => n + 1); setTrigger(candidate); setChoosing(null); }
    if (next) updatePosition();
  };

  useEffect(() => {
    if (!isOpen) return;
    const reposition = () => updatePosition();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => { window.removeEventListener("resize", reposition); window.removeEventListener("scroll", reposition, true); };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    const counter = serial;
    const request = ++counter.current;
    setLoading(true); setError("");
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`${API_BASE}/garden/search`, { method: "POST", headers: authHeaders(), signal: controller.signal, body: JSON.stringify({ query: triggerQuery, kind: triggerKind, cursor: null, limit: 20 }) });
        const result = await response.json();
        if (!response.ok || !result.success || !Array.isArray(result.data?.items)) throw new Error();
        if (serial.current === request) { setItems(showResults(result.data.items, triggerKind)); setCursor(result.data.next_cursor); setResultKey(key); setActive(0); }
      } catch (err) { if (err.name !== "AbortError" && serial.current === request) setError("Could not search references."); }
      finally { if (serial.current === request) setLoading(false); }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); if (counter.current === request) counter.current++; };
  }, [isOpen, key, retry, searchGeneration, triggerKind, triggerQuery]);

  const insert = (item, part) => {
    const el = input.current;
    if (!el?.isConnected || !trigger || searchOwner.current !== localStorage.getItem("auth") || !isGardenId(item.id) || !item.parts.includes(part) || currentValue.current.slice(trigger.start, trigger.end) !== trigger.typed || el.selectionStart !== trigger.end || el.selectionEnd !== trigger.end) { setTrigger(null); setChoosing(null); return; }
    const marker = `@[${item.id}|${part}]`;
    const next = currentValue.current.slice(0, trigger.start) + marker + " " + currentValue.current.slice(trigger.end);
    if (maxLength && next.length > maxLength) { setError("The reference would exceed the character limit."); return; }
    const caret = trigger.start + marker.length + 1;
    // Keep insertion in the native undo history where the browser supports it.
    el.focus();
    el.setSelectionRange(trigger.start, trigger.end);
    // The replacement has already been validated as a whole marker. Do not let
    // the browser's synthetic beforeinput expand it over neighboring tokens.
    inserting.current = true;
    let inserted = false;
    try { inserted = document.execCommand("insertText", false, marker + " "); }
    finally { inserting.current = false; }
    currentValue.current = next;
    if (!inserted) onChange(next);
    serial.current++; setTrigger(null); setChoosing(null);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(caret, caret); });
  };
  const showResults = (matches, kind) => matches.filter((item) => {
    if (!item || typeof item !== "object") return false;
    if (item.type === "passage_candidate") return kind === "verse";
    if (!isGardenId(item.id) || !Array.isArray(item.parts)) return false;
    if (kind === "highlight") return item.parts.includes("quote");
    if (kind === "note" && ["annotation", "lesson_highlight", "book_excerpt"].includes(item.type)) return item.parts.includes("commentary");
    return true;
  }).map((item) => {
    if (item.type === "passage_candidate") return item;
    if (kind === "highlight") return { ...item, parts: ["quote"] };
    if (kind === "note" && ["annotation", "lesson_highlight", "book_excerpt"].includes(item.type)) return { ...item, parts: ["commentary"] };
    return item;
  });
  const protectReferences = (event) => {
    if (rawMode || inserting.current || event.isComposing || composing.current || event.inputType === "historyUndo" || event.inputType === "historyRedo") return;
    const el = input.current;
    if (!el) return;
    let start = el.selectionStart;
    let end = el.selectionEnd;
    const references = parseGardenReferences(el.value);
    if (start === end) {
      const inside = references.find((item) => start > item.start && start < item.end);
      if (inside) { start = inside.start; end = inside.end; }
      else if (event.inputType === "deleteContentBackward") {
        const previous = references.find((item) => item.end === start);
        if (previous) start = previous.start;
      } else if (event.inputType === "deleteContentForward") {
        const following = references.find((item) => item.start === start);
        if (following) end = following.end;
      }
    } else {
      for (const item of references) {
        if (item.start < end && item.end > start) { start = Math.min(start, item.start); end = Math.max(end, item.end); }
      }
    }
    if (start !== el.selectionStart || end !== el.selectionEnd) el.setSelectionRange(start, end);
  };
  const choose = async (item) => {
    if (item.type === "passage_candidate") {
      if (ensureBusy.current) return;
      ensureBusy.current = true;
      const request = serial.current;
      setLoading(true); setError("");
      try {
        const response = await fetch(`${API_BASE}/garden/passages/ensure`, { method: "POST", headers: authHeaders(), body: JSON.stringify({ book: item.book, chapter: item.chapter, verse: item.verse, end_verse: item.end_verse }) });
        const result = await response.json();
        if (!response.ok || !result.success || !isGardenId(result.data?.id) || result.data.part !== "whole") throw new Error();
        if (serial.current === request) insert({ ...item, id: result.data.id, parts: ["whole"] }, "whole");
      } catch { if (serial.current === request) setError("Could not create this passage reference."); }
      finally { ensureBusy.current = false; if (serial.current === request) setLoading(false); }
      return;
    }
    if (!isGardenId(item.id) || !Array.isArray(item.parts) || !item.parts.length) return;
    if (item.parts.length === 1) insert(item, item.parts[0]);
    else { setChoosing(item); setActive(0); }
  };
  const more = async () => {
    if (!cursor || loading || !trigger) return;
    const request = serial.current;
    setLoading(true); setError("");
    try {
      const response = await fetch(`${API_BASE}/garden/search`, { method: "POST", headers: authHeaders(), body: JSON.stringify({ query: trigger.query, kind: trigger.kind, cursor, limit: 20 }) });
      const result = await response.json();
      if (!response.ok || !result.success || !Array.isArray(result.data?.items)) throw new Error();
      if (serial.current === request) { setItems((old) => [...old, ...showResults(result.data.items, trigger.kind)]); setCursor(result.data.next_cursor); }
    } catch { if (serial.current === request) setError("Could not load more references."); }
    finally { if (serial.current === request) setLoading(false); }
  };
  const options = resultKey !== key || searchOwner.current !== localStorage.getItem("auth") ? [] : choosing ? choosing.parts : items;
  return <div className='min-w-0 w-full'>
    <textarea {...props} ref={focusRef} value={value} maxLength={maxLength} rows={minRows || props.rows || 2} className={className} style={{ ...props.style, minHeight, maxHeight }}
      role='combobox' aria-multiline='true' aria-autocomplete='list' aria-expanded={!!trigger} aria-controls={trigger ? listId : undefined} aria-activedescendant={trigger && options.length ? `${listId}-${active}` : undefined}
      onCompositionStart={() => { protectReferences({ inputType: "insertCompositionText" }); composing.current = true; serial.current++; setTrigger(null); }}
      onCompositionEnd={(event) => { composing.current = false; updateTrigger(event.currentTarget); }}
      onChange={(event) => { onChange(event.target.value); updateTrigger(event.currentTarget, true); }}
      onBeforeInput={(event) => protectReferences(event.nativeEvent)}
      onClick={(event) => updateTrigger(event.currentTarget)}
      onKeyUp={(event) => { if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) updateTrigger(event.currentTarget); }}
      onBlur={(event) => {
        if (interaction.current) { requestAnimationFrame(() => input.current?.focus()); return; }
        if (event.relatedTarget?.closest?.('[data-garden-preview]')) return;
        serial.current++; setTrigger(null); onBlur?.(event);
      }}
      onCut={(event) => { props.onCut?.(event); if (!event.defaultPrevented) protectReferences({ inputType: "deleteByCut" }); }}
      onKeyDown={(event) => {
        if (trigger && !event.nativeEvent.isComposing) {
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); serial.current++; setTrigger(null); setChoosing(null); return; }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setActive((index) => options.length ? (index + (event.key === "ArrowDown" ? 1 : options.length - 1)) % options.length : 0); return; }
          if (event.key === "Enter" && options[active]) { event.preventDefault(); if (choosing) insert(choosing, options[active]); else choose(options[active]); return; }
          if (event.key === "PageDown" && cursor && !choosing) { event.preventDefault(); more(); return; }
          if (event.key === "r" && event.altKey && error) { event.preventDefault(); setRetry((n) => n + 1); return; }
        }
        onKeyDown?.(event);
      }} />
    {parseGardenReferences(value).length > 0 && <div data-garden-preview className='mt-2 rounded-lg border border-dr-border bg-dr-surface p-2 text-xs' onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== input.current) onBlur?.(event); }} onPointerDown={() => { interaction.current = true; }} onPointerUp={() => { interaction.current = false; }} onPointerCancel={() => { interaction.current = false; }}><span className='font-semibold'>Reference preview: </span><GardenText text={value} owner interactive={false} /><div><button type='button' onPointerDown={(event) => event.preventDefault()} onClick={() => { setRawMode((mode) => !mode); input.current?.focus(); }} aria-pressed={rawMode} className='mt-1 text-dr-accent underline'>{rawMode ? "Protect references" : "Edit raw markers"}</button></div></div>}
    {trigger && position && createPortal(<div className='fixed z-[3000] overflow-auto rounded-xl border border-dr-border bg-dr-surface p-2 text-dr-text shadow-xl' style={position} onPointerDown={(event) => { interaction.current = true; event.preventDefault(); }} onPointerUp={() => { interaction.current = false; }} onPointerCancel={() => { interaction.current = false; }} onMouseDown={(event) => event.preventDefault()}>
      <div className='px-2 py-1 text-sm font-semibold'>{choosing ? `Choose part of ${choosing.label}` : "Your references"}</div>
      <div role='status' aria-live='polite' className='px-2 text-xs text-dr-text-muted'>{loading ? "Searching…" : error || (!options.length ? "No matches" : `${options.length} results`)}</div>
      <div role='listbox' id={listId} aria-label={choosing ? "Reference part" : "References"}>{options.map((option, index) => <button type='button' tabIndex={-1} role='option' aria-selected={index === active} id={`${listId}-${index}`} key={choosing ? option : option.id || `passage-${option.book}-${option.chapter}`} className={`flex min-h-10 w-full flex-col rounded-md px-2 py-1 text-left text-sm ${index === active ? "bg-dr-accent-light" : "hover:bg-dr-surface-light"}`} onMouseEnter={() => setActive(index)} onClick={() => choosing ? insert(choosing, option) : choose(option)}>{choosing ? option : <><strong>{option.label}</strong><small>{option.type === "passage_candidate" ? "Create chapter reference" : [option.context, option.type?.replaceAll("_", " ")].filter(Boolean).join(" · ")}</small></>}</button>)}</div>
      {trigger.kind === "verse" && !choosing && <p className='px-2 py-1 text-xs text-dr-text-muted'>Search saved verses or enter a book and chapter, for example Romans 13.</p>}
      {cursor && !choosing && <p className='px-2 text-xs text-dr-text-muted'>Press Page Down for more results.</p>}
      {error && <p className='px-2 text-xs text-dr-text-muted'>Press Alt+R to retry.</p>}
      {choosing && <button type='button' className='p-2 text-sm text-dr-accent' onClick={() => setChoosing(null)}>Back to results</button>}
      {!choosing && cursor && <button type='button' className='p-2 text-sm text-dr-accent' onClick={more}>More results</button>}
      {error && <button type='button' className='p-2 text-sm text-dr-accent' onClick={() => setRetry((n) => n + 1)}>Retry</button>}
    </div>, document.body)}
  </div>;
}