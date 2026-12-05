"""Turn a cut-out photo of Matthew's head into one of the pet's face images.

    python3 faces.py PHOTO MOOD

PHOTO: the head cut out on a plain white background (or a PNG with a
transparent background). Writes faces/MOOD.webp: the head shape, trimmed
and shrunk, with a thin dark outline to match the stick figure. Only these
small images go on the site, never the photo itself. Needs numpy and scipy.
"""
import os
import sys

import numpy as np
from PIL import Image, ImageFilter, ImageOps
from scipy import ndimage

OUT_H = 96      # output height in px (drawn about 19 px tall, so sharp up to 5x screens)
OUTLINE = 0.055  # outline width, as a fraction of the head's height
INK = (17, 17, 17)

photo, mood = sys.argv[1], sys.argv[2]
img = ImageOps.exif_transpose(Image.open(photo))
rgb = np.asarray(img.convert("RGB")).astype(np.int16)

if img.mode in ("RGBA", "LA") or "transparency" in img.info:
    fg = np.asarray(img.convert("RGBA"))[..., 3] > 128
else:
    fg = (rgb < 236).any(axis=2)  # anything that isn't the white background

# Keep only the head: cut thin stray strokes loose, take the biggest piece,
# fill its inside (teeth and the whites of the eyes are white too), and
# smooth the edge.
fg = ndimage.binary_opening(fg, iterations=3)
lab, n = ndimage.label(fg)
if n == 0:
    sys.exit("No head found in the photo")
sizes = ndimage.sum(fg, lab, range(1, n + 1))
fg = lab == (1 + int(np.argmax(sizes)))
fg = ndimage.binary_closing(fg, iterations=6)
fg = ndimage.binary_fill_holes(fg)
soft = ndimage.gaussian_filter(fg.astype(np.float32), 3) > 0.5

ys, xs = np.nonzero(soft)
h = ys.max() - ys.min() + 1
pad = int(np.ceil(h * OUTLINE)) + 2
y0, y1, x0, x1 = ys.min() - pad, ys.max() + pad + 1, xs.min() - pad, xs.max() + pad + 1

def crop(a, fill):
    out = np.full((y1 - y0, x1 - x0) + a.shape[2:], fill, a.dtype)
    sy0, sx0 = max(0, y0), max(0, x0)
    sy1, sx1 = min(a.shape[0], y1), min(a.shape[1], x1)
    out[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = a[sy0:sy1, sx0:sx1]
    return out

head = crop(soft, False)
face = crop(rgb.astype(np.uint8), 255)
# Outline: the head grown by a few px, in ink, under the photo
ring = ndimage.distance_transform_edt(~head) <= h * OUTLINE

out = np.zeros(head.shape + (4,), np.uint8)
out[..., :3] = INK
out[ring, 3] = 255
out[head, :3] = face[head]
out[head, 3] = 255

im = Image.fromarray(out)
im = im.filter(ImageFilter.GaussianBlur(0.6))  # soften the stair-steps before shrinking
w = round(im.width * OUT_H / im.height)
im = im.resize((w, OUT_H), Image.LANCZOS)

here = os.path.dirname(os.path.abspath(__file__))
os.makedirs(os.path.join(here, "faces"), exist_ok=True)
path = os.path.join(here, "faces", mood + ".webp")
im.save(path, "WEBP", quality=88, method=6)
print(f"{path}: {im.width}x{im.height}, {os.path.getsize(path)} bytes")
