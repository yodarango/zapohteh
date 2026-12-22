/* eslint-disable react/prop-types */
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { getLayerZIndex } from "@constants";

export function LibraryDialog({ title, children, onClose, busy = false, inline = false, layer = "modal" }) {
  const dialog = useRef(null);
  useEffect(() => {
    if (inline) return;
    const element = dialog.current;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element.showModal();
    return () => { element.close(); document.body.style.overflow = overflow; };
  }, [inline]);

  if (inline) return <div>{children}</div>;

  return createPortal(
    <dialog ref={dialog} aria-labelledby='library-dialog-title' onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      style={{ zIndex: getLayerZIndex(layer) }}
      className='m-auto max-h-[92vh] w-[min(95vw,56rem)] overflow-y-auto rounded-2xl border border-dr-border bg-dr-surface p-5 text-dr-text shadow-xl backdrop:bg-black/50 sm:p-7'>
      <header className='mb-5 flex items-center justify-between gap-4'>
        <h2 id='library-dialog-title' className='text-xl font-bold'>{title}</h2>
        <button type='button' onClick={onClose} disabled={busy} aria-label='Close dialog' className='rounded-lg p-2 hover:bg-dr-surface-light disabled:opacity-40'>
          <ion-icon name='close-outline' className='text-xl' aria-hidden='true' />
        </button>
      </header>
      {children}
    </dialog>, document.body,
  );
}

export const libraryControl = "w-full rounded-xl border border-dr-border bg-dr-surface px-3 py-2.5 text-sm text-dr-text outline-none focus:border-dr-accent focus:ring-2 focus:ring-dr-accent/20 disabled:opacity-50";

export function LibraryField({ label, children, hint }) {
  return <label className='flex flex-col gap-1.5 text-sm font-medium'>{label}{children}{hint && <span className='text-xs font-normal text-dr-text-muted'>{hint}</span>}</label>;
}