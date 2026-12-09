import { useRef, useState } from "react";
/* eslint-disable react/prop-types */
import "./Magnify.css";

/* *************************************************************************************************
 * In-house image zoom for the DS. Click the image (or the + / − buttons) to zoom
 * in and out; while zoomed, moving the pointer pans by following the cursor and
 * dragging also pans. Esc leaves the zoom. Zoom is rounded to half steps.
 * *************************************************************************************************
 */
const MIN_ZOOM = 1;
const MAX_ZOOM = 6;
const ZOOM_STEP = 0.5;

const clampZoom = (value) =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value / ZOOM_STEP) * ZOOM_STEP));

export const Magnify = ({ src, alt = "", className = "" }) => {
  const [zoom, setZoom] = useState(MIN_ZOOM);
  // transform-origin in % so the zoom follows the cursor; drag pans by offset
  const [origin, setOrigin] = useState({ x: 50, y: 50 });
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef(null);
  const dragMovedRef = useRef(false);

  const zoomed = zoom > MIN_ZOOM;

  const applyZoom = (next) => {
    const clamped = clampZoom(next);
    setZoom(clamped);
    if (clamped === MIN_ZOOM) setPan({ x: 0, y: 0 });
  };

  const originFromEvent = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setOrigin({
      x: ((e.clientX - rect.left) / rect.width) * 100,
      y: ((e.clientY - rect.top) / rect.height) * 100,
    });
  };

  const handleClick = (e) => {
    // a drag that moved is not a click
    if (dragMovedRef.current) return;
    originFromEvent(e);
    applyZoom(zoomed ? MIN_ZOOM : zoom + 1);
  };

  const handlePointerDown = (e) => {
    if (!zoomed) return;
    dragRef.current = { x: e.clientX, y: e.clientY, pan };
  };

  const handlePointerMove = (e) => {
    if (!zoomed) {
      originFromEvent(e);
      return;
    }
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) dragMovedRef.current = true;
    setPan({ x: drag.pan.x + dx, y: drag.pan.y + dy });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
    // reset after the click event has had the chance to read it
    setTimeout(() => (dragMovedRef.current = false), 0);
  };

  const handleKeyDown = (e) => {
    if (e.key === "Escape") applyZoom(MIN_ZOOM);
    if (e.key === "+" || e.key === "1") applyZoom(zoom + ZOOM_STEP);
    if (e.key === "-" || e.key === "2") applyZoom(zoom - ZOOM_STEP);
  };

  return (
    <div
      className={`ds-magnify ${zoomed ? "ds-magnify--zoomed" : ""} ${className}`}
      tabIndex={0}
      role='group'
      aria-label={`Image zoom: ${alt}${zoomed ? " (zoomed — Esc to exit)" : ""}`}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <div className='ds-magnify__frame' onClick={handleClick}>
        <img
          src={src}
          alt={alt}
          draggable={false}
          className='ds-magnify__image'
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: `${origin.x}% ${origin.y}%`,
            cursor: zoomed ? (dragRef.current ? "grabbing" : "grab") : "zoom-in",
          }}
        />
      </div>

      <div className='ds-magnify__controls'>
        <button
          type='button'
          title='Zoom out'
          aria-label='Zoom out'
          disabled={zoom <= MIN_ZOOM}
          onClick={(e) => {
            e.stopPropagation();
            applyZoom(zoom - ZOOM_STEP);
          }}
        >
          <ion-icon name='remove-outline' aria-hidden='true' />
        </button>
        <span className='ds-magnify__level'>{Math.round(zoom * 100)}%</span>
        <button
          type='button'
          title='Zoom in'
          aria-label='Zoom in'
          disabled={zoom >= MAX_ZOOM}
          onClick={(e) => {
            e.stopPropagation();
            applyZoom(zoom + ZOOM_STEP);
          }}
        >
          <ion-icon name='add-outline' aria-hidden='true' />
        </button>
      </div>
    </div>
  );
};

export default Magnify;
