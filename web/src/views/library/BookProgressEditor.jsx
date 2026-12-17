/* eslint-disable react/prop-types */
import { useRef } from "react";

export function BookProgressEditor({ currentPage, totalPages, onChange }) {
  const track = useRef(null);
  const total = Number(totalPages) > 0 ? Number(totalPages) : 800;
  const current = Math.max(0, Math.min(total, Number(currentPage) || 0));
  const percent = (current / total) * 100;

  const update = (page) => {
    const next = Math.max(0, Math.min(total, Math.round(page)));
    if (next === current && Number(totalPages) > 0) return;
    onChange({ currentPage: next, ...(Number(totalPages) > 0 ? {} : { totalPages: total }) });
  };
  const updateFromPointer = (event) => {
    const bounds = track.current.getBoundingClientRect();
    if (bounds.width) update(((event.clientX - bounds.left) / bounds.width) * total);
  };

  return <div className='mt-2 flex w-full max-w-md items-center gap-4'>
    <div
      ref={track}
      role='slider'
      tabIndex={0}
      aria-label='Reading progress'
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={current}
      aria-valuetext={`${current} of ${total} pages read`}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        updateFromPointer(event);
      }}
      onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) updateFromPointer(event); }}
      onKeyDown={(event) => {
        const next = { ArrowRight: current + 1, ArrowUp: current + 1, ArrowLeft: current - 1, ArrowDown: current - 1, PageUp: current + 10, PageDown: current - 10, Home: 0, End: total }[event.key];
        if (next !== undefined) { event.preventDefault(); update(next); }
      }}
      className='relative flex h-8 min-w-0 flex-1 touch-none cursor-pointer items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-dr-accent focus-visible:ring-offset-2'
    >
      <span aria-hidden='true' className='absolute inset-x-0 h-2 rounded-full bg-dr-border' />
      <span aria-hidden='true' className='absolute left-0 h-2 rounded-full bg-dr-accent' style={{ width: `${percent}%` }} />
      <span aria-hidden='true' className='absolute h-4 w-4 -translate-x-1/2 rounded-full border-2 border-dr-accent bg-dr-surface shadow-sm' style={{ left: `${percent}%` }} />
    </div>
    <span className='shrink-0 text-sm tabular-nums text-dr-text-muted'>{current}/{total}</span>
  </div>;
}