/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { API_LIBRARY } from "@constants";
import { authHeaders } from "@utils";

// Never put credentials in image URLs. Fetch private images with the same bearer
// header as API requests and revoke blob URLs on replacement or unmount.
export function LibraryImage({ id, alt = "Book cover", className = "" }) {
  const [image, setImage] = useState(null);
  useEffect(() => {
    if (!id) { setImage(null); return; }
    const controller = new AbortController();
    let url;
    fetch(`${API_LIBRARY}/images/${id}`, { headers: authHeaders(), signal: controller.signal })
      .then((response) => {
        if (!response.ok || !["image/png", "image/webp"].some((type) => response.headers.get("content-type")?.startsWith(type))) throw new Error("Image unavailable");
        return response.blob();
      })
      .then((blob) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setImage({ id, url });
      })
      .catch(() => { if (!controller.signal.aborted) setImage(null); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [id]);

  return image?.id === id ? (
    <img src={image.url} alt={alt} className={`object-contain ${className}`} />
  ) : (
    <div role='img' aria-label={id ? `${alt} unavailable or loading` : "No book cover"} className={`flex items-center justify-center bg-dr-accent-light text-dr-accent ${className}`}>
      <ion-icon name='book-outline' className='text-4xl' aria-hidden='true' />
    </div>
  );
}