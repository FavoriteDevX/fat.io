#!/usr/bin/env python3
"""Convert MakeHuman CC0 textures to WebP for fat.io and measure the colours used for tinting.

Usage: python3 textures.py <system-assets dir> <makehuman/data> <out dir, e.g. assets/textures>

Skins: avg = mean linear RGB of a torso patch, so the app can tint each texture to the chosen tone.
Hair, eyebrows, eyelashes: stored as normalised luminance + alpha; mean = mean linear luminance
of the opaque texels, so the app can tint them to any hair colour.
"""
import sys, os, json
import numpy as np
from PIL import Image

SRC, MH, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUT, exist_ok=True)
PREFIX = 'assets/textures'
lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
man = {'note': 'MakeHuman CC0 textures. avg = mean linear RGB of torso skin (used to tint to the chosen tone); '
               'mean = mean linear luminance of opaque texels (used to tint hair).', 'skins': {}, 'hair': {}}

for age in ['young', 'middleage', 'old']:
    for race, tone in [('caucasian', 'lightskinned'), ('african', 'darkskinned')]:
        for sex in ['male', 'female']:
            im = Image.open(f'{SRC}/skins/{age}_{race}_{sex}/{age}_{tone}_{sex}_diffuse.png').convert('RGB')
            a = np.asarray(im).astype(np.float64) / 255
            patch = a[520:900, 560:1480]          # front torso skin, in 2048² texture coordinates
            avg = lin(patch).reshape(-1, 3).mean(0)
            name = f'{age}-{"light" if race == "caucasian" else "dark"}-{sex[0]}'
            im.save(f'{OUT}/skin-{name}.webp', quality=82, method=6)
            man['skins'][name] = {'file': f'{PREFIX}/skin-{name}.webp', 'avg': [round(x, 5) for x in avg]}
            print(name, os.path.getsize(f'{OUT}/skin-{name}.webp'), avg.round(3))


def lum_tex(src, name, q=85):
    im = Image.open(src).convert('RGBA')
    a = np.asarray(im).astype(np.float64) / 255
    L = lin(a[..., :3]) @ np.array([0.2126, 0.7152, 0.0722])
    m = a[..., 3] > 0.5
    L = L / max(L[m].mean(), 1e-4) * 0.35          # linear mean 0.35 keeps the strand highlights
    s = np.where(L <= 0.0031308, L * 12.92, 1.055 * np.clip(L, 0, 1) ** (1 / 2.4) - 0.055)
    rgb = np.repeat((np.clip(s, 0, 1) * 255).round().astype(np.uint8)[..., None], 3, 2)
    alpha = (a[..., 3] * 255).round().astype(np.uint8)[..., None]
    Image.fromarray(np.concatenate([rgb, alpha], 2), 'RGBA').save(f'{OUT}/{name}', quality=q, alpha_quality=100, method=6)
    mean = round(float(lin(np.clip(s, 0, 1))[m].mean()), 5)
    print(name, os.path.getsize(f'{OUT}/{name}'), 'mean', mean)
    return {'file': f'{PREFIX}/{name}', 'mean': mean}


man['hair']['short02'] = lum_tex(f'{SRC}/hair/short02/short02_diffuse.png', 'hair-short.webp')
man['hair']['ponytail01'] = lum_tex(f'{SRC}/hair/ponytail01/ponytail01_diffuse.png', 'hair-ponytail.webp')
man['hair']['brows'] = lum_tex(f'{SRC}/eyebrows/eyebrow001/eyebrow001.png', 'eyebrows.webp')
man['hair']['lashes'] = lum_tex(f'{SRC}/eyelashes/eyelashes01/eyelashes01.png', 'eyelashes.webp')
Image.open(f'{SRC}/hair/short02/short02_normal.png').convert('RGB').resize((1024, 1024), Image.LANCZOS) \
    .save(f'{OUT}/hair-short-normal.webp', quality=88, method=6)
Image.open(f'{MH}/eyes/materials/brown_eye.png').save(f'{OUT}/eye.webp', quality=90, alpha_quality=100, method=6)  # cornea has alpha 0
json.dump(man, open(f'{OUT}/textures.json', 'w'), indent=1)
