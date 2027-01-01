import { createPortal } from "react-dom";
import React from "react";
import { getLayerZIndex } from "@constants";

export const Modal = ({
  closeOnBackdropClick = true,
  contentContainerStyle = {},
  showCloseButton = true,
  showWaves = true,
  height = "auto",
  busy = false,
  // eslint-disable-next-line react/prop-types
  layer = "modal",
  children,
  onClose,
  title,
  open,
  ...rest
}) => {
  if (!open) return null;

  const zIndex = getLayerZIndex(layer);

  const handleBackdropClick = (e) => {
    if (busy) {
      e.stopPropagation();
      return;
    }
    if (closeOnBackdropClick && onClose) {
      e.stopPropagation();
      onClose(e);
    } else {
      e.stopPropagation();
    }
  };

  // handle the click on the content propagation unless it is the close button or the closeOnBackdropClick is true
  const handleContentClick = (e) => {
    if (e.target.closest("[data-modal-close]")) {
      if (!busy) onClose();
    } else {
      e.stopPropagation();
    }
  };

  const modalContent = (
    <div
      className='fixed inset-0 flex items-center justify-center'
      style={{ zIndex }}
      {...rest}
    >
      <div
        className='fixed inset-0 bg-dr-accent/40'
        onClick={handleBackdropClick}
        style={{ zIndex: 0 }}
      ></div>
      <div
        className='relative w-[90vw] max-w-[60rem] max-h-[90dvh] overflow-hidden rounded-2xl bg-dr-surface p-6'
        onClick={handleContentClick}
        style={{
          zIndex: 1,
          height,
        }}
      >
        {showCloseButton && (
          <button
            data-modal-close
            disabled={busy}
            aria-label={busy ? 'Saving' : 'Close'}
            className='absolute right-4 top-4 z-30 bg-transparent border-none cursor-pointer text-2xl text-dr-text disabled:cursor-not-allowed disabled:opacity-50'
            onClick={onClose}
          >
            <ion-icon name={busy ? 'sync-outline' : 'close-outline'} className={busy ? 'animate-spin' : ''} />
          </button>
        )}
        <h4 className='mb-6 px-4 text-center text-xl font-bold'>{title}</h4>
        <div
          className='w-full max-h-[calc(90dvh-10rem)] overflow-y-auto'
          style={{ ...contentContainerStyle }}
        >
          {children}
        </div>
      </div>
    </div>
  );

  // Create portal to render modal at the end of document body
  return createPortal(modalContent, document.body);
};
