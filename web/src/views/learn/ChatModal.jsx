/* eslint-disable react/prop-types */
import { createPortal } from "react-dom";
import { getLayerZIndex } from "@constants";
import { useAssistantChat, AssistantChatWindow } from "./AssistantChat";

// Centered assistant modal. Shared by the book page (mobile) and the reading
// mode page so the chat surface is identical regardless of where it is opened.
export function ChatModal({ open, onClose, topic, bookId, layer = "modal" }) {
  const chat = useAssistantChat({ topic, bookId, visible: open });
  if (!open) return null;

  return createPortal(
    <div className='fixed inset-0 flex items-center justify-center p-4' style={{ zIndex: getLayerZIndex(layer) }}>
      <div className='absolute inset-0 bg-black/50' onClick={onClose} aria-hidden='true' />
      <section
        role='dialog'
        aria-modal='true'
        aria-label='Ask about this book'
        className='relative flex h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-dr-border bg-dr-surface text-dr-text shadow-xl'
      >
        <AssistantChatWindow chat={chat} topic={topic} bookId={bookId} onClose={onClose} visible={open} />
      </section>
    </div>,
    document.body,
  );
}
