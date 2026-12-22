/* eslint-disable react/prop-types */
import { cloneElement, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getLayerZIndex } from "@constants";

export const Tooltip = ({ children, label = "More information", hoverTrigger, className = "", interactive = false, align = "start" }) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const tooltipRef = useRef(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const id = useId();

  useLayoutEffect(() => {
    if (!open || align !== "auto") return;
    const place = () => {
      if (!containerRef.current || !tooltipRef.current) return;
      const trigger = containerRef.current.getBoundingClientRect();
      const tip = tooltipRef.current.getBoundingClientRect();
      const left = Math.max(8, Math.min(trigger.left + (trigger.width - tip.width) / 2, window.innerWidth - tip.width - 8));
      const top = trigger.bottom + 8 + tip.height > window.innerHeight ? Math.max(8, trigger.top - tip.height - 8) : trigger.bottom + 8;
      setPosition({ left, top });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, align, children]);

  useEffect(() => {
    if (!open || interactive) return;
    const closeOnOutsideClick = (event) => {
      if (!containerRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open, interactive]);

  if (interactive) {
    return <span role='group' aria-label={label} className={`inline-flex items-center gap-1 rounded-lg border border-dr-border bg-dr-surface p-1 text-dr-text shadow-lg ${className}`}>{children}</span>;
  }

  return (
    <span
      ref={containerRef}
      className={`relative inline-flex items-center ${className}`}
      onPointerEnter={hoverTrigger ? () => setOpen(true) : undefined}
      onPointerLeave={hoverTrigger ? (event) => { if (!event.currentTarget.contains(document.activeElement)) setOpen(false); } : undefined}
      onFocus={hoverTrigger ? () => setOpen(true) : undefined}
      onBlur={hoverTrigger ? (event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); } : undefined}
    >
      {hoverTrigger ? (
        <span className='block min-w-0 truncate' aria-describedby={isValidElement(hoverTrigger) ? undefined : open ? id : undefined}>
          {isValidElement(hoverTrigger) ? cloneElement(hoverTrigger, { "aria-describedby": [hoverTrigger.props["aria-describedby"], open ? id : null].filter(Boolean).join(" ") || undefined }) : hoverTrigger}
        </span>
      ) : (
        <button
          type='button'
          aria-label={label}
          aria-describedby={open ? id : undefined}
          aria-expanded={open}
          onClick={() => setOpen((previous) => !previous)}
          className='inline-flex items-center justify-center text-dr-text-muted hover:text-dr-accent focus-visible:outline-2 focus-visible:outline-dr-accent'
        >
          <ion-icon name='information-circle-outline' className='text-lg' />
        </button>
      )}
      {open && align === "auto" && createPortal(
        <span ref={tooltipRef} id={id} role='tooltip' style={{ ...position, zIndex: getLayerZIndex("overlay") }} className='pointer-events-none fixed w-max max-w-[min(16rem,calc(100vw-1rem))] rounded-lg border border-dr-border bg-dr-surface px-3 py-2 text-left text-sm font-normal text-dr-text shadow-lg [overflow-wrap:anywhere]'>{children}</span>,
        containerRef.current?.closest("dialog[open]") || document.body,
      )}
      {open && align !== "auto" && (
        <span
          id={id}
          role='tooltip'
          style={{ zIndex: getLayerZIndex("overlay") }}
          className={`absolute ${align === "end" ? "right-0" : "left-0"} top-full mt-2 w-64 max-w-[80vw] rounded-lg border border-dr-border bg-dr-surface p-3 text-left text-sm font-normal text-dr-text shadow-lg [overflow-wrap:anywhere] ${hoverTrigger ? "before:absolute before:inset-x-0 before:-top-2 before:h-2 before:content-['']" : ""}`}
        >
          {children}
        </span>
      )}
    </span>
  );
};