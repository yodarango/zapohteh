/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import {
  cachedLibraryImage,
  hideLibraryImage,
  loadLibraryImage,
  releaseLibraryImage,
  showLibraryImage,
  wantLibraryImage,
} from "@utils";

// Private covers are downloaded with the bearer header and shown through blob
// URLs. The cache module deduplicates, persists and limits those downloads; this
// component only asks for the cover when it approaches the viewport.
export function LibraryImage({ id, alt = "Book cover", className = "" }) {
  const [source, setSource] = useState(() => (id && cachedLibraryImage(id)) || null);
  const holder = useRef(null);

  useEffect(() => {
    if (!source) return undefined;
    showLibraryImage(source);
    return () => hideLibraryImage(source);
  }, [source]);

  useEffect(() => {
    if (!id) {
      setSource(null);
      return undefined;
    }
    const known = cachedLibraryImage(id);
    if (known) {
      setSource(known);
      return undefined;
    }
    let current = true;
    let started = false;
    let observer;
    const start = () => {
      started = true;
      wantLibraryImage(id);
      loadLibraryImage(id).then(
        (url) => { if (current) setSource(url); },
        () => { if (current) setSource(null); },
      );
    };
    setSource(null);
    const node = holder.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      start();
    } else {
      observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        start();
      }, { rootMargin: "400px" });
      observer.observe(node);
    }
    return () => { current = false; observer?.disconnect(); if (started) releaseLibraryImage(id); };
  }, [id]);

  return source ? (
    <img src={source} alt={alt} className={`object-contain ${className}`} />
  ) : (
    <div ref={holder} role='img' aria-label={id ? `${alt} unavailable or loading` : "No book cover"} className={`flex items-center justify-center bg-dr-accent-light text-dr-accent ${className}`}>
      <ion-icon name='book-outline' className='text-4xl' aria-hidden='true' />
    </div>
  );
}