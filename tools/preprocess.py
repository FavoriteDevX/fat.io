#!/usr/bin/env python3
"""Pack the CC0 MakeHuman base mesh, selected morph targets, region fields, UVs and proxies
(hair, eyebrows, eyelashes, eyes) into the model file used by fat.io.

Usage: python3 preprocess.py <makehuman/data> <out: model.json | model.bin> <system-assets dir>

Binary layout: 4-byte little-endian header length, JSON header, padding to 4 bytes,
then binary blocks whose byte offsets (relative to the start of the binary section) are in the header.
A .json output wraps the same bytes as base64: {"format", "license", "bytes", "data"}.
"""
import json, struct, sys, os
import numpy as np

D = sys.argv[1]  # makehuman/data dir
OUT = sys.argv[2]

# ---------- mesh ----------
V = []; VT = []; groups = {}; guv = {}; cur = None
for line in open(f'{D}/3dobjs/base.obj'):
    if line.startswith('v '):
        V.append([float(x) for x in line.split()[1:4]])
    elif line.startswith('vt '):
        VT.append([float(x) for x in line.split()[1:3]])
    elif line.startswith('g '):
        cur = line.split()[1]; groups.setdefault(cur, []); guv.setdefault(cur, [])
    elif line.startswith('f '):
        toks = line.split()[1:]
        groups[cur].append([int(t.split('/')[0]) - 1 for t in toks])
        guv[cur].append([int(t.split('/')[1]) - 1 for t in toks])
VT = np.array(VT, dtype=np.float32)
V = np.array(V, dtype=np.float64)

mesh_groups = ['body', 'helper-genital', 'helper-l-eye', 'helper-r-eye']
joint_groups = ['joint-l-shoulder', 'joint-r-shoulder', 'joint-l-upper-leg', 'joint-r-upper-leg',
                'joint-pelvis', 'joint-neck', 'joint-head', 'joint-l-elbow', 'joint-r-elbow',
                'joint-l-knee', 'joint-r-knee', 'joint-spine-1', 'joint-spine-2', 'joint-spine-3', 'joint-spine-4']
ASSETS = sys.argv[3]
lash_groups = ['helper-l-eyelashes-1', 'helper-l-eyelashes-2', 'helper-r-eyelashes-1', 'helper-r-eyelashes-2']
import re
def parse_mhclo(path):
    refs, w, off, scale = [], [], [], {}
    inv = False
    for l in open(path):
        p = l.split()
        if not p or l.startswith('#'): continue
        if p[0] in ('x_scale', 'y_scale', 'z_scale'): scale[p[0][0]] = (int(p[1]), int(p[2]), float(p[3])); continue
        if p[0] == 'verts': inv = True; continue
        if inv:
            if p[0] == 'material': continue
            if not re.match(r'^-?\d', p[0]): inv = False; continue
            if len(p) == 1: refs.append([int(p[0])] * 3); w.append([1, 0, 0]); off.append([0, 0, 0])
            else: refs.append([int(x) for x in p[:3]]); w.append([float(x) for x in p[3:6]]); off.append([float(x) for x in p[6:9]])
    return np.array(refs), np.array(w, dtype=np.float32), np.array(off, dtype=np.float32), scale
def parse_obj(path):
    vt, faces = [], []
    for l in open(path):
        if l.startswith('vt '): vt.append([float(x) for x in l.split()[1:3]])
        elif l.startswith('f '): faces.append([(int(t.split('/')[0]) - 1, int(t.split('/')[1]) - 1) for t in l.split()[1:]])
    return np.array(vt, dtype=np.float32), faces
PROXIES = {
    'hairM': f'{ASSETS}/hair/short02/short02', 'hairF': f'{ASSETS}/hair/ponytail01/ponytail01',
    'brows': f'{ASSETS}/eyebrows/eyebrow001/eyebrow001', 'lashes': f'{ASSETS}/eyelashes/eyelashes01/eyelashes01',
    'eyes': f'{D}/eyes/high-poly/high-poly',
}
prox = {k: (parse_mhclo(p + '.mhclo'), parse_obj(p + '.obj')) for k, p in PROXIES.items()}
keep = []
for (refs, w, off, sc), _ in prox.values():
    keep += list(refs.reshape(-1)); 
    for a, b, d in sc.values(): keep += [a, b]
for g in lash_groups:
    for f in groups[g]: keep += f
for g in mesh_groups + joint_groups:
    for f in groups[g]:
        for i in f:
            keep.append(i)
keep = sorted(set(keep))
remap = -np.ones(len(V), dtype=np.int64)
remap[keep] = np.arange(len(keep))
nv = len(keep)
assert nv < 65536
P = V[keep].astype(np.float32)

quads = {}
for g in mesh_groups:
    q = np.array([[remap[i] for i in f] for f in groups[g]], dtype=np.uint16)
    assert q.shape[1] == 4
    quads[g] = q
quv = {g: VT[np.array(guv[g])].reshape(-1, 8).astype(np.float32) for g in ['body', 'helper-genital']}
joints = {g.replace('joint-', ''): sorted(set(int(remap[i]) for f in groups[g] for i in f)) for g in joint_groups}

# ---------- targets ----------
def read_target(path):
    d = {}
    for l in open(path):
        l = l.strip()
        if not l or l.startswith('#'):
            continue
        p = l.split()
        d[int(p[0])] = np.array([float(p[1]), float(p[2]), float(p[3])])
    return d

def to_dense(d):
    a = np.zeros((nv, 3))
    for i, v in d.items():
        j = remap[i]
        if j >= 0:
            a[j] += v
    return a

T = f'{D}/targets'
targets = []  # (name, dense array)
ages = ['baby', 'child', 'young', 'old']
for g in ['female', 'male']:
    for a in ages:
        acc = np.zeros((nv, 3))
        for r in ['african', 'asian', 'caucasian']:
            acc += to_dense(read_target(f'{T}/macrodetails/{r}-{g}-{a}.target'))
        targets.append((f'race-{g}-{a}', acc / 3.0))
for g in ['female', 'male']:
    for a in ages:
        for wt in ['minweight', 'maxweight']:
            targets.append((f'u-{g}-{a}-{wt}', to_dense(read_target(f'{T}/macrodetails/universal-{g}-{a}-averagemuscle-{wt}.target'))))
        # make sure averageweight is empty (it is the base)
        avg = read_target(f'{T}/macrodetails/universal-{g}-{a}-averagemuscle-averageweight.target')
        assert len(avg) == 0, (g, a)
for name in ['maxweight-maxcup-averagefirmness', 'maxweight-averagecup-minfirmness',
             'averageweight-maxcup-averagefirmness', 'averageweight-averagecup-minfirmness']:
    targets.append((f'breast-{name}', to_dense(read_target(f'{T}/breast/female-young-averagemuscle-{name}.target'))))
single = {
    'waist': 'measure/measure-waist-circ-incr', 'hips': 'measure/measure-hips-circ-incr',
    'thigh': 'measure/measure-thigh-circ-incr', 'upperarm': 'measure/measure-upperarm-circ-incr',
    'neck': 'measure/measure-neck-circ-incr', 'calf': 'measure/measure-calf-circ-incr',
    'bust': 'measure/measure-bust-circ-incr', 'underbust': 'measure/measure-underbust-circ-incr',
    'knee': 'measure/measure-knee-circ-incr', 'ankle': 'measure/measure-ankle-circ-incr',
    'wrist': 'measure/measure-wrist-circ-incr',
    'pregnant': 'stomach/stomach-pregnant-incr', 'doublechin': 'neck/neck-double-incr',
    'buttocks': 'buttocks/buttocks-volume-incr', 'hipwide': 'hip/hip-scale-horiz-incr',
    'hipdepth': 'hip/hip-scale-depth-incr', 'torsodepth': 'torso/torso-scale-depth-incr',
    'torsowide': 'torso/torso-scale-horiz-incr', 'breastdown': 'breast/breast-trans-down',
    'stomachtone': 'stomach/stomach-tone-decr',
}
for k, p in single.items():
    targets.append((k, to_dense(read_target(f'{T}/{p}.target'))))
pairs = {'cheeks': 'cheek/{s}-cheek-volume-incr', 'upperarmfat': 'armslegs/{s}-upperarm-fat-incr',
         'lowerarmfat': 'armslegs/{s}-lowerarm-fat-incr', 'upperlegfat': 'armslegs/{s}-upperleg-fat-incr',
         'lowerlegfat': 'armslegs/{s}-lowerleg-fat-incr'}
for k, p in pairs.items():
    targets.append((k, to_dense(read_target(f'{T}/{p.format(s="l")}.target')) + to_dense(read_target(f'{T}/{p.format(s="r")}.target'))))

# ---------- region fields from skin weights ----------
W = json.load(open(f'{D}/rigs/default_weights.mhw'))['weights']
def bones_field(names, scale=None):
    a = np.zeros(len(V))
    for b, lst in W.items():
        if any(b == n or (n.endswith('*') and b.startswith(n[:-1])) for n in names):
            for vi, ww in lst:
                a[vi] += ww * (scale or 1.0)
    return a
total = bones_field(['*'])
total[total == 0] = 1

face_bones = ['head', 'jaw', 'eye.*', 'tongue*', 'special*', 'levator*', 'oris*', 'oculi*', 'orbicularis*', 'risorius*', 'temporalis*']
regions = {
    'head': face_bones,
    'neck': ['neck*'],
    'chest': ['spine01', 'spine02', 'clavicle.*'],
    'breast': ['breast.*'],
    'abdomen': ['spine03', 'spine04'],
    'pelvis': ['spine05', 'root', 'pelvis.*'],
    'upperarm': ['shoulder01.*', 'upperarm*'],
    'forearm': ['lowerarm*'],
    'hand': ['wrist.*', 'metacarpal*', 'finger*'],
    'thigh': ['upperleg*'],
    'shin': ['lowerleg*'],
    'foot': ['foot.*', 'toe*'],
    'mouth': ['oris*'],
}
fields = {}
for k, names in regions.items():
    fields[k] = np.clip(bones_field(names) / total, 0, 1)
side = lambda s: [n + s for n in ['upperarm01', 'upperarm02', 'lowerarm01', 'lowerarm02', 'wrist']] + \
    [f'metacarpal{i}{s}' for i in range(1, 5)] + [f'finger{i}-{j}{s}' for i in range(1, 6) for j in range(1, 4)]
for s, S in [('L', '.L'), ('R', '.R')]:
    a = bones_field(side(S)) + 0.5 * bones_field(['shoulder01' + S])
    fields['arm' + s] = np.clip(a / total, 0, 1)
    l = bones_field(['upperleg01' + S, 'upperleg02' + S, 'lowerleg01' + S, 'lowerleg02' + S, 'foot' + S] +
                    [f'toe{i}-{j}{S}' for i in range(1, 6) for j in range(1, 4)])
    fields['leg' + s] = np.clip(l / total, 0, 1)
field_names = list(fields.keys())
F = np.stack([fields[k][keep] for k in field_names], 1)
F = np.round(F * 255).astype(np.uint8)

# ---------- write ----------
blocks = []; header = {'nv': nv, 'groups': {}, 'joints': joints, 'targets': [], 'fields': field_names,
                         'units': 'decimetres, y up, +z forward, +x = left side of the body'}
off = 0
def add(arr):
    global off
    b = arr.tobytes()
    pad = (-len(b)) % 4
    blocks.append(b + b'\0' * pad)
    o = off; off += len(b) + pad
    return o
header['positions'] = add(P.astype(np.float32))
for g, q in quads.items():
    header['groups'][g.replace('helper-', '')] = {'offset': add(q.reshape(-1)), 'count': int(q.shape[0])}
for name, arr in targets:
    nz = np.where(np.abs(arr).max(1) > 1e-6)[0]
    if len(nz) == 0:
        print('empty target', name); continue
    d = arr[nz]
    sc = float(np.abs(d).max()) / 32767.0
    q = np.round(d / sc).astype(np.int16)
    header['targets'].append({'name': name, 'n': int(len(nz)), 'scale': sc,
                              'idx': add(nz.astype(np.uint16)), 'd': add(q.reshape(-1))})
header['fieldData'] = add(F.reshape(-1))
header['uv'] = {g.replace('helper-', ''): add(a.reshape(-1)) for g, a in quv.items()}
header['proxies'] = {}
for k, ((refs, w, ofs, sc), (vt, faces)) in prox.items():
    r = remap[refs]; assert (r >= 0).all(), k
    # render vertices = unique (vertex, uv) pairs
    pairs = {}; idx = []
    for f in faces:
        ids = []
        for v, t in f:
            key = (v, t)
            if key not in pairs: pairs[key] = len(pairs)
            ids.append(pairs[key])
        for j in range(1, len(ids) - 1): idx += [ids[0], ids[j], ids[j + 1]]
    pv = np.array([k_[0] for k_ in pairs], dtype=np.uint16)
    puv = np.array([vt[k_[1]] for k_ in pairs], dtype=np.float32)
    header['proxies'][k] = {
        'n': int(len(refs)), 'nr': int(len(pv)), 'ni': len(idx),
        'refs': add(r.astype(np.uint16).reshape(-1)), 'w': add(w.reshape(-1)), 'off': add(ofs.reshape(-1)),
        'scale': {a: [int(remap[x[0]]), int(remap[x[1]]), x[2]] for a, x in sc.items()},
        'map': add(pv), 'uv': add(puv.reshape(-1)), 'idx': add(np.array(idx, dtype=np.uint16)),
    }
hj = json.dumps(header, separators=(',', ':')).encode()
hj += b' ' * ((-len(hj)) % 4)
raw = struct.pack('<I', len(hj)) + hj + b''.join(blocks)
if OUT.endswith('.json'):
    import base64
    with open(OUT, 'w') as f:
        json.dump({'format': 'fatio-model-2',
                   'license': 'Base mesh, morph targets, skeleton weights and proxies: MakeHuman (CC0 1.0), makehumancommunity.org',
                   'bytes': len(raw), 'data': base64.b64encode(raw).decode()}, f, separators=(',', ':'))
else:
    with open(OUT, 'wb') as f:
        f.write(raw)
print('nv', nv, 'targets', len(header['targets']), 'bytes', len(raw))
