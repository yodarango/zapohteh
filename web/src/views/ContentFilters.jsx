/* eslint-disable react/prop-types */
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Input } from "@ds";

import { CONTENT_FILTER_KEYS, parseContentFilters, parseContentSorts } from "./contentFilterUtils";

export function ContentFilters({ value, onChange, label = "Filter content", allowSort = false }) {
  const inputRef = useRef(null);
  const selectionRef = useRef(null);
  const listId = useId();
  const [focused, setFocused] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const entries = parseContentFilters(value);
  const invalidSorts = allowSort ? parseContentSorts(entries).filter((sort) => !sort.field) : [];
  const remove = (index) => onChange(entries.filter((entry) => entry.index !== index).map((entry) => entry.text).join(", "));
  const start = cursor > 0 ? value.lastIndexOf(",", cursor - 1) + 1 : 0;
  const nextComma = value.indexOf(",", cursor);
  const end = nextComma < 0 ? value.length : nextComma;
  const segment = value.slice(start, end);
  const colon = segment.indexOf(":");
  const inKey = colon < 0 || cursor <= start + colon;
  const fragment = value.slice(start, cursor).trim().toLocaleLowerCase();
  const suggestions = focused && !dismissed && inKey
    ? [...CONTENT_FILTER_KEYS, ...(allowSort ? ["sort"] : [])].filter((key) => key.startsWith(fragment))
    : [];
  const selectedIndex = Math.min(activeIndex, suggestions.length - 1);

  useLayoutEffect(() => {
    if (selectionRef.current === null || !inputRef.current) return;
    const position = selectionRef.current;
    selectionRef.current = null;
    inputRef.current.focus();
    inputRef.current.setSelectionRange(position, position);
    setCursor(position);
    setDismissed(true);
  }, [value]);

  const updateCursor = (event) => {
    setCursor(event.currentTarget.selectionStart ?? 0);
    setActiveIndex(0);
    setDismissed(false);
  };

  const selectKey = (key) => {
    const prefix = value.slice(0, start);
    const leading = segment.match(/^\s*/)?.[0] || "";
    const existingValue = colon < 0 ? "" : segment.slice(colon + 1).trimStart();
    const replacement = `${leading}${key}: ${existingValue}`;
    const next = prefix + replacement + value.slice(end);
    const position = prefix.length + leading.length + key.length + 2;
    setCursor(position);
    setDismissed(true);
    if (next === value) {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(position, position);
    } else {
      selectionRef.current = position;
      onChange(next);
    }
  };

  const onKeyDown = (event) => {
    if (event.key === "Escape" && suggestions.length) {
      event.preventDefault();
      setDismissed(true);
    } else if (suggestions.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setActiveIndex((current) => (current + (event.key === "ArrowDown" ? 1 : -1) + suggestions.length) % suggestions.length);
    } else if (suggestions.length && (event.key === "Enter" || event.key === "Tab")) {
      event.preventDefault();
      selectKey(suggestions[selectedIndex]);
    }
  };

  return <div className='space-y-2'>
    <div className='relative'>
      <Input ref={inputRef} role='combobox' aria-label={label} aria-autocomplete='list' aria-expanded={suggestions.length > 0} aria-controls={suggestions.length ? listId : undefined} aria-activedescendant={suggestions.length ? `${listId}-${selectedIndex}` : undefined} value={value} onChange={(event) => { updateCursor(event); onChange(event.target.value); }} onFocus={(event) => { setFocused(true); updateCursor(event); }} onBlur={() => setFocused(false)} onClick={updateCursor} onSelect={updateCursor} onKeyDown={onKeyDown} placeholder='status: in progress, author: a' />
      {suggestions.length > 0 && <ul id={listId} role='listbox' aria-label='Available filter keys' className='absolute left-0 right-0 top-full z-30 mt-1 max-h-60 overflow-y-auto rounded-xl border border-dr-border bg-dr-surface py-1 shadow-lg'>
        {suggestions.map((key, index) => <li id={`${listId}-${index}`} key={key} role='option' aria-selected={index === selectedIndex} onMouseDown={(event) => event.preventDefault()} onMouseMove={() => setActiveIndex(index)} onClick={() => selectKey(key)} className={`cursor-pointer px-4 py-2 text-sm ${index === selectedIndex ? "bg-dr-accent-light text-dr-accent" : "text-dr-text hover:bg-dr-surface-light"}`}>{key}:</li>)}
      </ul>}
    </div>
    {entries.length > 0 && <div className='flex flex-wrap gap-2' aria-label='Active filters'>
      {entries.filter((entry) => entry.value).map((entry) => <span key={entry.index} className='inline-flex items-center gap-1 rounded-full bg-dr-accent-light px-2 py-1 text-xs text-dr-accent'>{entry.text}<button type='button' onClick={() => remove(entry.index)} aria-label={`Remove filter ${entry.text}`} className='flex items-center rounded-full hover:bg-dr-accent/20'><ion-icon name='close-outline' aria-hidden='true' /></button></span>)}
      <button type='button' onClick={() => onChange("")} className='text-xs text-dr-accent underline'>Clear all</button>
    </div>}
    {invalidSorts.length > 0 && <p role='status' className='text-xs text-dr-danger'>Use sort: date asc or sort: name:desc. Sort fields: name, author, date created, date started, date finished, last read.</p>}
    <p className='text-xs text-dr-text-muted'>Use comma-separated filters: title, author, subject, status, date created, date started, date finished{allowSort ? ", sort" : ""}. {allowSort && "Example: sort: date asc, sort: name:desc. "}Dates: YYYY, YYYY-MM or YYYY-MM-DD. Older start dates may be unavailable.</p>
  </div>;
}

export function ContentTabs({ label, options, value, onChange }) {
  return <div role='group' aria-label={label} className='flex flex-wrap gap-2'>
    {options.map((option) => <button key={option.value} type='button' aria-pressed={value === option.value} onClick={() => onChange(option.value)} className={`rounded-xl border px-4 py-2 text-sm font-medium ${value === option.value ? "border-dr-accent bg-dr-accent-light text-dr-accent" : "border-dr-border text-dr-text-muted hover:border-dr-accent/50"}`}>{option.label}</button>)}
  </div>;
}