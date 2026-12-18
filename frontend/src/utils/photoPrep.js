// ============================================================
// Listing photos larger than the upload limit (5 MB) are common: phone
// cameras save 6-15 MB JPEGs. Instead of refusing them, the browser makes a
// smaller JPEG copy (longest side at most 2560px, which is still sharper
// than any listing page shows) before upload. The server limit and its
// checks are unchanged; this only helps a valid photo get under them.
// ============================================================

const MAX_SIDES = [2560, 2048, 1600];
const QUALITY = 0.85;

/** Decodes the photo, honouring the camera's EXIF rotation. */
async function decode(file) {
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(file, { imageOrientation: "from-image" });
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const toBlob = (canvas, quality) =>
  new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));

/**
 * A copy of `file` that fits in `maxBytes`, or null when the browser can't
 * decode or re-encode it (then the caller reports the size limit).
 */
export async function shrinkPhoto(file, maxBytes) {
  let source;
  try {
    source = await decode(file);
  } catch {
    return null;
  }
  const w0 = source.width;
  const h0 = source.height;
  if (!w0 || !h0) return null;
  for (const side of MAX_SIDES) {
    const scale = Math.min(1, side / Math.max(w0, h0));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w0 * scale));
    canvas.height = Math.max(1, Math.round(h0 * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    // JPEG has no transparency: put see-through PNG / WebP areas on white.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const blob = await toBlob(canvas, QUALITY);
    if (blob && blob.size > 0 && blob.size <= maxBytes) {
      const base = (file.name || "photo").replace(/\.[^.]+$/, "") || "photo";
      return new File([blob], `${base}.jpg`, { type: "image/jpeg", lastModified: file.lastModified });
    }
  }
  source.close?.();
  return null;
}
