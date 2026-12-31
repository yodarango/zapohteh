/* eslint-disable react/prop-types */
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { getLayerZIndex } from "@constants";

export function LibraryDialog({ title, children, onClose, busy = false, inline = false, layer = "modal", onSave, saveDisabled = false, saveBusy = false, saveLabel = "Save" }) {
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
      className='m-auto flex max-h-[92vh] w-[min(95vw,56rem)] flex-col overflow-hidden rounded-2xl border border-dr-border bg-dr-surface text-dr-text shadow-xl backdrop:bg-black/50'>
      <header className='flex shrink-0 items-center justify-between gap-4 border-b border-dr-border bg-dr-surface px-5 py-4 sm:px-7'>
        <h2 id='library-dialog-title' className='text-xl font-bold'>{title}</h2>
        <div className='flex shrink-0 items-center gap-1'>
          {onSave && (
            <button type='button' onClick={onSave} disabled={busy || saveDisabled || saveBusy} aria-label={saveLabel} title={saveLabel} className='flex h-9 w-9 items-center justify-center rounded-lg text-dr-success hover:bg-dr-success/10 disabled:opacity-40'>
              <ion-icon name={saveBusy ? 'sync-outline' : 'checkmark'} className={`text-lg ${saveBusy ? 'animate-spin' : ''}`} aria-hidden='true' />
            </button>
          )}
          <button type='button' onClick={onClose} disabled={busy} aria-label={busy ? 'Saving' : 'Close dialog'} className='rounded-lg p-2 hover:bg-dr-surface-light disabled:opacity-40'>
            <ion-icon name={busy ? 'sync-outline' : 'close-outline'} className={`text-lg ${busy ? 'animate-spin' : ''}`} aria-hidden='true' />
          </button>
        </div>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7'>
        {children}
      </div>
    </dialog>, document.body,
  );
}

export const libraryControl = "w-full rounded-xl border border-dr-border bg-dr-surface px-3 py-2.5 text-sm text-dr-text outline-none focus:border-dr-accent focus:ring-2 focus:ring-dr-accent/20 disabled:opacity-50";

export function LibraryField({ label, children, hint }) {
  return <label className='flex flex-col gap-1.5 text-sm font-medium'>{label}{children}{hint && <span className='text-xs font-normal text-dr-text-muted'>{hint}</span>}</label>;
}