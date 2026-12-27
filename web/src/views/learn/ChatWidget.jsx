/* eslint-disable react/prop-types */
import { useState, useEffect } from "react";
import { Portal } from "@ds";
import { useAssistantChat, AssistantChatWindow } from "./AssistantChat";
import { ChatModal } from "./ChatModal";

const MIN_W = 300;
const MIN_H = 360;
const STORAGE_KEY = "chatWidgetSize";

// Floating assistant: a bubble anchored to a bottom corner that opens a
// resizable chat window. Rendered through a Portal so it is never clipped by
// parent overflow and always floats above the page content. On small screens the
// book assistant (modalOnMobile) opens a centered modal instead.
export const ChatWidget = ({ topic, bookId, modalOnMobile = false, hidden = false }) => {
  const [isSmall, setIsSmall] = useState(() => window.matchMedia("(max-width: 799px)").matches);
  const [open, setOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const [size, setSize] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (saved && saved.width && saved.height) return saved;
    } catch {
      // ignore malformed stored size
    }
    return { width: 380, height: 520 };
  });

  const chat = useAssistantChat({ topic, bookId, visible: (!modalOnMobile || !isSmall) ? open : false });

  useEffect(() => {
    const media = window.matchMedia("(max-width: 799px)");
    const change = (event) => setIsSmall(event.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(size));
  }, [size]);

  if (hidden) return null;

  // The handle is opposite the anchor, so dragging outward grows the window.
  const startResize = (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = size.width;
    const startH = size.height;

    const onMove = (ev) => {
      const maxW = Math.min(window.innerWidth - 48, 720);
      const maxH = window.innerHeight - 120;
      const nextW = Math.max(
        MIN_W,
        Math.min(maxW, startW + (bookId ? ev.clientX - startX : startX - ev.clientX)),
      );
      const nextH = Math.max(
        MIN_H,
        Math.min(maxH, startH + (startY - ev.clientY)),
      );
      setSize({ width: nextW, height: nextH });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const bubble = (
    <button
      type='button'
      onClick={() => { setHasOpened(true); setOpen(true); }}
      className={`fixed bottom-6 ${bookId ? "left-6" : "right-6"} z-[var(--layer-drawer)] flex h-14 w-14 items-center justify-center rounded-full bg-dr-accent text-white shadow-lg transition-transform hover:scale-105`}
      aria-label='Open assistant'
    >
      <ion-icon name='chatbubble-ellipses-outline' className='text-2xl'></ion-icon>
    </button>
  );

  if (modalOnMobile && isSmall) {
    return (
      <>
        {!open && <Portal>{bubble}</Portal>}
        <ChatModal open={open} onClose={() => setOpen(false)} topic={topic} bookId={bookId} />
      </>
    );
  }

  return (
    <Portal>
      {hasOpened && (
        <div
          className={`fixed bottom-6 ${bookId ? "left-6" : "right-6"} z-[var(--layer-drawer)] flex-col overflow-hidden rounded-2xl border border-dr-border bg-dr-surface shadow-2xl ${open ? "flex" : "hidden"}`}
          style={{ width: size.width, height: size.height }}
        >
          {/* Resize handle */}
          <div
            onPointerDown={startResize}
            className={`absolute top-0 z-10 h-5 w-5 ${bookId ? "right-0 cursor-nesw-resize" : "left-0 cursor-nwse-resize"}`}
            aria-label='Resize chat window'
          >
            <span className={`pointer-events-none absolute top-1.5 h-2 w-2 border-t-2 border-dr-text-muted ${bookId ? "right-1.5 border-r-2" : "left-1.5 border-l-2"}`} />
          </div>

          <AssistantChatWindow chat={chat} topic={topic} bookId={bookId} onClose={() => setOpen(false)} visible={open} />
        </div>
      )}
      {!open && bubble}
    </Portal>
  );
};
