/* eslint-disable react/prop-types */
import { Input } from "@ds";

import { parseContentFilters } from "./contentFilterUtils";

export function ContentFilters({ value, onChange, label = "Filter content" }) {
  const entries = parseContentFilters(value);
  const remove = (index) => onChange(entries.filter((entry) => entry.index !== index).map((entry) => entry.text).join(", "));
  return <div className='space-y-2'>
    <Input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} placeholder='status: in progress, author: a' />
    {entries.length > 0 && <div className='flex flex-wrap gap-2' aria-label='Active filters'>
      {entries.filter((entry) => entry.value).map((entry) => <span key={entry.index} className='inline-flex items-center gap-1 rounded-full bg-dr-accent-light px-2 py-1 text-xs text-dr-accent'>{entry.text}<button type='button' onClick={() => remove(entry.index)} aria-label={`Remove filter ${entry.text}`} className='flex items-center rounded-full hover:bg-dr-accent/20'><ion-icon name='close-outline' aria-hidden='true' /></button></span>)}
      <button type='button' onClick={() => onChange("")} className='text-xs text-dr-accent underline'>Clear all</button>
    </div>}
    <p className='text-xs text-dr-text-muted'>Use comma-separated filters: title, author, subject, status, date created, date started, date finished. Dates: YYYY, YYYY-MM or YYYY-MM-DD. Older start dates may be unavailable.</p>
  </div>;
}

export function ContentTabs({ label, options, value, onChange }) {
  return <div role='group' aria-label={label} className='flex flex-wrap gap-2'>
    {options.map((option) => <button key={option.value} type='button' aria-pressed={value === option.value} onClick={() => onChange(option.value)} className={`rounded-xl border px-4 py-2 text-sm font-medium ${value === option.value ? "border-dr-accent bg-dr-accent-light text-dr-accent" : "border-dr-border text-dr-text-muted hover:border-dr-accent/50"}`}>{option.label}</button>)}
  </div>;
}