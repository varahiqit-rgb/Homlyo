"""Responsive, modern-format variants of listing photos.

For every uploaded listing image we write resized AVIF and WebP copies next
to the original:

    properties/2026/11/<random>.jpg               (original, unchanged)
    properties/2026/11/<random>__w400.webp
    properties/2026/11/<random>__w400.avif
    properties/2026/11/<random>__w800.webp ...

and record them on ``Property.image_variants``::

    {"width": 3000, "height": 2000,
     "webp": [{"w": 400, "path": "..."}, ...],
     "avif": [{"w": 400, "path": "..."}, ...]}

The frontend serves them through <picture>/srcset so a phone downloads a
~30 KB AVIF instead of a multi-megabyte camera JPEG, and width/height let the
browser reserve space (no layout shift). Variants are re-encoded from pixels
only, so camera EXIF metadata (including GPS location) is not copied into
them. Generation is best effort: a failure is logged and the listing simply
falls back to the original image.
"""

import io
import logging
import os

from django.core.files.base import ContentFile

logger = logging.getLogger("homlyo")

VARIANT_WIDTHS = (400, 800, 1200)
# AVIF is much slower to encode; the 1200px rendition is WebP-only.
AVIF_MAX_WIDTH = 800
WEBP_QUALITY = 78
AVIF_QUALITY = 55

# Decompression-bomb guard for uploads (Pillow default is ~89 MP).
MAX_PIXELS = 40_000_000


def _avif_supported():
    try:
        from PIL import features

        return bool(features.check("avif"))
    except Exception:  # pragma: no cover
        return False


def generate_variants(field_file):
    """Create the variants for ``field_file`` (a FieldFile); return the dict
    to store in ``image_variants`` ({} on failure)."""
    if not field_file or not field_file.name:
        return {}
    try:
        from PIL import Image, ImageOps

        storage = field_file.storage
        with storage.open(field_file.name, "rb") as fh:
            img = Image.open(fh)
            if img.width * img.height > MAX_PIXELS:
                logger.warning("image %s too large for variants", field_file.name)
                return {}
            img = ImageOps.exif_transpose(img)
            has_alpha = img.mode in ("RGBA", "LA") or "transparency" in img.info
            img = img.convert("RGBA" if has_alpha else "RGB")
            img.load()

        width, height = img.size
        base, _ = os.path.splitext(field_file.name)
        result = {"width": width, "height": height, "webp": [], "avif": []}
        avif_ok = _avif_supported()

        # Never upscale: widths above the original collapse to the original.
        widths = sorted({min(w, width) for w in VARIANT_WIDTHS})
        for w in widths:
            h = max(1, round(height * w / width))
            frame = img if w == width else img.resize((w, h), Image.LANCZOS)
            formats = [("webp", {"quality": WEBP_QUALITY, "method": 4})]
            if avif_ok and w <= AVIF_MAX_WIDTH:
                formats.append(("avif", {"quality": AVIF_QUALITY, "speed": 8}))
            for fmt, opts in formats:
                buf = io.BytesIO()
                frame.save(buf, format=fmt.upper(), **opts)
                name = f"{base}__w{w}.{fmt}"
                if storage.exists(name):
                    storage.delete(name)
                saved = storage.save(name, ContentFile(buf.getvalue()))
                result[fmt].append({"w": w, "path": saved})
        return result
    except Exception:
        logger.exception("failed to build image variants for %s", getattr(field_file, "name", ""))
        return {}


def delete_variants(storage, variants):
    for fmt in ("webp", "avif"):
        for entry in (variants or {}).get(fmt, []) or []:
            path = entry.get("path")
            try:
                if path and storage.exists(path):
                    storage.delete(path)
            except Exception:  # pragma: no cover
                logger.exception("failed to delete image variant %s", path)


def srcset(variants, fmt, build_url):
    entries = (variants or {}).get(fmt) or []
    return ", ".join(f"{build_url(e['path'])} {e['w']}w" for e in entries if e.get("path"))
