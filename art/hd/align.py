"""Aligns the painted HD artwork with the classic screens and writes the game assets.

The paintings in art/hd/paint/<screen>.jpg were made from art/hd/ref/<screen>.png (the classic
picture, cropped to the game view). Painters (and image models) never keep the framing
exactly, so this script finds the scale and offset that best match the edges of the painting to
the edges of the classic picture and resamples the painting onto the game view. The result goes
to src/mechanicus/assets/hd/<screen>-art.webp.

The intro is special: its raster window is lines 36-227 (below the classic screen is black), so
its painting is fitted exactly onto that window — the lettering then ends where the classic
lettering ends.

Usage: python3 art/hd/align.py   (needs Pillow and numpy)
"""

import os
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CROP = (32, 32, 352, 255)  # game view inside the 384x272 frame
OUT_W, OUT_H = 1120, 780  # 3.5x the game view
# name: (align?, ignore rectangle in view pixels for matching (live areas))
SCREENS = {
    'intro': (False, None),
    'menu': (True, (0, 60, 320, 160)),
    'scores': (False, None),
    'table1': (True, (255, 0, 320, 223)),
    'table2': (True, (255, 0, 320, 223)),
    'table3': (True, (255, 0, 320, 223)),
}
# Per screen: crop of the reference and output size (intro = its raster window 320x192).
WINDOW = {'intro': ((32, 36, 352, 228), 1120, 686)}
W, H = 160, 112  # matching resolution


def edges(img, w, h):
    g = np.asarray(img.convert('L').resize((w, h), Image.BILINEAR).filter(ImageFilter.GaussianBlur(1)), dtype=np.float32)
    gx = np.zeros_like(g)
    gy = np.zeros_like(g)
    gx[:, 1:-1] = g[:, 2:] - g[:, :-2]
    gy[1:-1, :] = g[2:, :] - g[:-2, :]
    e = np.hypot(gx, gy)
    return e / (e.max() + 1e-6)


def best_shift(a, b):
    """Translation (dx, dy) that moves b onto a, and the correlation score."""
    fa = np.fft.rfft2(a - a.mean(), s=(256, 256))
    fb = np.fft.rfft2(b - b.mean(), s=(256, 256))
    c = np.fft.irfft2(fa * np.conj(fb), s=(256, 256))
    lim = 14
    c2 = np.full_like(c, -1e9)
    c2[:lim, :lim] = c[:lim, :lim]
    c2[:lim, -lim:] = c[:lim, -lim:]
    c2[-lim:, :lim] = c[-lim:, :lim]
    c2[-lim:, -lim:] = c[-lim:, -lim:]
    iy, ix = np.unravel_index(np.argmax(c2), c2.shape)
    dy = iy if iy < 128 else iy - 256
    dx = ix if ix < 128 else ix - 256
    return dx, dy, c2[iy, ix]


def autocrop(im, name='', limit=48, tol=9.0):
    """Drops near-uniform edge bands (generator borders) so no stripe survives into the game."""
    a = np.asarray(im.convert('L'), dtype=np.float32)
    top = bottom = left = right = 0
    while top < limit and a[top].std() < tol:
        top += 1
    while bottom < limit and a[a.shape[0] - 1 - bottom].std() < tol:
        bottom += 1
    while left < limit and a[:, left].std() < tol:
        left += 1
    while right < limit and a[:, a.shape[1] - 1 - right].std() < tol:
        right += 1
    if top or bottom or left or right:
        im = im.crop((left, top, im.width - right, im.height - bottom))
        print(f'  autocrop {name}: -{left},{top},{right},{bottom}')
    return im


def main():
    for name, (align, ignore) in SCREENS.items():
        paint = autocrop(Image.open(os.path.join(ROOT, 'art/hd/paint', f'{name}.jpg')).convert('RGB'), name)
        crop, out_w, out_h = WINDOW.get(name, (CROP, OUT_W, OUT_H))
        ref = Image.open(os.path.join(ROOT, 'art/hd/ref', f'{name}.png')).convert('RGB').crop(crop)
        sx = sy = 1.0
        dx = dy = 0.0
        if align:
            er = edges(ref, W, H)
            if ignore:
                x0, y0, x1, y1 = [int(round(v * W / 320 if i % 2 == 0 else v * H / 223)) for i, v in enumerate(ignore)]
                er[y0:y1, x0:x1] = 0
            best = None
            for ssx in np.linspace(0.88, 1.12, 13):
                for ssy in np.linspace(0.88, 1.12, 13):
                    # Painting scaled by (ssx, ssy) around the centre of the view.
                    pw, ph = int(round(W * ssx)), int(round(H * ssy))
                    ep = edges(paint, pw, ph)
                    canvas = np.zeros((H, W), dtype=np.float32)
                    ox, oy = (W - pw) // 2, (H - ph) // 2
                    sx0, sy0 = max(0, -ox), max(0, -oy)
                    tx0, ty0 = max(0, ox), max(0, oy)
                    cw, ch = min(pw - sx0, W - tx0), min(ph - sy0, H - ty0)
                    canvas[ty0:ty0 + ch, tx0:tx0 + cw] = ep[sy0:sy0 + ch, sx0:sx0 + cw]
                    if ignore:
                        canvas[y0:y1, x0:x1] = 0
                    ddx, ddy, score = best_shift(er, canvas)
                    if best is None or score > best[0]:
                        best = (score, ssx, ssy, ox + ddx, oy + ddy, pw, ph)
            _, sx, sy, ox, oy, pw, ph = best
            dx, dy = ox / W, oy / H  # top-left of the scaled painting, in view fractions
            print(f'{name}: scale {sx:.3f} x {sy:.3f}, offset {dx * 320:+.1f}, {dy * 223:+.1f} px')
        # Place the painting full bleed: scaled size (sx, sy) of the view at offset (dx, dy),
        # cropped to the output. Anything uncovered is cropped away from the painting itself,
        # so the picture always reaches every edge (no fills, no seams, no bands).
        if sx == 1.0 and sy == 1.0 and dx == 0.0 and dy == 0.0:
            # Identity fit (intro): preserve the aspect, cover the output, crop the overflow.
            scale = max(out_w / paint.width, out_h / paint.height)
            r = paint.resize((round(paint.width * scale), round(paint.height * scale)), Image.LANCZOS)
            ox = (r.width - out_w) // 2
            oy = (r.height - out_h) // 2
            out = r.crop((ox, oy, ox + out_w, oy + out_h))
        else:
            tw, th = max(out_w, int(round(out_w * sx))), max(out_h, int(round(out_h * sy)))
            scaled = paint.resize((tw, th), Image.LANCZOS)
            ox = max(out_w - tw, min(0, int(round(dx * out_w))))
            oy = max(out_h - th, min(0, int(round(dy * out_h))))
            out = scaled.crop((-ox, -oy, -ox + out_w, -oy + out_h))
        dst = os.path.join(ROOT, 'src/mechanicus/assets/hd', f'{name}-art.webp')
        out.save(dst, 'WEBP', quality=80, method=6)
        print(f'  -> {os.path.relpath(dst, ROOT)} ({os.path.getsize(dst) // 1024} KB)')


if __name__ == '__main__':
    main()
