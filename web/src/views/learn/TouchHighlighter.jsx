/* eslint-disable react/prop-types */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Modal, Tooltip } from "@ds";
import { GardenNoteInput } from "../../components/GardenNoteInput";
import { NotePhotoButton } from "../../components/NotePhotoButton";
import { indexVirtualWords } from "./virtualWords";

function wordAtPoint(index, x, y) {
  const position = document.caretPositionFromPoint?.(x, y);
  const caret = position ? { node: position.offsetNode, offset: position.offset } : (() => {
    const range = document.caretRangeFromPoint?.(x, y);
    return range && { node: range.startContainer, offset: range.startOffset };
  })();
  if (!caret) return -1;
  const direct = index.wordAt(caret.node, caret.offset);
  if (direct >= 0) return direct;
  for (let i = 0; i < index.count; i++) {
    const range = index.rangeFor(i);
    for (const rect of range.getClientRects()) {
      if (x >= rect.left - 3 && x <= rect.right + 3 && y >= rect.top - 3 && y <= rect.bottom + 3) return i;
    }
  }
  return -1;
}

export function TouchHighlighter({ readerRef, active, color, saving, onSave, onCancel }) {
  const [selection, setSelection] = useState(null);
  const [geometry, setGeometry] = useState(null);
  const [message, setMessage] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const drag = useRef(null);
  const pointerDown = useRef(null);
  const selectionRef = useRef(null);
  selectionRef.current = selection;

  useEffect(() => { setSelection(null); setGeometry(null); setMessage(""); setNoteOpen(false); setNote(""); setIsPrivate(false); }, [active, color]);

  const updateGeometry = useCallback(() => {
    const current = selectionRef.current;
    if (!current?.root?.isConnected) { setGeometry(null); return; }
    const index = indexVirtualWords(current.root);
    const first = index.rangeFor(current.start);
    const last = index.rangeFor(current.end);
    if (!first || !last) { setGeometry(null); return; }
    const range = document.createRange();
    range.setStart(first.startContainer, first.startOffset);
    range.setEnd(last.endContainer, last.endOffset);
    const rects = [...range.getClientRects()].filter((rect) => rect.width && rect.height).map((rect) => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height }));
    const startRect = first.getBoundingClientRect();
    const endRect = last.getBoundingClientRect();
    setGeometry({ rects, start: { x: startRect.left, y: startRect.bottom }, end: { x: endRect.right, y: endRect.bottom }, action: { x: Math.max(70, Math.min(window.innerWidth - 70, endRect.right)), y: Math.max(48, endRect.top) } });
  }, []);

  useLayoutEffect(() => { updateGeometry(); }, [selection, updateGeometry]);
  useEffect(() => {
    if (!active) return;
    const reader = readerRef.current;
    const update = () => updateGeometry();
    reader?.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { reader?.removeEventListener("scroll", update); window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
  }, [active, readerRef, updateGeometry]);

  useEffect(() => {
    const reader = readerRef.current;
    if (!active || !reader) return;
    const down = (event) => { if (event.pointerType === "touch") pointerDown.current = { x: event.clientX, y: event.clientY, id: event.pointerId }; };
    const tap = (event) => {
      const start = pointerDown.current;
      pointerDown.current = null;
      if (!start || start.id !== event.pointerId || Math.hypot(start.x - event.clientX, start.y - event.clientY) > 10) return;
      if (selectionRef.current) return;
      if (saving || event.pointerType !== "touch" || event.target.closest("button,a,mark.highlight")) return;
      const root = event.target.closest(".research-content");
      if (!root || !reader.contains(root)) return;
      const index = indexVirtualWords(root);
      const word = wordAtPoint(index, event.clientX, event.clientY);
      if (word < 0) return;
      event.preventDefault();
      window.getSelection()?.removeAllRanges();
      const chapterSection = root.closest("section[data-chapter-index]");
      const pageSection = root.closest("section[data-page-number]");
      setSelection({
        root,
        start: word,
        end: word,
        chapterIndex: chapterSection?.dataset.chapterIndex ?? null,
        pageNumber: pageSection ? Number(pageSection.dataset.pageNumber) : null,
      });
      setMessage("");
    };
    reader.addEventListener("pointerdown", down);
    reader.addEventListener("pointerup", tap);
    return () => { reader.removeEventListener("pointerdown", down); reader.removeEventListener("pointerup", tap); };
  }, [active, readerRef, saving]);

  if (!active) return null;

  const move = (event) => {
    if (!drag.current || saving || !selectionRef.current) return;
    event.preventDefault();
    const current = selectionRef.current;
    const index = indexVirtualWords(current.root);
    const word = wordAtPoint(index, event.clientX, event.clientY);
    if (word < 0) return;
    setSelection((prev) => drag.current === "start" ? { ...prev, start: Math.min(word, prev.end) } : { ...prev, end: Math.max(word, prev.start) });
  };

  const save = async () => {
    if (!selection || saving) return;
    const index = indexVirtualWords(selection.root);
    const first = index.rangeFor(selection.start);
    const last = index.rangeFor(selection.end);
    if (!first || !last) { setMessage("The selection changed. Please select the text again."); return; }
    const range = document.createRange();
    range.setStart(first.startContainer, first.startOffset);
    range.setEnd(last.endContainer, last.endOffset);
    if (selection.root.querySelector("mark.highlight") && [...selection.root.querySelectorAll("mark.highlight")].some((mark) => range.intersectsNode(mark))) {
      setMessage("Selections cannot overlap an existing highlight.");
      return;
    }
    const walker = document.createTreeWalker(selection.root, NodeFilter.SHOW_TEXT);
    let text = "";
    let previousBlock = null;
    let node;
    while ((node = walker.nextNode())) {
      if (!range.intersectsNode(node) || node.parentElement?.closest("button,script,style,[data-virtual-bookmark]")) continue;
      const block = node.parentElement?.closest("p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th");
      if (previousBlock && block !== previousBlock) text += "\n";
      const start = node === range.startContainer ? range.startOffset : 0;
      const end = node === range.endContainer ? range.endOffset : node.length;
      text += node.data.slice(start, end);
      previousBlock = block;
    }
    text = text.trim();
    if (!text) { setMessage("Please select text to highlight."); return; }
    if (await onSave(text, selection.chapterIndex, note.trim(), isPrivate, selection.pageNumber)) { setSelection(null); setGeometry(null); setMessage(""); setNoteOpen(false); setNote(""); setIsPrivate(false); }
    else setMessage("Could not save the highlight. Please try again.");
  };

  return <>
    {!selection && <button type='button' onClick={onCancel} className='fixed bottom-4 left-1/2 z-[var(--layer-drawer)] -translate-x-1/2 text-sm font-semibold text-dr-danger'>Exit highlighter</button>}
    {geometry && <div className='pointer-events-none fixed inset-0 z-[var(--layer-drawer)]' aria-label='Highlight selection'>
      {geometry.rects.map((rect, index) => <div key={index} className='absolute opacity-45' style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height, backgroundColor: color }} />)}
      {[["start", geometry.start], ["end", geometry.end]].map(([end, point]) => <button key={end} type='button' aria-label={`Drag highlight ${end}`} disabled={saving} onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); drag.current = end; }} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} className='pointer-events-auto absolute flex h-10 w-10 touch-none items-center justify-center -translate-x-1/2 -translate-y-1/2' style={{ left: point.x, top: point.y }}><span className='h-4 w-4 rounded-full border-2 border-white bg-dr-accent shadow-md' /></button>)}
      <div className='pointer-events-auto absolute -translate-x-1/2 -translate-y-full' style={{ left: geometry.action.x, top: geometry.action.y - 8 }}>
        <Tooltip interactive label='Highlight actions'>
          <button type='button' onClick={() => { setMessage(""); setNoteOpen(true); }} disabled={saving} aria-label='Add highlight note' className='flex h-9 w-9 items-center justify-center rounded-lg text-xl text-dr-accent'><ion-icon name='pencil-outline' /></button>
          <button type='button' onClick={save} disabled={saving} aria-label={saving ? "Saving highlight" : "Save highlight"} aria-busy={saving} className='flex h-9 w-9 items-center justify-center rounded-lg text-xl text-dr-success'>{saving ? <ion-icon name='sync-outline' className='animate-spin' /> : <ion-icon name='checkmark-outline' />}</button>
          <button type='button' onClick={() => { setSelection(null); setGeometry(null); setMessage(""); setNote(""); }} disabled={saving} aria-label='Cancel highlight' className='flex h-9 w-9 items-center justify-center rounded-lg text-xl text-dr-danger'><ion-icon name='close-outline' /></button>
        </Tooltip>
        {message && <p role='alert' className='mt-1 w-56 rounded-lg bg-dr-surface p-2 text-xs text-dr-danger shadow-lg'>{message}</p>}
      </div>
    </div>}
    <Modal open={noteOpen} onClose={() => { if (!saving) { setNoteOpen(false); setMessage(""); } }} title='Highlight note' closeOnBackdropClick={!saving} showCloseButton={!saving}>
      <div className='flex flex-col gap-4'>
        <div className='flex items-center justify-end'>
          <NotePhotoButton onText={setNote} disabled={saving} label='Add from photo' queueKey='highlight-note-photo' />
        </div>
        <GardenNoteInput value={note} onChange={setNote} aria-label='Highlight note' placeholder='Add a note (optional)...' minHeight={150} maxHeight={400} autoFocus className='w-full resize-y rounded-xl border border-dr-border bg-dr-surface p-3 text-dr-text' />
        {message && <p role='alert' className='text-sm text-dr-danger'>{message}</p>}
        <div className='flex items-center justify-between gap-2'>
          <button
            type='button'
            onClick={() => setIsPrivate((value) => !value)}
            disabled={saving}
            aria-label={isPrivate ? "Make highlight public" : "Make highlight private"}
            aria-pressed={isPrivate}
            title={isPrivate ? "Private" : "Public"}
            className='flex h-9 w-9 items-center justify-center rounded-lg border border-dr-border text-dr-accent disabled:opacity-50'
          >
            <ion-icon name={isPrivate ? "lock-closed-outline" : "lock-open-outline"} className='text-lg' />
          </button>
          <div className='flex gap-2'>
            <Button type='button' secondary disabled={saving} onClick={() => { setNoteOpen(false); setMessage(""); }}>Cancel</Button>
            <Button type='button' primary disabled={saving} onClick={save} aria-busy={saving}>{saving ? <ion-icon name='sync-outline' className='animate-spin text-xl' /> : "Save highlight"}</Button>
          </div>
        </div>
      </div>
    </Modal>
  </>;
}