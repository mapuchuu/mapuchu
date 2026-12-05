"""Turn a cut-out photo of Matthew's head into the pet's face images.

    python3 faces.py PHOTO MOOD

PHOTO: the head cut out on a plain white background (or a PNG with a
transparent background). Writes faces/MOOD@1x.webp ... @3x.webp: the head
shape with a thin dark outline, made at exactly the size it's drawn on
screens of each pixel density (the head is HEAD_PX CSS px tall), so the
browser draws it pixel for pixel instead of shrinking it on the fly. Each
size gets a touch more contrast and colour, and is sharpened at the scale
of its own pixels, since a face this small goes flat and soft otherwise.
Only these small images go on the site, never the photo. Needs numpy, scipy.
"""
import os
import sys

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter, ImageOps
from scipy import ndimage

HEAD_PX = 17             # the face's height in CSS px; with the outline it fills HEAD_R * 2 = 19
DENSITIES = (1, 1.5, 2, 3)
OUTLINE_PX = 1.0         # outline width in CSS px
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
head = ndimage.gaussian_filter(fg.astype(np.float32), 3) > 0.5

ys, xs = np.nonzero(head)
H = ys.max() - ys.min() + 1                  # head height in photo px
ring_w = H * OUTLINE_PX / HEAD_PX            # outline width in photo px
pad = int(np.ceil(ring_w)) + 2
y0, y1, x0, x1 = ys.min() - pad, ys.max() + pad + 1, xs.min() - pad, xs.max() + pad + 1


def crop(a, fill):
    out = np.full((y1 - y0, x1 - x0) + a.shape[2:], fill, a.dtype)
    sy0, sx0 = max(0, y0), max(0, x0)
    sy1, sx1 = min(a.shape[0], y1), min(a.shape[1], x1)
    out[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = a[sy0:sy1, sx0:sx1]
    return out


head = crop(head, False)
face = Image.fromarray(crop(rgb.astype(np.uint8), 255))
ring = ndimage.distance_transform_edt(~head) <= ring_w
outer = head | ring
full_h = head.shape[0]                       # cropped height incl. outline and pad

here = os.path.dirname(os.path.abspath(__file__))
os.makedirs(os.path.join(here, "faces"), exist_ok=True)

for d in DENSITIES:
    # Output height: the whole cropped box, scaled so the head is HEAD_PX * d
    k = HEAD_PX * d / H
    out_h = max(1, round(full_h * k))
    out_w = max(1, round(head.shape[1] * k))
    px = 1 / k                               # one output pixel, in photo px

    # Tune the photo for this size: more contrast and colour, and features
    # sharpened at about the size of one output pixel so they survive. Gentler
    # on the smallest sizes, where a few pixels can't take much of it.
    t = min(1, (d - 0.5) / 1.5)
    f = ImageEnhance.Contrast(face).enhance(1 + 0.12 * t)
    f = ImageEnhance.Color(f).enhance(1 + 0.15 * t)
    f = f.filter(ImageFilter.UnsharpMask(radius=px * 0.9, percent=round(70 * t), threshold=0))

    # Outline under the photo, then shrink with the alpha premultiplied so
    # the edge doesn't pick up a halo
    arr = np.zeros(head.shape + (4,), np.uint8)
    arr[..., :3] = INK
    arr[outer, 3] = 255
    arr[head, :3] = np.asarray(f)[head]
    big = Image.fromarray(arr).convert("RGBa")
    small = big.resize((out_w, out_h), Image.LANCZOS, reducing_gap=3.0).convert("RGBA")
    # A last light sharpen at the final size; LANCZOS leaves it a bit soft
    rgb_s = small.convert("RGB").filter(ImageFilter.UnsharpMask(radius=0.6, percent=round(45 * t), threshold=0))
    small = Image.merge("RGBA", (*rgb_s.split(), small.getchannel("A")))

    name = f"{mood}@{d:g}x.webp"
    small.save(os.path.join(here, "faces", name), "WEBP", lossless=True, method=6)
    print(f"faces/{name}: {out_w}x{out_h}, {os.path.getsize(os.path.join(here, 'faces', name))} bytes")
