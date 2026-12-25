const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
// Excerpt image-to-text reading also uses a PNG with a 10 MiB limit. Bounding pixels keeps even
// an incompressible RGBA PNG below that limit.
const MAX_PIXELS = 2_000_000;
const MAX_DIMENSION = 4096;

const checkAborted = (signal) => {
  if (signal?.aborted) throw new DOMException("Image preparation cancelled", "AbortError");
};

async function rejectAnimatedPNG(file, signal) {
  const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (signature.length !== 8 || ![137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => signature[index] === byte)) {
    throw new Error("Choose a valid JPEG or PNG photograph.");
  }
  let offset = 8;
  while (offset + 12 <= file.size) {
    checkAborted(signal);
    const header = await file.slice(offset, offset + 8).arrayBuffer();
    const length = new DataView(header).getUint32(0);
    const type = String.fromCharCode(...new Uint8Array(header, 4, 4));
    if (offset + 12 + length > file.size) throw new Error("Choose a valid JPEG or PNG photograph.");
    if (["acTL", "fcTL", "fdAT"].includes(type)) throw new Error("Choose a non-animated JPEG or PNG photograph.");
    if (type === "IEND") return;
    offset += 12 + length;
  }
  throw new Error("Choose a valid JPEG or PNG photograph.");
}

function loadImage(file, signal) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    const finish = (error) => {
      image.onload = null;
      image.onerror = null;
      signal?.removeEventListener("abort", abort);
      URL.revokeObjectURL(url);
      if (error) reject(error);
      else resolve(image);
    };
    const abort = () => { image.src = ""; finish(new DOMException("Image preparation cancelled", "AbortError")); };
    image.onload = () => finish();
    image.onerror = () => finish(new Error("Could not read this photograph. Choose a valid JPEG or PNG image."));
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    else image.src = url;
  });
}

const encodeJPEG = (canvas, quality) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => blob && blob.type === "image/jpeg" && blob.size ? resolve(blob) : reject(new Error("Your browser could not compress this photo. Try a smaller JPEG or PNG.")), "image/jpeg", quality);
});

// Bound photo dimensions as well as upload size for cover and excerpt use.
export async function prepareBookCover(file, { signal } = {}) {
  if (!file || !["image/jpeg", "image/png"].includes(file.type) || !file.size) {
    throw new Error("Choose a nonempty JPEG or PNG photograph. Export HEIC photographs as JPEG first.");
  }
  checkAborted(signal);
  const image = await loadImage(file, signal);
  checkAborted(signal);
  const width = image.naturalWidth, height = image.naturalHeight;
  if (!width || !height) throw new Error("Could not read this photograph's dimensions.");
  if (file.size <= MAX_UPLOAD_BYTES && width <= MAX_DIMENSION && height <= MAX_DIMENSION && width * height <= MAX_PIXELS) return file;
  if (file.type === "image/png") await rejectAnimatedPNG(file, signal);
  const scale = Math.min(1, MAX_DIMENSION / width, MAX_DIMENSION / height, Math.sqrt(MAX_PIXELS / (width * height)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(width * scale));
  canvas.height = Math.max(1, Math.floor(height * scale));
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your browser could not compress this photo. Try a smaller JPEG or PNG.");
    // JPEG has no alpha channel, so preserve transparent areas against white.
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.88, 0.75, 0.6, 0.4]) {
      checkAborted(signal);
      const blob = await encodeJPEG(canvas, quality);
      checkAborted(signal);
      if (blob.size <= MAX_UPLOAD_BYTES) {
        const name = `${file.name.replace(/\.[^.]+$/, "") || "book-cover"}.jpg`;
        return new File([blob], name, { type: "image/jpeg", lastModified: file.lastModified });
      }
    }
    throw new Error("Could not reduce this photo for upload. Try a smaller JPEG or PNG.");
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}