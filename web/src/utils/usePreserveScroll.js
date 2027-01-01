import { useLayoutEffect, useRef } from "react";

// Keeps the page from jumping away from the filter input while a content list
// re-renders after a filter change. On small screens the browser can otherwise
// scroll to the bottom of a long list every time results come back, even though
// the user is still typing in the filter input at the top.
//
// `dependency` should be the value whose change causes the list to re-render
// (e.g. the committed filter query, or the fetched list itself). The viewport is
// restored to where the user was before that change, after the browser paints.
export function usePreserveScroll(dependency) {
  const position = useRef(typeof window === "undefined" ? 0 : window.scrollY);
  const first = useRef(true);

  useLayoutEffect(() => {
    const track = () => {
      position.current = window.scrollY;
    };
    track();
    window.addEventListener("scroll", track, { passive: true });
    window.addEventListener("resize", track, { passive: true });
    return () => {
      window.removeEventListener("scroll", track);
      window.removeEventListener("resize", track);
    };
  }, []);

  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      position.current = window.scrollY;
      return;
    }
    const target = position.current;
    // Restore after the browser has painted the new list (and any scroll
    // anchoring has settled) so the correction is not overwritten. Only act when
    // the viewport actually moved, so normal scrolling is never interrupted.
    const frame = requestAnimationFrame(() => {
      if (Math.abs(window.scrollY - target) > 1) window.scrollTo(0, target);
    });
    return () => cancelAnimationFrame(frame);
  }, [dependency]);
}
