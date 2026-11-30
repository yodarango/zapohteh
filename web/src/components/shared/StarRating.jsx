/* eslint-disable react/prop-types */
import { useId } from "react";

/** Controlled, API-independent rating input/display. Null means not yet rated. */
export function StarRating({ value = null, onChange, readOnly = false, disabled = false, label = "Your rating", className = "" }) {
  const id = useId();
  const displayed = Number.isFinite(value) ? Math.max(0, Math.min(5, value)) : 0;
  const editable = !readOnly && typeof onChange === "function";
  const change = (next) => onChange(Math.round(Math.max(1, Math.min(5, next)) * 10) / 10);
  const summary = value == null ? "Not rated" : `${displayed.toFixed(1)} out of 5 stars`;

  return <div className={`flex flex-wrap items-center gap-2 ${className}`}>
    <span id={`${id}-label`} className='sr-only'>{label}</span>
    <div role={editable ? "slider" : "img"} tabIndex={editable && !disabled ? 0 : undefined}
      aria-labelledby={editable ? `${id}-label` : undefined} aria-label={editable ? undefined : `${label}: ${summary}`}
      aria-valuemin={editable ? 1 : undefined} aria-valuemax={editable ? 5 : undefined}
      aria-valuenow={editable ? displayed || 1 : undefined} aria-valuetext={editable ? summary : undefined}
      aria-disabled={editable ? disabled : undefined}
      title={editable ? "Click to choose a rating; arrow keys adjust by 0.1" : summary}
      onPointerDown={editable ? (event) => {
        if (disabled || event.button !== 0) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        change((event.clientX - bounds.left) / bounds.width * 5);
        event.currentTarget.focus();
      } : undefined}
      onKeyDown={editable ? (event) => {
        if (disabled) return;
        const current = value ?? 1;
        const next = { ArrowRight: current + 0.1, ArrowUp: current + 0.1, ArrowLeft: current - 0.1, ArrowDown: current - 0.1, Home: 1, End: 5 }[event.key];
        if (next !== undefined) { event.preventDefault(); change(next); }
      } : undefined}
      className={`inline-flex shrink-0 rounded-md text-2xl leading-none outline-none focus-visible:ring-2 focus-visible:ring-dr-accent ${editable && !disabled ? "cursor-pointer" : ""} ${disabled ? "opacity-50" : ""}`}>
      {[0, 1, 2, 3, 4].map((index) => {
        const filled = Math.round(Math.max(0, Math.min(1, displayed - index)) * 100);
        return <span key={index} aria-hidden='true' className='relative block h-6 w-6'>
          <ion-icon name='star' className='absolute inset-0 h-full w-full text-dr-border' />
          <ion-icon name='star' className='pointer-events-none absolute inset-0 h-full w-full text-amber-500' style={{ clipPath: `inset(0 ${100 - filled}% 0 0)` }} />
        </span>;
      })}
    </div>
    {editable ? <input id={`${id}-number`} aria-label={`${label} (1.0 to 5.0)`} type='number' min='1' max='5' step='0.1'
      value={value ?? ""} disabled={disabled} placeholder='—'
      onChange={(event) => onChange(event.target.value === "" ? null : event.target.valueAsNumber)}
      className='w-16 rounded-lg border border-dr-border bg-dr-surface px-2 py-1 text-sm tabular-nums text-dr-text outline-none focus:border-dr-accent disabled:opacity-50' /> :
      <span className='text-xs tabular-nums text-dr-text-muted'>{value == null ? "Not rated" : `${displayed.toFixed(1)}/5`}</span>}
  </div>;
}