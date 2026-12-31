"""Builds assets/textures/skin-detail.webp: a tileable micro-relief map of human skin, 2 cm x 2 cm at 1024 px.

Skin surface seen under a lens: a network of shallow furrows (the glyphic pattern of skin lines) that splits the
surface into polygons about 0.5-1.5 mm across, at two scales, with pores (follicle openings) sitting mostly where furrows
meet, over a gentle undulation a few millimetres across. Furrows vary in depth and break off, as in real skin. Channels: R, G = height slope along u and v (encoded, scale SLOPE below), B = height (0.5 = mean).
Usage: python3 tools/skin_detail.py assets/textures/skin-detail.webp
"""
import sys
import numpy as np
from PIL import Image

N = 1024            # pixels per tile
TILE_MM = 20.0      # tile size in millimetres
rng = np.random.default_rng(7)
yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / N   # tile coordinates 0..1


def voronoi_edges(cells, jitter=0.85, aniso=1.0):
    """Distance (tile units) to the nearest cell border of a periodic jittered-grid Voronoi diagram."""
    pts = (np.stack(np.meshgrid(np.arange(cells), np.arange(cells), indexing='ij'), -1) + 0.5
           + (rng.random((cells, cells, 2)) - 0.5) * jitter) / cells
    cx = np.floor(xx * cells).astype(int); cy = np.floor(yy * cells).astype(int)
    d1 = np.full((N, N), 9.0, np.float32); d2 = np.full((N, N), 9.0, np.float32)
    for ox in range(-2, 3):
        for oy in range(-2, 3):
            ix = (cx + ox) % cells; iy = (cy + oy) % cells
            px = pts[ix, iy, 0] + np.floor((cx + ox) / cells); py = pts[ix, iy, 1] + np.floor((cy + oy) / cells)
            d = np.sqrt(((xx - px) * aniso) ** 2 + (yy - py) ** 2)
            m = d < d1
            d2 = np.where(m, d1, np.minimum(d2, d)); d1 = np.where(m, d, d1)
    return (d2 - d1) * 0.5, d1


def fbm(scale, octaves=4):
    """Periodic value-noise fBm (tile units)."""
    out = np.zeros((N, N), np.float32); amp = 1.0; tot = 0
    for o in range(octaves):
        g = int(scale * 2 ** o)
        grid = rng.random((g, g)).astype(np.float32)
        fx = xx * g; fy = yy * g; ix = np.floor(fx).astype(int); iy = np.floor(fy).astype(int)
        tx = fx - ix; ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty)
        a = grid[ix % g, iy % g]; b = grid[(ix + 1) % g, iy % g]; c = grid[ix % g, (iy + 1) % g]; d = grid[(ix + 1) % g, (iy + 1) % g]
        out += amp * (a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty); tot += amp; amp *= 0.5
    return out / tot - 0.5


mm = 1.0 / TILE_MM   # one millimetre in tile units
# primary furrows: polygons ~2.5 mm, a little elongated (skin lines follow tension lines); secondary ~0.9 mm
e1, _ = voronoi_edges(15, aniso=1.3)
e2, _ = voronoi_edges(38, aniso=1.1)
w1 = 0.05 * mm * (1 + 0.5 * fbm(4)); w2 = 0.028 * mm * (1 + 0.5 * fbm(7))
brk1 = np.clip((fbm(9, 3) + 0.5) * 2.2 - 0.45, 0, 1); brk2 = np.clip((fbm(23, 3) + 0.5) * 2.4 - 0.7, 0, 1)
groove = 1.0 * np.exp(-(e1 / w1) ** 2) * (0.35 + 0.65 * brk1) + 0.5 * np.exp(-(e2 / w2) ** 2) * brk2
# pores: follicle openings, most at furrow junctions; radius 0.04-0.09 mm
pores = np.zeros((N, N), np.float32)
npores = 260
cand = np.argwhere((np.exp(-(e2 / w2) ** 2) > 0.5)[::4, ::4]) * 4
pick = cand[rng.choice(len(cand), int(npores * 0.7), replace=False)] / N
rnd = rng.random((npores - len(pick), 2))
for (py, px) in np.concatenate([pick, rnd]):
    r = (0.04 + 0.05 * rng.random()) * mm
    dx = (xx - px + 0.5) % 1 - 0.5; dy = (yy - py + 0.5) % 1 - 0.5
    pores = np.maximum(pores, np.exp(-(dx * dx + dy * dy) / (r * r)) * (0.6 + 0.4 * rng.random()))
# plateaus between furrows are slightly domed; faint undulation
H = -0.55 * groove - 0.9 * pores + 0.45 * fbm(5, 3) + 0.15 * fbm(30, 2)
H -= H.mean()
H_um = H * 40.0                      # micrometres: furrows ~25 um deep, pores ~40 um
# slopes in height-metres per tile unit (central differences, periodic)
tile_m = TILE_MM / 1000.0
du = (np.roll(H_um, -1, 1) - np.roll(H_um, 1, 1)) * 0.5 * N * 1e-6
dv = (np.roll(H_um, -1, 0) - np.roll(H_um, 1, 0)) * 0.5 * N * 1e-6
S = float(np.percentile(np.abs(np.concatenate([du.ravel(), dv.ravel()])), 99.7))
enc = lambda a: np.clip(a / S * 0.5 + 0.5, 0, 1)
hn = np.clip(H_um / (2.0 * np.abs(H_um).max()) + 0.5, 0, 1)
img = np.stack([enc(du), enc(dv), hn], -1)
Image.fromarray((img * 255 + 0.5).astype(np.uint8), 'RGB').save(sys.argv[1], lossless=True, method=6)
print('slope scale (m per tile unit):', S, ' height range um:', float(H_um.min()), float(H_um.max()))
