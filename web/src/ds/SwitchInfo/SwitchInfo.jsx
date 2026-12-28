/* eslint-disable react/prop-types */
import { useState } from "react";
import { Modal } from "@ds/Modal/Modal";

// Pairs a Switch with an information icon. Clicking the icon opens a centered
// modal describing what the switch does. Wrap an existing <Switch> as children
// and provide a short title plus the full description.
export const SwitchInfo = ({ children, title, description, label, layer = "modal", className = "" }) => {
  const [open, setOpen] = useState(false);
  const accessibleLabel = label || title || "More information";

  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      {children}
      <button
        type='button'
        aria-label={accessibleLabel}
        title={accessibleLabel}
        onClick={() => setOpen(true)}
        className='inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-dr-text-muted transition-colors hover:bg-dr-accent-light hover:text-dr-accent focus-visible:outline-2 focus-visible:outline-dr-accent'
      >
        <ion-icon name='information-circle-outline' className='text-lg' aria-hidden='true' />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} layer={layer}>
        <p className='text-sm leading-6 text-dr-text'>{description}</p>
      </Modal>
    </span>
  );
};
