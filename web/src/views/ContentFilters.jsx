/* eslint-disable react/prop-types */
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Button, Input, Modal } from "@ds";
import { getLayerZIndex } from "@constants";
import { CategoryTree } from "@components/shared/CategoryTree";

import { CONTENT_FILTER_KEYS, STATUS_OPTIONS, contentFilterKey, hasIncompleteFilter, parseContentFilters, parseContentSorts } from "./contentFilterUtils";
const SORT_FIELDS = ["created", "started", "finished", "last read", "name", "author"];
const SORT_DIRECTIONS = [{ value: "asc", label: "Ascending" }, { value: "desc", label: "Descending" }];
const normalized = (text) => String(text || "").trim().toLocaleLowerCase();

const SHELF_NONE = "None";
const DEBOUNCE_MS = 2000;

export function ContentFilters({ value, onChange, label = "Filter content", allowSort = false, subjects = [], shelves = [], statusOptions = STATUS_OPTIONS, selectionPhase = "off", onCycleSelecting, subjectsLoading = false, shelvesLoading = false, onNeedSubjects, onNeedShelves }) {
  const inputRef = useRef(null);
  const selectionRef = useRef(null);
  const subjectRangeRef = useRef(null);
  const subjectDismissedRef = useRef("");
  const listId = useId();
  const [focused, setFocused] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [subjectOpen, setSubjectOpen] = useState(false);
  const [subjectSelection, setSubjectSelection] = useState(() => new Set());
  const [draft, setDraft] = useState(value);
  const committedRef = useRef(value);
  const debounceRef = useRef(null);

  // When the parent changes the value externally (initial load or a reset), mirror it.
  useEffect(() => {
    if (value !== committedRef.current) {
      committedRef.current = value;
      setDraft(value);
    }
  }, [value]);

  useEffect(() => () => clearTimeout(debounceRef.current), []);

  // Discrete edits (picking a suggestion, removing a chip, clearing) apply immediately,
  // unless the result is an incomplete @filter (no value yet) that must not fetch.
  const commit = (next) => {
    if (debounceRef.current) { clearTimeout(debounceRef.current); debounceRef.current = null; }
    setDraft(next);
    if (hasIncompleteFilter(next)) return;
    committedRef.current = next;
    onChange(next);
  };

  // Typing is debounced so the list waits while the input stays responsive, and an
  // incomplete @filter never commits until the user finishes typing its value.
  const queueCommit = (next) => {
    setDraft(next);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = null;
    if (hasIncompleteFilter(next)) return;
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      committedRef.current = next;
      onChange(next);
    }, DEBOUNCE_MS);
  };
  const entries = parseContentFilters(draft);
  const invalidSorts = allowSort ? parseContentSorts(entries).filter((sort) => !sort.field) : [];
  const remove = (index) => commit(entries.filter((entry) => entry.index !== index).map((entry) => entry.text).join(", "));
  const start = cursor > 0 ? draft.lastIndexOf(",", cursor - 1) + 1 : 0;
  const nextComma = draft.indexOf(",", cursor);
  const end = nextComma < 0 ? draft.length : nextComma;
  const segment = draft.slice(start, end);
  const isFilter = segment.trimStart().startsWith("@");
  const colon = segment.indexOf(":");
  const inKey = isFilter && (colon < 0 || cursor <= start + colon);
  // When the current segment is empty (e.g. a just-focused, empty search bar),
  // offer the full list of filter keys so a filter can be chosen immediately.
  const showKeys = inKey || (!isFilter && segment.trim() === "");
  const activeKey = inKey ? null : (isFilter ? contentFilterKey(segment.slice(0, colon)) : null);
  const fragment = draft.slice(start, cursor).trim().toLocaleLowerCase();
  const keyFragment = isFilter ? fragment.replace(/^@/, "") : "";
  const valueFragment = !isFilter || inKey ? "" : normalized(segment.slice(colon + 1));
  const keySuggestions = showKeys
    ? [...CONTENT_FILTER_KEYS.filter((key) => key !== "shelf" || shelves.length), ...(allowSort ? ["sort"] : [])].filter((key) => key.startsWith(keyFragment))
    : [];
  const chosenSortField = activeKey === "sort" && allowSort
    ? SORT_FIELDS.find((field) => valueFragment === field || valueFragment.startsWith(`${field} `) || valueFragment.startsWith(`${field}:`))
    : null;

  // Fetch shelf/subject data only once the user starts typing those filter keys.
  useEffect(() => {
    if (activeKey === "shelf") onNeedShelves?.();
    else if (activeKey === "subject") onNeedSubjects?.();
  }, [activeKey, onNeedShelves, onNeedSubjects]);

  const openSubjects = (text, range) => {
    const activeSegment = text.slice(range.start, range.end);
    const activeColon = activeSegment.indexOf(":");
    const wanted = activeColon < 0 ? "" : normalized(activeSegment.slice(activeColon + 1));
    subjectRangeRef.current = range;
    setSubjectSelection(new Set(subjects.filter((subject) => wanted && normalized(subject.name) === wanted).map((subject) => subject.id)));
    setSubjectOpen(true);
    setDismissed(true);
  };

  const valueOptions = [];
  if (!inKey && !subjectOpen) {
    if (activeKey === "status") {
      const matching = statusOptions.filter((option) => !valueFragment || normalized(option).includes(valueFragment));
      for (const option of matching.length ? matching : statusOptions) {
        valueOptions.push({ id: `status-${option}`, label: option, selected: valueFragment === normalized(option), onSelect: () => applySegmentValue(option, false) });
      }
    } else if (activeKey === "sort" && allowSort && chosenSortField) {
      for (const direction of SORT_DIRECTIONS) {
        valueOptions.push({ id: `sort-${direction.value}`, label: direction.label, selected: valueFragment === `${chosenSortField} ${direction.value}`, onSelect: () => applySegmentValue(`${chosenSortField} ${direction.value}`, false) });
      }
    } else if (activeKey === "sort" && allowSort) {
      for (const field of SORT_FIELDS) {
        valueOptions.push({ id: `sort-field-${field}`, label: field, selected: false, onSelect: () => applySegmentValue(`${field} `, true) });
      }
    } else if (activeKey === "shelf") {
      if (shelvesLoading) {
        valueOptions.push({ id: "shelf-loading", label: "Loading…", selected: false, onSelect: () => {} });
      } else {
        const matching = shelves.filter((shelf) => !valueFragment || normalized(shelf.name).includes(valueFragment));
        for (const shelfOption of matching) {
          valueOptions.push({ id: `shelf-${shelfOption.id}`, label: shelfOption.name, selected: valueFragment === normalized(shelfOption.name), onSelect: () => applySegmentValue(shelfOption.name, false) });
        }
        if (!valueFragment || normalized(SHELF_NONE).includes(valueFragment)) {
          valueOptions.push({ id: "shelf-none", label: SHELF_NONE, selected: valueFragment === normalized(SHELF_NONE), onSelect: () => applySegmentValue(SHELF_NONE, false) });
        }
      }
    } else if (activeKey === "subject") {
      if (subjectsLoading) {
        valueOptions.push({ id: "subject-loading", label: "Loading…", selected: false, onSelect: () => {} });
      } else {
        valueOptions.push({ id: "subject-picker", label: "Choose subjects…", selected: false, onSelect: () => openSubjects(draft, { start, end }) });
      }
    }
  }
  const options = showKeys
    ? keySuggestions.map((key) => ({ id: key, label: `@${key}:`, onSelect: () => selectKey(key) }))
    : valueOptions;
  const visibleOptions = focused && !dismissed ? options : [];
  const selectedIndex = Math.min(activeIndex, visibleOptions.length - 1);

  useLayoutEffect(() => {
    if (selectionRef.current === null || !inputRef.current) return;
    const { position, dismiss } = selectionRef.current;
    selectionRef.current = null;
    inputRef.current.focus();
    inputRef.current.setSelectionRange(position, position);
    setCursor(position);
    setDismissed(dismiss !== false);
  }, [draft]);

  function applySegmentValue(nextValue, keepOpen) {
    const prefix = draft.slice(0, start);
    const leading = segment.match(/^\s*/)?.[0] || "";
    const keyText = segment.slice(leading.length, colon + 1);
    const replacement = `${leading}${keyText} ${nextValue}`;
    const next = prefix + replacement + draft.slice(end);
    const position = prefix.length + replacement.length;
    setCursor(position);
    setDismissed(!keepOpen);
    if (next === draft) {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(position, position);
    } else {
      selectionRef.current = { position, dismiss: !keepOpen };
      commit(next);
    }
  }

  const selectKey = (key) => {
    const prefix = draft.slice(0, start);
    const leading = segment.match(/^\s*/)?.[0] || "";
    const existingValue = colon < 0 ? "" : segment.slice(colon + 1).trimStart();
    const replacement = `${leading}@${key}: ${existingValue}`;
    const next = prefix + replacement + draft.slice(end);
    const position = prefix.length + leading.length + key.length + 3;
    const nextKey = contentFilterKey(key);
    const showPicker = nextKey === "status" || nextKey === "sort" || nextKey === "shelf";
    setCursor(position);
    setDismissed(!showPicker);
    if (next === draft) {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(position, position);
    } else {
      selectionRef.current = { position, dismiss: !showPicker };
      commit(next);
    }
    if (nextKey === "subject") {
      openSubjects(next, { start: prefix.length, end: prefix.length + replacement.length });
    }
  };

  const updateCursor = (event) => {
    const position = event.currentTarget.selectionStart ?? 0;
    const nextValue = event.currentTarget.value;
    setCursor(position);
    setActiveIndex(0);
    setDismissed(false);
    const segStart = position > 0 ? nextValue.lastIndexOf(",", position - 1) + 1 : 0;
    const comma = nextValue.indexOf(",", position);
    const segEnd = comma < 0 ? nextValue.length : comma;
    const text = nextValue.slice(segStart, segEnd);
    const separator = text.indexOf(":");
    const typingValue = separator >= 0 && position > segStart + separator;
    const key = typingValue ? contentFilterKey(text.slice(0, separator)) : "";
    if (key === "subject") {
      if (subjectDismissedRef.current !== `${segStart}:${separator}`) openSubjects(nextValue, { start: segStart, end: segEnd });
    } else {
      subjectDismissedRef.current = "";
    }
  };

  const closeSubjects = () => {
    const range = subjectRangeRef.current;
    if (range) subjectDismissedRef.current = `${range.start}:${draft.slice(range.start, range.end).indexOf(":")}`;
    setSubjectOpen(false);
    inputRef.current?.focus();
  };

  const toggleSubject = (subjectId) => setSubjectSelection((current) => {
    const next = new Set(current);
    if (next.has(subjectId)) next.delete(subjectId);
    else next.add(subjectId);
    return next;
  });

  const applySubjects = () => {
    const range = subjectRangeRef.current;
    setSubjectOpen(false);
    subjectDismissedRef.current = range ? `${range.start}:${draft.slice(range.start, range.end).indexOf(":")}` : "";
    if (!range) return;
    const clauses = subjects.filter((subject) => subjectSelection.has(subject.id)).map((subject) => `@subject: ${subject.name.replace(/,/g, " ")}`);
    const prefix = draft.slice(0, range.start);
    const suffix = draft.slice(range.end);
    const next = clauses.length
      ? `${prefix}${clauses.join(", ")}${suffix}`
      : `${prefix}${suffix}`.replace(/,\s*,/g, ", ").replace(/,\s*$/, "").replace(/^\s*,\s*/, "");
    const position = Math.min(next.length, clauses.length ? prefix.length + clauses.join(", ").length : next.length);
    const nextStart = position > 0 ? next.lastIndexOf(",", position - 1) + 1 : 0;
    subjectDismissedRef.current = `${nextStart}:${next.slice(nextStart).indexOf(":")}`;
    setCursor(position);
    setDismissed(true);
    if (next === draft) {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(position, position);
    } else {
      selectionRef.current = { position, dismiss: true };
      commit(next);
    }
  };

  const onKeyDown = (event) => {
    if (event.key === "Escape" && visibleOptions.length) {
      event.preventDefault();
      setDismissed(true);
    } else if (visibleOptions.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setActiveIndex((current) => (current + (event.key === "ArrowDown" ? 1 : -1) + visibleOptions.length) % visibleOptions.length);
    } else if (visibleOptions.length && (event.key === "Enter" || event.key === "Tab")) {
      event.preventDefault();
      visibleOptions[selectedIndex].onSelect();
    }
  };

  const selectionActive = selectionPhase !== "off";
  const selectionAll = selectionPhase === "all";
  const selectionLabel = !selectionActive ? "Select multiple items" : selectionAll ? "Exit multiple selection" : "Select all matching items";

  return <div className='space-y-2'>
    <div className='flex items-stretch gap-2'>
      <div className='relative min-w-0 flex-1'>
        <Input ref={inputRef} style={{ paddingRight: "2.5rem" }} role='combobox' aria-label={label} aria-autocomplete='list' aria-expanded={visibleOptions.length > 0} aria-controls={visibleOptions.length ? listId : undefined} aria-activedescendant={visibleOptions.length ? `${listId}-${selectedIndex}` : undefined} value={draft} onChange={(event) => { updateCursor(event); queueCommit(event.target.value); }} onFocus={(event) => { setFocused(true); updateCursor(event); }} onBlur={() => setFocused(false)} onClick={updateCursor} onSelect={updateCursor} onKeyDown={onKeyDown} placeholder='@status: in progress, @author: a' />
        <button type='button' aria-label='How filters work' title='How filters work' onClick={() => setHelpOpen(true)} className='absolute right-2 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-dr-text-muted transition-colors hover:bg-dr-surface-light hover:text-dr-accent'><ion-icon name='information-circle-outline' className='text-xl' aria-hidden='true' /></button>
        {visibleOptions.length > 0 && <ul id={listId} role='listbox' aria-label={showKeys ? "Available filter keys" : "Suggested filter values"} className='absolute left-0 right-0 top-full mt-1 max-h-60 overflow-y-auto rounded-xl border border-dr-border bg-dr-surface py-1 shadow-lg' style={{ zIndex: getLayerZIndex("overlay") }}>
          {visibleOptions.map((option, index) => <li id={`${listId}-${index}`} key={option.id} role='option' aria-selected={index === selectedIndex} onMouseDown={(event) => event.preventDefault()} onMouseMove={() => setActiveIndex(index)} onClick={option.onSelect} className={`cursor-pointer px-4 py-2 text-sm ${index === selectedIndex || option.selected ? "bg-dr-accent-light text-dr-accent" : "text-dr-text hover:bg-dr-surface-light"}`}>{option.label}</li>)}
        </ul>}
      </div>
      {onCycleSelecting && <button type='button' aria-pressed={selectionActive} aria-label={selectionLabel} title={selectionLabel} onClick={onCycleSelecting} className={`flex w-11 shrink-0 items-center justify-center rounded-xl border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dr-accent ${selectionActive ? "border-dr-accent bg-dr-accent-light text-dr-accent" : "border-dr-border bg-dr-surface text-dr-text-muted hover:border-dr-accent hover:text-dr-accent"}`}><ion-icon name={selectionAll ? "checkmark-done-circle" : selectionActive ? "checkmark-done" : "checkmark-done-outline"} className='text-2xl' aria-hidden='true' /></button>}
    </div>
    <Modal open={subjectOpen} onClose={closeSubjects} title='Filter by subjects'>
      <div className='space-y-3'>
        {subjectSelection.size > 0 && <button type='button' onClick={() => setSubjectSelection(new Set())} className='text-sm font-medium text-dr-accent'>Clear subjects</button>}
        <CategoryTree categories={subjects} selectedIds={subjectSelection} onToggle={toggleSubject} autoFocusSearch stickySearch />
        {!subjects.length && <p className='text-sm text-dr-text-muted'>No subjects available.</p>}
        <div className='flex justify-end gap-2'>
          <Button secondary type='button' onClick={closeSubjects}>Cancel</Button>
          <Button primary type='button' onClick={applySubjects}>Use selected subjects</Button>
        </div>
      </div>
    </Modal>
    {entries.length > 0 && <div className='flex flex-wrap gap-2' aria-label='Active filters'>
      {entries.filter((entry) => entry.value).map((entry) => <span key={entry.index} className='inline-flex items-center gap-1 rounded-full bg-dr-accent-light px-2 py-1 text-xs text-dr-accent'>{entry.text}<button type='button' onClick={() => remove(entry.index)} aria-label={`Remove filter ${entry.text}`} className='flex items-center rounded-full hover:bg-dr-accent/20'><ion-icon name='close-outline' aria-hidden='true' /></button></span>)}
      <button type='button' onClick={() => commit("")} className='text-xs text-dr-accent underline'>Clear all</button>
    </div>}
    {invalidSorts.length > 0 && <p role='status' className='text-xs text-dr-danger'>Use @sort: created asc or @sort: name desc. Sort fields: name, author, created, started, finished, last read.</p>}
    <Modal open={helpOpen} onClose={() => setHelpOpen(false)} title='How filters work'>
      <div className='space-y-3 text-sm text-dr-text'>
        <p>Type comma-separated filters in the search field to narrow the list. Start a filter with <span className='font-semibold'>@</span>; plain text searches titles and authors. For example: <span className='font-semibold'>@status: in progress, @author: a</span>.</p>
        <p><span className='font-semibold'>Available filters:</span> @title, @author, @subject, {shelves.length ? "@shelf, " : ""}@status, @created, @started, @finished{allowSort ? ", @sort" : ""}.</p>
        <p><span className='font-semibold'>Choose values:</span> type <span className='font-semibold'>@</span> then a filter key such as <span className='font-semibold'>@status</span> or <span className='font-semibold'>@shelf</span> and pick a suggestion from the dropdown. For subjects, select one or more in the subject picker.</p>
        {allowSort && <p><span className='font-semibold'>Sorting:</span> use <span className='font-semibold'>@sort: created desc</span> or <span className='font-semibold'>@sort: name asc</span>. Sort fields: name, author, created, started, finished, last read.</p>}
        <p><span className='font-semibold'>Dates:</span> use YYYY, YYYY-MM or YYYY-MM-DD. Older start dates may be unavailable.</p>
      </div>
    </Modal>
  </div>;
}

export function ContentTabs({ label, options, value, onChange }) {
  return <div role='group' aria-label={label} className='flex flex-wrap gap-2'>
    {options.map((option) => {
      const active = value === option.value;
      const color = option.color;
      const style = color ? (active
        ? { backgroundColor: `${color}26`, borderColor: color, color }
        : { backgroundColor: `${color}0d`, borderColor: `${color}66`, color }) : undefined;
      return <button key={option.value} type='button' aria-pressed={active} onClick={() => onChange(option.value)} style={style} className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium ${color ? "" : active ? "border-dr-accent bg-dr-accent-light text-dr-accent" : "border-dr-border text-dr-text-muted hover:border-dr-accent/50"}`}>
        {option.icon && <ion-icon name={option.icon} style={color ? { color } : undefined} aria-hidden='true' />}
        {option.label}
      </button>;
    })}
  </div>;
}