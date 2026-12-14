/* eslint-disable react/prop-types */
import { useEffect, useRef } from "react";

export function SubjectTagMarquee({ subjects, className = "" }) {
  const viewport = useRef(null);
  const firstCopy = useRef(null);
  const interaction = useRef({ hovering: false, focused: false, dragging: false, resumeAt: 0 });
  const drag = useRef(null);
  const items = subjects?.length ? subjects : [{ id: "general", name: "General", color: "#e5e7eb" }];

  useEffect(() => {
    const node = viewport.current;
    const copy = firstCopy.current;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame;
    let lastTime = 0;
    let remainder = 0;
    let visible = true;
    let width = 0;
    const measure = () => {
      width = copy.offsetWidth;
      if (width) node.scrollLeft = width;
    };
    const resize = new ResizeObserver(measure);
    resize.observe(node);
    resize.observe(copy);
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    observer.observe(node);
    const tick = (time) => {
      const state = interaction.current;
      if (lastTime && visible && !document.hidden && !motion.matches && !state.hovering && !state.focused && !state.dragging && time >= state.resumeAt && width) {
        remainder += Math.min(time - lastTime, 100) * 0.015;
        const step = Math.floor(remainder);
        if (step) {
          remainder -= step;
          node.scrollLeft += step;
        }
      }
      lastTime = time;
      frame = requestAnimationFrame(tick);
    };
    measure();
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); resize.disconnect(); observer.disconnect(); };
  }, []);

  const pause = () => { interaction.current.resumeAt = performance.now() + 2000; };
  const wrap = (event) => {
    const node = event.currentTarget;
    const width = firstCopy.current?.offsetWidth || 0;
    if (width && node.scrollLeft >= width * 2) node.scrollLeft -= width;
    else if (width && node.scrollLeft < width) node.scrollLeft += width;
  };
  return <div
    ref={viewport}
    role='region'
    aria-label='Subjects'
    tabIndex={0}
    className={`subject-tag-marquee ${className}`}
    onScroll={wrap}
    onMouseEnter={() => { interaction.current.hovering = true; }}
    onMouseLeave={() => { interaction.current.hovering = false; }}
    onFocus={() => { interaction.current.focused = true; }}
    onBlur={() => { interaction.current.focused = false; pause(); }}
    onWheel={pause}
    onKeyDown={pause}
    onPointerDown={(event) => {
      pause();
      interaction.current.dragging = true;
      if (event.pointerType !== "mouse" || event.button !== 0) return;
      drag.current = { x: event.clientX, scrollLeft: event.currentTarget.scrollLeft };
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={(event) => {
      if (!drag.current) return;
      event.currentTarget.scrollLeft = drag.current.scrollLeft + drag.current.x - event.clientX;
      drag.current = { x: event.clientX, scrollLeft: event.currentTarget.scrollLeft };
    }}
    onPointerUp={() => { drag.current = null; interaction.current.dragging = false; pause(); }}
    onPointerCancel={() => { drag.current = null; interaction.current.dragging = false; pause(); }}
    onLostPointerCapture={() => { drag.current = null; interaction.current.dragging = false; pause(); }}
  >
    {[0, 1, 2].map((copy) => <div key={copy} ref={copy === 0 ? firstCopy : undefined} aria-hidden={copy !== 1 ? true : undefined} className='subject-tag-marquee-copy'>
      {items.map((subject) => <span key={subject.id} className='inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap'><span className='h-2.5 w-2.5 shrink-0 rounded-full' style={{ backgroundColor: subject.color }} /><span>{subject.name}</span></span>)}
    </div>)}
  </div>;
}