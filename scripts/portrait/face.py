"""Build the hero portrait map (public/images/face.png) from a photo.

Run from the repo root. The photo and the intermediate files stay in scripts/portrait/work/,
which is git-ignored; only the final 2-3 KB map is published.

  mkdir -p scripts/portrait/work
  swift scripts/portrait/cutout.swift <photo> scripts/portrait/work/cutout.png      # on-device background removal
  swift scripts/portrait/landmarks.swift <photo> > scripts/portrait/work/landmarks.json  # on-device face landmarks
  python3 -I scripts/portrait/face.py scripts/portrait/work/cutout.png scripts/portrait/work [--head] [--open-eyes]
  cp scripts/portrait/work/face.png public/images/face.png

It also writes preview PNGs (face-sheet.png etc.) to the work folder.

The map is a greyscale image of region codes (value = code * 30):
  0 outside   1 skin   2 mid shadow   3 dark   4 face edge
  5 hair      6 hair edge   7 feature line (brows, eyes, nose, mouth from landmarks)
  8 soft shadow (below the nose)
Each theme decides how dense each region is (STYLES below; the site uses its own tables in src/lib/hero/portrait.ts).
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

src, out = Path(sys.argv[1]), Path(sys.argv[2])
# Default: head, neck and shirt (a bust). Pass --head to cut along the jawline instead.
HEAD_ONLY = "--head" in sys.argv[3:]
# Draw the eyes open: an outline with a light eye and a dark iris, instead of a solid line.
# (Used for the eyes-open portrait shown before the Cattama reveal.)
OPEN_EYES = "--open-eyes" in sys.argv[3:]
out.mkdir(exist_ok=True)
lm = json.load(open(src.parent / "landmarks.json"))

img = Image.open(src).convert("RGBA")
W0, H0 = img.size

if HEAD_ONLY:
    # --- Head only: keep everything above the jawline ----------------------------------
    jaw = lm["faceContour"]  # ear to ear, around the chin
    cx = sum(x for x, _ in jaw) / len(jaw)
    top = min(y for _, y in jaw)
    jaw = [(cx + (x - cx) * 1.03, top + (y - top) * 1.03) for x, y in jaw]  # keep the chin edge
    EAR = jaw[0][1] + 0.16 * (max(y for _, y in jaw) - top)  # side hair and ears end about here
    keep = [(0, 0), (W0, 0), (W0, EAR), (jaw[1][0] + 40, EAR)] + jaw[2:-2] + [(jaw[-2][0] - 40, EAR), (0, EAR)]
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).polygon(keep, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(6))
    a0 = np.asarray(img.getchannel("A"), np.float32) * np.asarray(mask, np.float32) / 255
    img.putalpha(Image.fromarray(a0.astype(np.uint8)))

crop = img.getchannel("A").point(lambda a: 255 if a > 20 else 0).getbbox()
img = img.crop(crop)
# Work at a size where the head is ~600px tall either way; the filters are tuned for that.
WORK_H = 600 if HEAD_ONLY else 760
scale = WORK_H / img.height
img = img.resize((round(img.width * scale), WORK_H), Image.LANCZOS)
to_work = lambda pts: [((x - crop[0]) * scale, (y - crop[1]) * scale) for x, y in pts]
inside = np.asarray(img.getchannel("A"), np.float32) / 255 > 0.5
h, w = inside.shape

if HEAD_ONLY:
    # Pull the lower right edge of the face (viewer's right, below the nose) in by about one
    # dot, so that side of the jaw sits closer to the features.
    ONE_DOT = 11  # work pixels per dot in the hero
    nose_y = max(y for _, y in to_work(lm["nose"]))
    face_cx = sum(x for x, _ in to_work(lm["faceContour"])) / len(lm["faceContour"])
    # The trim eases in over a few rows (no step where it starts)...
    trimmed = inside.copy()
    for y in range(h):
        t = np.clip((y - (nose_y - 40)) / 80, 0, 1)
        amt = round(ONE_DOT * t * t * (3 - 2 * t))
        if amt:
            right = np.arange(w) > face_cx
            trimmed[y, right] = inside[y, right] & np.roll(inside[y], -amt)[right]
    # ...and the lower face is rounded off (blur + threshold), so the jaw meets the chin in a
    # curve, not a corner. Above the nose nothing changes, so the hair keeps its spikes.
    soft = np.asarray(Image.fromarray(trimmed.astype(np.uint8) * 255).filter(ImageFilter.GaussianBlur(9)), np.float32) / 255 > 0.5
    lower = np.arange(h)[:, None] > nose_y
    inside = np.where(lower, soft, trimmed)

# --- Tones -------------------------------------------------------------------------
grey = img.convert("L").filter(ImageFilter.MedianFilter(7)).filter(ImageFilter.GaussianBlur(2))
L = np.asarray(grey, np.float32) / 255
tone = np.where(L < 0.28, 2, np.where(L < 0.48, 1, 0))
tone = np.asarray(Image.fromarray((tone * 100).astype(np.uint8)).filter(ImageFilter.MedianFilter(7)), np.uint8) // 100
# Below the nose, shadows are just the jaw turning away; they come out as hard wedges of
# big dots, so they get their own lighter "soft shadow" tone (3, stored as code 8).
below_nose = np.arange(h)[:, None] > max(y for _, y in to_work(lm["nose"]))
tone = np.where(below_nose & (tone >= 1), 7, tone)  # +1 when encoded -> code 8
if OPEN_EYES:
    # Open eyes bring the shadows under them into view, which read as heavy bags once
    # dotted; clear the mid-tone shading in a band just below each eye.
    bags = Image.new("L", (w, h), 0)
    for eye in ("leftEye", "rightEye"):
        pts = to_work(lm[eye])
        x0, x1 = min(x for x, _ in pts), max(x for x, _ in pts)
        yb = max(y for _, y in pts)
        eh = yb - min(y for _, y in pts)
        pad = (x1 - x0) * 0.15
        ImageDraw.Draw(bags).ellipse((x0 - pad, yb - eh * 0.5, x1 + pad, yb + eh * 2.2), fill=255)
    tone = np.where((np.asarray(bags, np.uint8) > 0) & (tone == 1), 0, tone)

# --- Hair: dark and either above the brows or outside the jawline -------------------
brow_top = min(y for _, y in to_work(lm["leftEyebrow"] + lm["rightEyebrow"]))
face_poly = Image.new("L", (w, h), 0)
fc = lm["faceContour"]
fcx = sum(x for x, _ in fc) / len(fc)
fct = min(y for _, y in fc)
jw = to_work([(fcx + (x - fcx) * 1.03, fct + (y - fct) * 1.03) for x, y in fc])
ImageDraw.Draw(face_poly).polygon(jw + [(jw[-1][0], brow_top), (jw[0][0], brow_top)], fill=255)
in_face = np.asarray(face_poly, np.uint8) > 0
rows = np.arange(h)[:, None]
hair = inside & (L < 0.42) & ((rows < brow_top - 12) | ~in_face)
hair = np.asarray(Image.fromarray(hair.astype(np.uint8) * 255).filter(ImageFilter.MedianFilter(5)), np.uint8) > 0
hair_edge = hair & ~(np.asarray(Image.fromarray(hair.astype(np.uint8) * 255).filter(ImageFilter.MinFilter(5)), np.uint8) > 0)

# --- Edges and feature lines --------------------------------------------------------
a_img = Image.fromarray(inside.astype(np.uint8) * 255)
face_edge = inside & ~(np.asarray(a_img.filter(ImageFilter.MinFilter(5)), np.uint8) > 0)

lines = Image.new("L", (w, h), 0)
d = ImageDraw.Draw(lines)
for brow in ("leftEyebrow", "rightEyebrow"):
    d.polygon(to_work(lm[brow]), fill=255)
eye_white = Image.new("L", (w, h), 0)
iris = Image.new("L", (w, h), 0)
for eye in ("leftEye", "rightEye"):
    pts = to_work(lm[eye])
    if OPEN_EYES:
        # Slightly taller than in the photo (a squint, to suit the smile), with a thin outline: at the portrait's size an eye is only
        # a few dots tall, and a thick outline leaves no room for the light and the iris.
        ex = sum(x for x, _ in pts) / len(pts)
        ey = sum(y for _, y in pts) / len(pts)
        pts = [(x, ey + (y - ey) * 1.05) for x, y in pts]
        eh = max(y for _, y in pts) - min(y for _, y in pts)
        ImageDraw.Draw(eye_white).polygon(pts, fill=255)
        d.polygon(pts, outline=255, width=3)
        r_iris = eh * 0.5
        ImageDraw.Draw(iris).ellipse((ex - r_iris, ey - r_iris, ex + r_iris, ey + r_iris), fill=255)
    else:
        d.polygon(pts, fill=255, outline=255, width=5)
nose = to_work(lm["nose"])  # down the left side, under the tip, up the right side
d.line(nose[1:], fill=255, width=9, joint="curve")
outer = to_work(lm["outerLips"])
corner_l, corner_r = outer[-1], outer[7]
d.line([corner_l] + to_work(lm["innerLips"][:3]) + [corner_r], fill=255, width=9, joint="curve")
feature = np.asarray(lines, np.uint8) > 0
eye_white = np.asarray(eye_white, np.uint8) > 0
iris = (np.asarray(iris, np.uint8) > 0) & eye_white

# --- Encode ------------------------------------------------------------------------
code = np.where(inside, tone + 1, 0)  # tone 7 -> code 8 (soft shadow)
code = np.where(face_edge, 4, code)
code = np.where(hair, 5, code)
code = np.where(hair_edge, 6, code)
code = np.where(eye_white & inside, 1, code)  # open eyes: light, with a dark iris
code = np.where(iris & inside, 3, code)
code = np.where(feature & inside, 7, code)
box = Image.fromarray(inside.astype(np.uint8) * 255).getbbox()
code_img = Image.fromarray((code * 30).astype(np.uint8)).crop(box)
map_h = 220 if HEAD_ONLY else 280
code_img = code_img.resize((round(code_img.width * map_h / code_img.height), map_h), Image.NEAREST)
code_img.save(out / "face.png", optimize=True)

# --- Styles --------------------------------------------------------------------------
STYLES = {
    #               out  skin  mid   dark  edge  hair  hairEdge  line  softShadow
    # Edges only a step denser than what they surround, so outlines stay soft.
    "toned":       [0,   0.10, 0.55, 1.0,  0.30, 0.30, 0.55,     0.85, 0.26],
    # Dark theme: light dots, so the drawing has to be a positive or the features glow.
    # Skin is lit (dense), features are gaps, hair is a faint fill with a soft edge.
    "toned-dark":  [0,   0.42, 0.14, 0.0,  0.40, 0.10, 0.40,     0.0,  0.28],
}
COLORS = {
    "light": {"bg": (0x8F, 0xB3, 0x96), "ink": (0x24, 0x3D, 0x2B)},
    "dark": {"bg": (0x28, 0x50, 0x37), "ink": (0xC4, 0xDB, 0xC7)},
}
W, H = 1400, 780


def field(style, cw, ch):
    f = np.zeros((ch, cw), np.float32)
    fh = int(ch * 0.82)
    fw = round(code_img.width * fh / code_img.height)
    codes = np.asarray(code_img.resize((fw, fh), Image.NEAREST), np.uint8) // 30
    x0, y0 = int(cw * 0.72) - fw // 2, (ch - fh) // 2 + int(ch * 0.04)
    f[y0:y0 + fh, x0:x0 + fw] = np.array(STYLES[style], np.float32)[codes]
    return f


def halftone(style, theme, cell=11, ss=3):
    cw, ch = W // cell, H // cell
    f = field(style, cw, ch)
    c = COLORS[theme]
    im = Image.new("RGB", (W * ss, H * ss), c["bg"])
    dr = ImageDraw.Draw(im)
    for yy in range(ch):
        for xx in range(cw):
            v = f[yy, xx]
            if v < 0.04:
                continue
            r = cell * ss * 0.6 * np.sqrt(v)
            px, py = (xx + 0.5) * cell * ss, (yy + 0.5) * cell * ss
            dr.ellipse((px - r, py - r, px + r, py + r), fill=c["ink"])
    return im.resize((W, H), Image.LANCZOS)


rows_ = [("toned", [halftone("toned", "light"), halftone("toned-dark", "dark")])]
sheet = Image.new("RGB", (W * 2 + 20, H * len(rows_) + 20 * (len(rows_) - 1)), (255, 255, 255))
for r, (name, tiles) in enumerate(rows_):
    for c, tile in enumerate(tiles):
        sheet.paste(tile, (c * (W + 20), r * (H + 20)))
        tile.save(out / f"face-{name}-{'light' if c == 0 else 'dark'}.png")
sheet.save(out / "face-sheet.png")
print("map", code_img.size, (out / "face.png").stat().st_size, "bytes")
