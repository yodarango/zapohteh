/* eslint-disable react/prop-types */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Portal } from "@ds";
import { getLayerZIndex } from "@constants";
import { CategoryTree } from "./CategoryTree";

export function SubjectFilter({ subjects, selectedIds, onChange, multiple = true, className = "", icon = false, modalOnMobile = false, modalLayer = "modal" }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0, width: 0, maxHeight: 0, flip: false });
  const [isSmall, setIsSmall] = useState(() => window.matchMedia("(max-width: 799px)").matches);
  const trigger = useRef(null);
  const popup = useRef(null);
  const id = useId();
  const selected = selectedIds instanceof Set ? selectedIds : new Set(selectedIds);
  const selectedSubject = selected.size === 1 ? subjects.find((subject) => selected.has(subject.id)) : null;
  const label = selected.size > 1 ? `Subjects (${selected.size})` : selected.size === 1 ? `Subjects: ${selectedSubject?.name || "Selected subject"}` : "Subjects";
  const modal = modalOnMobile && isSmall;

  useEffect(() => {
    const media = window.matchMedia("(max-width: 799px)");
    const change = (event) => setIsSmall(event.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);

  const updatePosition = useCallback(() => {
    if (!trigger.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 12;
    const above = rect.top - 8;
    const flip = below < 300 && above > below;
    const width = Math.min(Math.max(rect.width, 320), Math.max(0, window.innerWidth - 16));
    setPosition({ top: flip ? rect.top - 4 : rect.bottom + 4, left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), width, maxHeight: Math.max(0, Math.min(400, flip ? above : below)), flip });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onOutside = (event) => { if (!trigger.current?.contains(event.target) && !popup.current?.contains(event.target)) setOpen(false); };
    const onKeyDown = (event) => { if (event.key === "Escape") { event.preventDefault(); setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("focusin", onOutside);
    document.addEventListener("keydown", onKeyDown);
    if (modal) {
      return () => { document.removeEventListener("mousedown", onOutside); document.removeEventListener("focusin", onOutside); document.removeEventListener("keydown", onKeyDown); };
    }
    updatePosition();
    const onScroll = (event) => { if (!popup.current?.contains(event.target)) updatePosition(); };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", updatePosition);
    return () => { window.removeEventListener("scroll", onScroll, true); window.removeEventListener("resize", updatePosition); document.removeEventListener("mousedown", onOutside); document.removeEventListener("focusin", onOutside); document.removeEventListener("keydown", onKeyDown); };
  }, [open, modal, updatePosition]);

  const toggle = (subjectId) => {
    const next = multiple ? new Set(selected) : new Set();
    if (!selected.has(subjectId)) next.add(subjectId);
    else if (multiple) next.delete(subjectId);
    onChange(next);
    if (!multiple) { setOpen(false); trigger.current?.focus(); }
  };

  const close = () => { setOpen(false); trigger.current?.focus(); };

  const content = <>
    {selected.size > 0 && <button type='button' onClick={() => onChange(new Set())} className='mb-3 text-sm font-medium text-dr-accent'>Clear subjects</button>}
    <CategoryTree categories={subjects} selectedIds={selected} onToggle={toggle} autoFocusSearch stickySearch />
    {!subjects.length && <p className='mt-2 text-sm text-dr-text-muted'>No subjects available.</p>}
  </>;

  return <div className={className}>
    {modal && icon ? (
      <button ref={trigger} type='button' aria-label={`Filter by subjects. ${label}`} title={label} aria-haspopup='dialog' aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((value) => !value)} className='inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-dr-border bg-dr-surface px-3 text-sm font-medium text-dr-text transition-colors hover:border-dr-accent hover:text-dr-accent disabled:opacity-40'>
        <ion-icon name='pricetag-outline' className='text-base' aria-hidden='true' />
        <span className='max-w-[9rem] truncate'>{selected.size > 0 ? `${selected.size} subject${selected.size === 1 ? "" : "s"}` : "Subjects"}</span>
        <ion-icon name='chevron-down-outline' className='text-base text-dr-text-muted' aria-hidden='true' />
      </button>
    ) : icon ? (
      <button ref={trigger} type='button' aria-label={`Filter by subjects. ${label}`} title={label} aria-haspopup='dialog' aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => { if (!open) updatePosition(); setOpen((value) => !value); }} className='inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-dr-text-muted hover:bg-dr-surface-light hover:text-dr-text disabled:opacity-40'>
        <ion-icon name='pricetag-outline' className='text-xl' aria-hidden='true' />
      </button>
    ) : (
      <button ref={trigger} type='button' aria-label={`Filter by subjects. ${label}`} aria-haspopup='dialog' aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => { if (!open) updatePosition(); setOpen((value) => !value); }} className='flex w-full items-center justify-between rounded-xl border border-dr-border bg-dr-surface px-4 py-3 text-left text-sm text-dr-text outline-none transition-colors focus:border-dr-accent focus:ring-2 focus:ring-dr-accent/25'>
        <span className='truncate'>{label}</span><ion-icon name='chevron-down-outline' aria-hidden='true' className={`ml-2 shrink-0 text-dr-text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
    )}
    {open && (modal ? (
      <Portal>
        <div className='fixed inset-0 flex justify-center overflow-y-auto bg-dr-accent/40 p-4' style={{ zIndex: getLayerZIndex(modalLayer) }} onClick={close}>
          <div id={id} ref={popup} role='dialog' aria-modal='true' aria-label='Filter by subjects' className='my-8 h-fit w-full max-w-md rounded-2xl border border-dr-border bg-dr-surface p-6 shadow-lg' onClick={(event) => event.stopPropagation()}>
            <div className='mb-4 flex items-center justify-between gap-3'>
              <h3 className='text-lg font-bold text-dr-text'>Subjects</h3>
              <button type='button' onClick={close} aria-label='Close' className='flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-dr-text-muted transition-colors hover:bg-dr-surface-light hover:text-dr-text'>
                <ion-icon name='close-outline' className='text-xl' aria-hidden='true' />
              </button>
            </div>
            {content}
          </div>
        </div>
      </Portal>
    ) : (
      <Portal><div id={id} ref={popup} role='dialog' aria-label='Filter by subjects' className='fixed overflow-y-auto rounded-xl border border-dr-border bg-dr-surface p-3 shadow-lg' style={{ zIndex: getLayerZIndex("overlay"), top: position.top, left: position.left, width: position.width, maxHeight: position.maxHeight, transform: position.flip ? "translateY(-100%)" : undefined }}>
        {content}
      </div></Portal>
    ))}
  </div>;
}