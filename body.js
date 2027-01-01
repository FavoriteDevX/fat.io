// Body deformation engine.
// Mesh and targets: MakeHuman base mesh hm08 + targets (CC0, makehumancommunity.org).
// Mesh units: decimetres, y up, +z forward, +x = the body's left side.

export async function loadModel(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Could not download the model (' + res.status + ')');
  const total = +res.headers.get('content-length') || 0;
  const reader = res.body.getReader();
  const chunks = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    onProgress && onProgress(got, total);
  }
  const raw = new Uint8Array(got);
  let o = 0; for (const c of chunks) { raw.set(c, o); o += c.length; }
  const pkg = JSON.parse(new TextDecoder().decode(raw));
  const bin = atob(pkg.data), buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  const hl = new DataView(buf.buffer).getUint32(0, true);
  const H = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + hl)));
  const B = 4 + hl;
  const f32 = (off, n) => new Float32Array(buf.buffer, B + off, n);
  const u16 = (off, n) => new Uint16Array(buf.buffer, B + off, n);
  const i16 = (off, n) => new Int16Array(buf.buffer, B + off, n);
  const nv = H.nv;
  const m = { nv, base: f32(H.positions, nv * 3).slice(), quads: {}, joints: H.joints, targets: {}, fields: {} };
  for (const [g, d] of Object.entries(H.groups)) m.quads[g] = u16(d.offset, d.count * 4).slice();
  for (const t of H.targets) {
    const q = i16(t.d, t.n * 3), d = new Float32Array(t.n * 3);
    for (let i = 0; i < d.length; i++) d[i] = q[i] * t.scale;
    m.targets[t.name] = { idx: u16(t.idx, t.n).slice(), d };
  }
  const F = new Uint8Array(buf.buffer, B + H.fieldData, nv * H.fields.length);
  H.fields.forEach((name, k) => {
    const a = new Float32Array(nv);
    for (let i = 0; i < nv; i++) a[i] = F[i * H.fields.length + k] / 255;
    m.fields[name] = a;
  });
  m.uv = {};
  for (const [g, off] of Object.entries(H.uv || {})) m.uv[g] = f32(off, m.quads[g].length * 2).slice();
  m.proxies = {};
  for (const [k, p] of Object.entries(H.proxies || {})) m.proxies[k] = {
    n: p.n, nr: p.nr, scale: p.scale,
    refs: u16(p.refs, p.n * 3).slice(), w: f32(p.w, p.n * 3).slice(), off: f32(p.off, p.n * 3).slice(),
    map: u16(p.map, p.nr).slice(), uv: f32(p.uv, p.nr * 2).slice(), idx: u16(p.idx, p.ni).slice(),
  };
  return m;
}

// MakeHuman proxy fitting (hair, eyebrows, eyelashes, eyes): each vertex follows 3 body vertices
// with barycentric weights + an offset scaled by the head measurements.
export function fitProxy(P, p, out) {
  const s = [0, 0, 0];
  ['x', 'y', 'z'].forEach((a, k) => { const [i, j, d] = p.scale[a]; s[k] = Math.abs(P[i * 3 + k] - P[j * 3 + k]) / d; });
  const R = p.refs, W = p.w, O = p.off;
  for (let v = 0; v < p.n * 3; v += 3) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 3; k++) { const i = R[v + k] * 3, w = W[v + k]; x += P[i] * w; y += P[i + 1] * w; z += P[i + 2] * w; }
    out[v] = x + O[v] * s[0]; out[v + 1] = y + O[v + 1] * s[1]; out[v + 2] = z + O[v + 2] * s[2];
  }
}

// ---------- helpers ----------
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const cap = (x, c) => c * (1 - Math.exp(-x / c)); // soft limit, ~x for small x

// ---- faces: CC0 MakeHuman feature targets (tools/preprocess.py), one random but reproducible blend per seed ----
const FACE_FEATURES = ['nose-w', 'nose-h', 'nose-d', 'nose-hump', 'nose-tip', 'nose-tipup', 'nose-nostril', 'nose-flare', 'nose-curve',
  'mouth-w', 'mouth-h', 'lip-up', 'lip-lo', 'mouth-fwd', 'mouth-angle', 'mouth-y', 'cupid', 'chin-w', 'chin-h', 'chin-prom', 'chin-prog',
  'jaw', 'chin-cleft', 'head-w', 'head-h', 'head-d', 'head-back', 'forehead-h', 'forehead-fwd', 'temple', 'brow-y', 'brow-angle', 'brow-fwd',
  'eye-scale', 'eye-y', 'eye-x', 'eye-open', 'eye-angle', 'eye-bag', 'eye-fold', 'eye-epi', 'eye-push', 'ear-scale', 'ear-wing', 'ear-lobe',
  'ear-rot', 'cheekbone', 'cheek-in'];
const HEAD_SHAPES = ['oval', 'round', 'square', 'rectangular', 'triangular', 'invertedtriangular', 'diamond'];
export function makeFace(seed) {
  let a = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0;
  const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => { const u = 1 - rnd(), v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  // moderate weights: MakeHuman's ±1 are caricatures, real faces differ by a fraction of that in each feature
  // (overall head size varies less than the features: its targets get a smaller share)
  const feat = FACE_FEATURES.map(k => ['f-' + k, clamp(gauss() * 0.3, -0.7, 0.7) * (/^head-[whd]$/.test(k) ? 0.6 : 1)]);
  feat.push(['f-shape-' + HEAD_SHAPES[Math.floor(rnd() * HEAD_SHAPES.length)], 0.1 + 0.3 * rnd()]);
  // ancestry of the facial structure as a blend of MakeHuman's three references (most faces are mixtures)
  const ex = [0, 0, 0].map(() => -Math.log(1 - 0.999 * rnd())), sum = ex[0] + ex[1] + ex[2];
  const [wa, ws, wc] = ex.map(v => v / sum);
  return { seed, feat, rA: wa - wc, rS: ws - wc };
}

export function ageParam(years) {
  return years < 25 ? (years - 1) / 48 : 0.5 + (years - 25) / 130;
}
function ageVals(a) {
  let baby = 0, child = 0, young = 0, old = 0;
  if (a < 0.5) {
    baby = Math.max(0, 1 - a * 5.333333);
    young = Math.max(0, (a - 0.1875) * 3.2);
    child = Math.max(0, Math.min(1, 5.333333 * a) - young);
  } else { old = Math.max(0, a * 2 - 1); young = 1 - old; }
  return { baby, child, young, old };
}

// Regional distribution of excess fat (android vs gynoid pattern).
const FAT = {
  male:   { abdomen: 1.0, pelvis: 0.82, chest: 0.62, breast: 0.8, neck: 0.55, upperarm: 0.55, forearm: 0.3, hand: 0.08, thigh: 0.62, shin: 0.36, foot: 0.06, head: 0.07 },
  female: { abdomen: 0.85, pelvis: 1.0, chest: 0.5, breast: 1.0, neck: 0.45, upperarm: 0.66, forearm: 0.32, hand: 0.08, thigh: 0.88, shin: 0.46, foot: 0.06, head: 0.07 },
  // before and during puberty fat is laid down more evenly under the skin: chest (pseudo-gynaecomastia in boys),
  // thighs, buttocks, upper arms and cheeks fill out together, instead of the adult male belly-first pattern
  child:  { abdomen: 0.88, pelvis: 0.9, chest: 0.8, breast: 1.05, neck: 0.62, upperarm: 0.8, forearm: 0.48, hand: 0.1, thigh: 0.9, shin: 0.55, foot: 0.07, head: 0.1 },
};

export class BodyEngine {
  constructor(m) {
    this.m = m;
    this.TMAX = 4.6;   // largest fat-layer thickness (dm) the folds and sag stay clean at
    const nv = m.nv, base = m.base;
    this.nv = nv;
    // groups
    this.bodyQuads = m.quads.body;
    const mark = (q, arr) => { for (let i = 0; i < q.length; i++) arr[q[i]] = 1; };
    this.isBody = new Uint8Array(nv); mark(m.quads.body, this.isBody);
    this.isGen = new Uint8Array(nv); mark(m.quads.genital, this.isGen);
    // body triangles for the volume
    const q = m.quads.body, nq = q.length / 4;
    const tris = new Uint32Array(nq * 6);
    for (let i = 0; i < nq; i++) {
      const a = q[i * 4], b = q[i * 4 + 1], c = q[i * 4 + 2], d = q[i * 4 + 3];
      tris.set([a, b, c, a, c, d], i * 6);
    }
    this.tris = tris;
    // adjacency (edges of the body quads)
    const nb = Array.from({ length: nv }, () => new Set());
    for (let i = 0; i < nq; i++) for (let k = 0; k < 4; k++) {
      const a = q[i * 4 + k], b = q[i * 4 + ((k + 1) & 3)];
      nb[a].add(b); nb[b].add(a);
    }
    this.adjPtr = new Uint32Array(nv + 1);
    let tot = 0; for (let i = 0; i < nv; i++) { this.adjPtr[i] = tot; tot += nb[i].size; } this.adjPtr[nv] = tot;
    this.adj = new Uint32Array(tot);
    for (let i = 0; i < nv; i++) { let k = this.adjPtr[i]; for (const j of nb[i]) this.adj[k++] = j; }

    // rest normals (for the gravitational sag weights)
    const rn = new Float32Array(nv * 3);
    this.vertexNormals(base, rn); this.smoothVec(rn, 4); this.restN = rn;
    // eye centres
    const cen = (g) => { const s = [0, 0, 0]; const ids = new Set(m.quads[g]); for (const i of ids) for (let k = 0; k < 3; k++) s[k] += base[i * 3 + k]; return s.map(v => v / ids.size); };
    const eL = cen('l-eye'), eR = cen('r-eye');
    const F = m.fields;
    // static per-vertex weights
    this.phiM = new Float32Array(nv); this.phiF = new Float32Array(nv); this.phiC = new Float32Array(nv);
    this.sagW = new Float32Array(nv); this.fwdW = new Float32Array(nv);
    this.cellW = new Float32Array(nv);
    // abdominal dome: visceral fat pushes the whole front of the abdomen out (xiphoid to pubis, widest at the navel),
    // not a ball under the navel. Men: higher and rounder ("apple"); women: lower.
    this.domeM = new Float32Array(nv); this.domeF = new Float32Array(nv);
    const regs = Object.keys(FAT.male);
    const keepA = new Float32Array(nv), jowlA = new Float32Array(nv);
    for (let i = 0; i < nv; i++) {
      if (!this.isBody[i]) continue;
      const x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2];
      const nz = rn[i * 3 + 2], ny = rn[i * 3 + 1];
      let pm = 0, pf = 0, pc = 0;
      for (const r of regs) { pm += F[r][i] * FAT.male[r]; pf += F[r][i] * FAT.female[r]; pc += F[r][i] * FAT.child[r]; }
      this.phiC[i] = pc;
      // face: protect eyes, nose and ears; cheek/double-chin fat comes from the targets
      const dEye = Math.min(Math.hypot(x - eL[0], y - eL[1], z - eL[2]), Math.hypot(x - eR[0], y - eR[1], z - eR[2]));
      const face = F.head[i];
      const keep = 1 - face * (1 - smooth(0.5, 1.4, dEye) * smooth(6.6, 6.2, y));
      // lower cheeks, jaw and double chin gain fat (the face “sinks” into the neck fat)
      const jowl = face * smooth(6.95, 6.3, y) * smooth(0.55, 1.2, dEye) * smooth(-0.6, 0.2, z) * smooth(1.5, 1.2, z);
      keepA[i] = keep * (1 - 0.75 * F.hand[i]) * (1 - 0.75 * F.foot[i]); jowlA[i] = jowl;
      this.phiM[i] = pm; this.phiF[i] = pf;
      const front = clamp(nz, 0, 1);
      // abdominal apron (pannus): the lower belly drops and projects
      const belly = smooth(-0.6, 0.9, y) * smooth(3.3, 1.2, y) * front * (1 - F.thigh[i]) * smooth(2.5, 1.0, Math.abs(x));
      {
        const tor = clamp(1 - F.armL[i] - F.armR[i] - F.thigh[i] - F.head[i] - F.neck[i], 0, 1), fr = smooth(-0.15, 0.45, nz);
        this.domeM[i] = tor * fr * Math.exp(-(((y - 2.25) / 1.15) ** 2)) * Math.exp(-((x / 1.45) ** 4));
        this.domeF[i] = tor * fr * Math.exp(-(((y - 1.4) / 0.95) ** 2)) * Math.exp(-((x / 1.3) ** 4));
      }
      // breasts, underside of the upper arm, buttocks and flanks
      const breast = F.breast[i];
      const back = clamp(-nz, 0, 1);
      const butt = smooth(-1.4, -0.2, y) * smooth(2.8, 0.2, y) * back * (1 - F.thigh[i] * 0.5) * (0.35 + 0.65 * Math.exp(-(((Math.abs(x) - 0.75) / 0.5) ** 2)));  // sags on the buttocks, not on the sacrum
      const wing = F.upperarm[i] * clamp(-ny * 0.6 + 0.4, 0, 1);
      // flanks and the outer upper thigh sag together (a weight that ends at the thigh would leave a ring like shorts)
      const flank = (1 - F.armL[i] - F.armR[i]) * smooth(0.9, 1.8, Math.abs(x)) * smooth(-2.4, 0.2, y) * smooth(3.6, 2.2, y) * 0.5;
      const lowBack = back * smooth(4.2, 1.0, y) * smooth(-1.0, 0.5, y) * (1 - F.thigh[i]);   // the whole lower back settles a little (no lumbar shelf)
      this.sagW[i] = belly * 0.9 + breast * 0.75 + butt * 0.35 + wing * 0.45 + flank * 0.3 + lowBack * 0.12;
      this.fwdW[i] = belly * (0.25 + 0.3 * smooth(0.3, 1.6, y)) + breast * 0.15;   // the lower edge drops more than it projects (no beak)
      // cellulite: mostly the back and outer thighs and the buttocks, little on the front of the thigh
      const sideBack = clamp(0.55 - nz + 0.5 * Math.abs(rn[i * 3]), 0, 1);
      this.cellW[i] = clamp(F.thigh[i] * smooth(-4.5, -1, y) * (0.25 + 0.75 * sideBack) + butt + F.pelvis[i] * back * 0.6 + belly * 0.25, 0, 1);
    }
    // lower abdominal apron: neighbours side by side (rest space) for a sideways blend of the fat displacement, so the
    // apron's hem hangs as a broad U, like a full bag, instead of running to a point at the midline
    {
      const ids = [], wts = [];
      for (let i = 0; i < nv; i++) {
        if (!this.isBody[i]) continue;
        const x = base[i * 3], y = base[i * 3 + 1], nz = rn[i * 3 + 2];
        const w = smooth(2.6, 1.4, y) * smooth(-1.3, -0.6, y) * smooth(0.15, 0.45, nz) * smooth(2.3, 1.5, Math.abs(x)) * (1 - smooth(0.05, 0.35, F.thigh[i])) * (1 - F.armL[i] - F.armR[i]);
        if (w > 0.01) { ids.push(i); wts.push(w); }
      }
      const nb = [], nw = [], ptr = [0];
      for (const i of ids) {
        const x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2];
        for (const j of ids) {
          const dx = base[j * 3] - x, dy = base[j * 3 + 1] - y, dz = base[j * 3 + 2] - z;
          if (Math.abs(dy) > 0.2 || Math.abs(dx) > 1.0 || Math.abs(dz) > 0.7) continue;
          nb.push(j); nw.push(Math.exp(-((dx / 0.5) ** 2) - ((dy / 0.1) ** 2)));
        }
        ptr.push(nb.length);
      }
      this.apron = { ids: Uint32Array.from(ids), w: Float32Array.from(wts), nb: Uint32Array.from(nb), nw: Float32Array.from(nw), ptr: Uint32Array.from(ptr) };
    }
    // regional coefficients smoothed along the skin: gradual transitions between regions (no steps or flaps)
    {
      const a = new Float32Array(nv * 3);
      for (let i = 0; i < nv; i++) { a[i * 3] = this.phiM[i]; a[i * 3 + 1] = this.phiF[i]; a[i * 3 + 2] = this.phiC[i]; }
      this.smoothDisp(a, 40);
      for (let i = 0; i < nv; i++) {
        if (!this.isBody[i]) continue;
        this.phiM[i] = a[i * 3] * keepA[i] + jowlA[i] * 0.42;
        this.phiF[i] = a[i * 3 + 1] * keepA[i] + jowlA[i] * 0.38;
        this.phiC[i] = a[i * 3 + 2] * keepA[i] + jowlA[i] * 0.5;   // children: round, full cheeks
      }
    }
    // ---- skin folds of severe obesity (in rest coordinates; depth grows with local fat) ----
    // g = crease (pulls inward), o = lobe just above the crease (projects and drops over it).
    // 1 = appear early (apron, inframammary crease, double chin, elbow, wrist, knee)
    // 2 = only at extreme grades (“double belly”, back rolls, lymphedema cuff at the ankle, spinal groove)
    this.fg1 = new Float32Array(nv); this.fo1 = new Float32Array(nv);
    this.fg2 = new Float32Array(nv); this.fo2 = new Float32Array(nv);
    this.lymph = new Float32Array(nv); this.foA = new Float32Array(nv); this.sacral = new Float32Array(nv);
    const G_ = (sv, w) => Math.exp(-((sv / w) ** 2));
    const O_ = (sv, w) => sv > 0 ? Math.exp(-(((sv - 1.7 * w) / (1.3 * w)) ** 2)) : 0;
    const lk = this.jointCenter(base, 'l-knee'), rk = this.jointCenter(base, 'r-knee');
    for (let i = 0; i < nv; i++) {
      if (!this.isBody[i]) continue;
      const x = base[i * 3], y = base[i * 3 + 1], ax = Math.abs(x);
      const nz = rn[i * 3 + 2], nx = rn[i * 3];
      const limb = F.armL[i] + F.armR[i] + F.legL[i] + F.legR[i];
      const torso = clamp(1 - F.armL[i] - F.armR[i] - F.thigh[i] - F.shin[i] - F.foot[i] - F.head[i] - F.hand[i], 0, 1);
      const front = smooth(0.15, 0.6, nz), backS = smooth(0.6, -0.1, nz);
      const add = (kind, sv, w, k) => {
        if (!k) return;
        if (kind === 1) { this.fg1[i] += G_(sv, w) * k; this.fo1[i] += O_(sv, w) * k; }
        else { this.fg2[i] += G_(sv, w) * k; this.fo2[i] += O_(sv, w) * k; }
      };
      // abdominal apron: a “U” crease above the pubis, rising toward the iliac crests
      { const k = torso * front * smooth(2.1, 1.3, ax), sv = y - (0.42 + 0.6 * (ax / 1.5) ** 2);
        add(1, sv, 0.17, k); this.foA[i] = O_(sv, 0.17) * k; }   // the apron lobe hangs and tucks back instead of projecting
      // double belly: transverse crease at navel height
      add(2, y - (1.82 + 0.12 * (ax / 1.4) ** 2), 0.15, torso * front * smooth(1.7, 1.0, ax) * 0.7);
      // inframammary / pectoral crease
      add(1, y - (3.38 + 0.2 * ((ax - 0.95) / 0.8) ** 2), 0.15, torso * front * smooth(0.15, 0.4, ax) * smooth(2.0, 1.5, ax) * 0.55);
      // sternal tether: the chest fat of very heavy men hangs as two lobes, not one band across the chest
      add(1, ax, 0.2, torso * front * smooth(2.9, 3.4, y) * smooth(5.1, 4.5, y) * 0.3);
      // back and flank rolls (below the shoulder blades, at the waist, above the iliac crest)
      const backRoll = torso * backS * smooth(0.8, 1.2, y) * smooth(4.0, 3.6, y) * smooth(2.3, 1.4, ax);
      [[3.3, 0.4], [2.35, 0.45], [1.5, 0.32]].forEach(([yc, k]) => add(2, y - (yc - 0.5 * (ax / 1.5) ** 2), 0.16, backRoll * k * smooth(2.0, 1.1, ax) * (yc < 2 ? smooth(0.05, 0.5, ax) : 1)));   // the lowest roll fades at the spine (no star where it meets the cleft)
      // sacral fat pad: in extreme obesity the top of the natal cleft fills in (a shallow crease, not a V-shaped pit)
      this.sacral[i] = torso * backS * Math.exp(-((x / 0.45) ** 2)) * Math.exp(-(((y - 0.55) / 0.6) ** 2));
      // spinal groove
      add(2, ax, 0.3, torso * smooth(-0.5, -0.8, nz) * smooth(2.7, 3.2, y) * smooth(4.6, 4.0, y) * 0.16);   // ends above the waist roll (no V-shaped pit where they meet)
      // double chin (front) and nape roll
      add(1, y - 5.95, 0.16, (F.neck[i] + F.head[i] * smooth(6.3, 6.0, y)) * front * smooth(0.8, 0.35, ax) * 0.32);
      add(1, y - 5.9, 0.16, (F.neck[i] + F.chest[i] * smooth(5.5, 5.8, y)) * backS * smooth(0.9, 0.45, ax) * 0.3);
      // gluteal fold
      add(1, y - (-1.32 + 0.38 * ((ax - 0.55) / 0.8) ** 2), 0.15, backS * smooth(0.12, 0.35, ax) * smooth(1.6, 1.15, ax) * (1 - F.shin[i]) * 0.4);
      // limbs: elbow, wrist, knee, ankle (boundary between skin-weight fields; the proximal side drops over it)
      // (each gated by the distal field: where the proximal field only ramps up from the joint above, as the shin does
      // at the knee, the lobe term would otherwise put a ring there)
      add(1, (F.upperarm[i] - F.forearm[i]) * 0.45, 0.12, Math.min(1, (F.upperarm[i] + F.forearm[i]) * 2) * smooth(0.95, 0.6, Math.abs(F.upperarm[i] - F.forearm[i])) * smooth(0.01, 0.08, F.forearm[i]) * 0.5);
      add(1, (F.forearm[i] - F.hand[i]) * 0.4, 0.1, Math.min(1, (F.forearm[i] + F.hand[i]) * 2) * smooth(0.95, 0.6, Math.abs(F.forearm[i] - F.hand[i])) * smooth(0.01, 0.08, F.hand[i]) * 0.55);
      // knee: a crease behind it and on the inner side, not a ring all round (that read as the hem of shorts)
      add(1, (F.thigh[i] - F.shin[i]) * 0.55, 0.15, Math.min(1, (F.thigh[i] + F.shin[i]) * 2) * smooth(0.95, 0.6, Math.abs(F.thigh[i] - F.shin[i])) * smooth(0.01, 0.08, F.shin[i]) * (0.05 + 0.35 * clamp(-nz + 0.1, 0, 1) + 0.15 * clamp(-nx * Math.sign(x) * 1.2, 0, 1)));
      add(2, (F.shin[i] - F.foot[i]) * 0.45, 0.11, Math.min(1, (F.shin[i] + F.foot[i]) * 2) * smooth(0.95, 0.6, Math.abs(F.shin[i] - F.foot[i])) * smooth(0.01, 0.08, F.foot[i]) * 0.9);
      // leg lymphedema at extreme grades: column-shaped leg + medial knee fat pad
      const inner = clamp(-nx * Math.sign(x) * 1.2, 0, 1);
      const kn = x > 0 ? lk : rk;
      const dk = Math.hypot(x - kn[0], y - kn[1]);
      // lymphoedema keeps the leg a column down to the ankle and puffs the top of the foot (Stemmer sign)
      // (a smooth ramp along the whole leg, not the shin's skin weight: that steps at the knee and left a ledge there)
      this.lymph[i] = (F.legL[i] + F.legR[i]) * (1 - F.foot[i]) * smooth(-7.75, -7.25, y) * smooth(-2.6, -4.8, y) * 0.6 + F.foot[i] * smooth(0.2, 0.7, nz + 0.3) * smooth(-8.0, -7.5, y) * 0.25
        + inner * Math.exp(-((dk / 0.75) ** 2)) * 0.35 * (F.thigh[i] + F.shin[i]);
      // medial thigh lobes sag
      this.sagW[i] += F.thigh[i] * inner * smooth(-3.8, -1.5, y) * 0.35;
      void limb;
    }
    // smoothed reference thickness (for fold depth)
    const ps = (src) => { const a = new Float32Array(nv * 3); for (let i = 0; i < nv; i++) a[i * 3] = src[i]; this.smoothDispRaw(a, 6); const o = new Float32Array(nv); for (let i = 0; i < nv; i++) o[i] = a[i * 3]; return o; };
    this.phiMs = ps(this.phiM); this.phiFs = ps(this.phiF);
    { const a = new Float32Array(nv * 3); for (let i = 0; i < nv; i++) a[i * 3] = this.lymph[i]; this.smoothDispRaw(a, 12); for (let i = 0; i < nv; i++) this.lymph[i] = a[i * 3]; }
    // where the neck meets the shoulders, upper back and the underside of the jaw (see fillNeck)
    {
      const nf = new Float32Array(nv), idx = [];
      for (let i = 0; i < nv; i++) {
        if (!this.isBody[i]) continue;
        const x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2], nz = rn[i * 3 + 2];
        let w = smooth(4.4, 5.0, y) * smooth(6.75, 6.35, y) * smooth(2.7, 1.7, Math.hypot(x, z - 0.15));
        w *= clamp(1 - F.armL[i] - F.armR[i], 0, 1);
        w *= 1 - F.head[i] * Math.max(smooth(0.2, 0.5, nz) * smooth(6.12, 6.3, y), smooth(6.35, 6.55, y));   // not the chin, lips or ears
        if (w > 0.01) { nf[i] = w; idx.push(i); }
      }
      this.neckFillW = nf; this.neckFillIdx = Uint32Array.from(idx);
    }
    // landmarks: nipples (most forward breast vertex per side) and navel (deepest point of the front midline)
    this.nipIdx = [1, -1].map(sd => { let z = -1e9, id = -1; for (let i = 0; i < nv; i++) if (this.isBody[i] && F.breast[i] > 0.3 && base[i * 3] * sd > 0 && base[i * 3 + 2] > z) { z = base[i * 3 + 2]; id = i; } return id; });
    {
      let z = 1e9, id = -1;
      for (let i = 0; i < nv; i++) { const y = base[i * 3 + 1]; if (this.isBody[i] && Math.abs(base[i * 3]) < 0.03 && base[i * 3 + 2] > 0.3 && y > 1.5 && y < 2.1 && base[i * 3 + 2] < z) { z = base[i * 3 + 2]; id = i; } }
      this.navIdx = id;
      const c = [base[id * 3], base[id * 3 + 1], base[id * 3 + 2]], idx = [];
      this.navDome = new Float32Array(nv); this.navCore = new Float32Array(nv);
      for (let i = 0; i < nv; i++) {
        if (!this.isBody[i] || rn[i * 3 + 2] < 0.2) continue;
        const d = Math.hypot(base[i * 3] - c[0], base[i * 3 + 1] - c[1], base[i * 3 + 2] - c[2]);
        if (d > 0.45) continue;
        this.navDome[i] = Math.exp(-((d / 0.15) ** 2)); this.navCore[i] = Math.exp(-((d / 0.06) ** 2)); idx.push(i);
      }
      this.navIds = Uint32Array.from(idx);
    }
    // rest area per vertex (stretch marks)
    this.restArea = new Float32Array(nv); this.vertexArea(base, this.restArea);
    // measuring rings (tape measure) — waist and hip (largest gluteal projection)
    this.waistRing = this.ring(2.1, 0.12);   // between the last rib and the iliac crest (WHO)
    this.hipRing = this.ring(-0.4, 0.12);
    this.tmpN = new Float32Array(nv * 3);
    this.tmpN2 = new Float32Array(nv * 3);
    // arm posing: forearm+hand weights per side, hand vertices, and sample points for the trunk collision test
    this.foreW = [new Float32Array(nv), new Float32Array(nv)];
    this.handIdx = [[], []]; this.armSamples = [[], []]; this.upSamples = [[], []]; this.obstacle = [];
    this.armAlong = new Float32Array(nv); this.armVerts = [[], []];
    this.shinW = [new Float32Array(nv), new Float32Array(nv)];
    const jS = [this.jointCenter(base, 'l-shoulder'), this.jointCenter(base, 'r-shoulder')], jE = [this.jointCenter(base, 'l-elbow'), this.jointCenter(base, 'r-elbow')];
    for (let i = 0; i < nv; i++) {
      if (!this.isBody[i]) continue;
      const side = base[i * 3] > 0 ? 0 : 1, arm = side ? F.armR[i] : F.armL[i];
      this.foreW[side][i] = Math.min(1, F.forearm[i] + F.hand[i]) * arm;
      if (F.hand[i] > 0.6 && arm > 0.9) this.handIdx[side].push(i);
      if (arm > 0.95 && F.forearm[i] + F.hand[i] > 0.5 && (i % 3 === 0)) {
        // allowed overlap (dm): the soft forearm may press a little on the trunk, the hand may not
        this.armSamples[side].push(i, 0.1 * F.forearm[i]);
      }
      if (arm > 0.95 && F.upperarm[i] > 0.6 && (i % 2 === 0)) {
        const a = jS[side], b = jE[side], L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 + (b[2] - a[2]) ** 2;
        const t = ((base[i * 3] - a[0]) * (b[0] - a[0]) + (base[i * 3 + 1] - a[1]) * (b[1] - a[1]) + (base[i * 3 + 2] - a[2]) * (b[2] - a[2])) / L2;
        if (t > 0.45) this.upSamples[side].push(i);
      }
      if (arm > 0.5) {
        // 0 at the shoulder, 1 at the elbow, 1.5 on the forearm and hand
        const a = jS[side], b = jE[side], L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 + (b[2] - a[2]) ** 2;
        const t = ((base[i * 3] - a[0]) * (b[0] - a[0]) + (base[i * 3 + 1] - a[1]) * (b[1] - a[1]) + (base[i * 3 + 2] - a[2]) * (b[2] - a[2])) / L2;
        this.armAlong[i] = F.forearm[i] + F.hand[i] > 0.5 ? 1.5 : clamp(t, 0, 1.2);
        if (this.armAlong[i] > 0.3) this.armVerts[side].push(i);
      }
      const leg = side ? F.legR[i] : F.legL[i];
      this.shinW[side][i] = Math.min(1, F.shin[i] + F.foot[i]) * leg;
      if (F.armL[i] + F.armR[i] < 0.02 && F.head[i] < 0.5 && (i % 2 === 0)) this.obstacle.push(i);
    }
    this.envR = new Float32Array(160 * 48);
    // wrist ring (where the forearm turns into the hand), for the hand pose
    this.wristIdx = [[], []];
    for (let i = 0; i < nv; i++) {
      if (!this.isBody[i]) continue;
      const side = base[i * 3] > 0 ? 0 : 1, arm = side ? F.armR[i] : F.armL[i];
      if (arm > 0.9 && F.hand[i] > 0.3 && F.hand[i] < 0.7) this.wristIdx[side].push(i);
    }
    // anchors for the external genitalia (rest coordinates, dm): penile root on the pubis, scrotal neck below it
    this.pubicIdx = []; this.scrotIdx = []; this.monsIdx = [];
    for (let i = 0; i < nv; i++) {
      if (!this.isBody[i]) continue;
      const x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2];
      if (Math.abs(x) < 0.2 && y > -0.18 && y < 0.12 && z > 1.0) this.pubicIdx.push(i);
      if (Math.abs(x) < 0.22 && y < -0.3 && y > -0.48 && z > 0.55 && z < 0.95) this.scrotIdx.push(i);
      if (Math.abs(x) < 0.45 && y > -0.05 && y < 0.75 && z > 1.0) this.monsIdx.push(i);
    }
  }

  // relaxed standing: the base mesh holds the forearms ~45° forward; bring them to ~12° so the hands hang by the thighs
  relaxElbows(P) {
    for (const side of [0, 1]) {
      const c = this.jointCenter(P, side ? 'r-elbow' : 'l-elbow');
      let y = 0, z = 0; const H = this.handIdx[side];
      for (const i of H) { y += P[i * 3 + 1]; z += P[i * 3 + 2]; }
      y = y / H.length - c[1]; z = z / H.length - c[2];
      const cur = Math.atan2(z, -y), target = 0.21;
      // (rotateX: positive swings a hanging limb forward, so the forearm is brought down with a negative angle)
      if (cur > target) this.rotateX(P, this.foreW[side], c, -(cur - target));
    }
  }

  // Relaxed hands: the forearm turns so the palm faces the body (thumb forward), and the fingers curl gently toward
  // the palm, as a hand hangs when its muscles are at rest. The base mesh holds open, spread hands with the palms
  // turned forward, which reads as a gesture (reaching out to someone) rather than a body at rest.
  poseHands(P, curl = 1.0) {
    const cen = (S) => { const c = [0, 0, 0]; for (const i of S) { c[0] += P[i * 3]; c[1] += P[i * 3 + 1]; c[2] += P[i * 3 + 2]; } return c.map(v => v / S.length); };
    const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const rot = (v, k, ang) => {   // Rodrigues
      const c = Math.cos(ang), s = Math.sin(ang), kv = cross(k, v), kd = dot(k, v);
      return [v[0] * c + kv[0] * s + k[0] * kd * (1 - c), v[1] * c + kv[1] * s + k[1] * kd * (1 - c), v[2] * c + kv[2] * s + k[2] * kd * (1 - c)];
    };
    for (const side of [0, 1]) {
      const H = this.handIdx[side], Wr = cen(this.wristIdx[side]), El = this.jointCenter(P, side ? 'r-elbow' : 'l-elbow');
      const Hc = cen(H);
      // palm normal: the direction of least spread of the hand's vertices (inverse power iteration on the covariance)
      const C = [0, 0, 0, 0, 0, 0];
      for (const i of H) { const x = P[i * 3] - Hc[0], y = P[i * 3 + 1] - Hc[1], z = P[i * 3 + 2] - Hc[2]; C[0] += x * x; C[1] += y * y; C[2] += z * z; C[3] += x * y; C[4] += x * z; C[5] += y * z; }
      const M = [[C[0], C[3], C[4]], [C[3], C[1], C[5]], [C[4], C[5], C[2]]];
      const det = M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
      const inv = [
        [(M[1][1] * M[2][2] - M[1][2] * M[2][1]) / det, (M[0][2] * M[2][1] - M[0][1] * M[2][2]) / det, (M[0][1] * M[1][2] - M[0][2] * M[1][1]) / det],
        [(M[1][2] * M[2][0] - M[1][0] * M[2][2]) / det, (M[0][0] * M[2][2] - M[0][2] * M[2][0]) / det, (M[0][2] * M[1][0] - M[0][0] * M[1][2]) / det],
        [(M[1][0] * M[2][1] - M[1][1] * M[2][0]) / det, (M[0][1] * M[2][0] - M[0][0] * M[2][1]) / det, (M[0][0] * M[1][1] - M[0][1] * M[1][0]) / det]];
      let p = [0.3, 0.5, 0.8];
      for (let it = 0; it < 12; it++) p = norm([dot(inv[0], p), dot(inv[1], p), dot(inv[2], p)]);
      const a = norm([Wr[0] - El[0], Wr[1] - El[1], Wr[2] - El[2]]), Lf = Math.hypot(Wr[0] - El[0], Wr[1] - El[1], Wr[2] - El[2]);
      let u = norm([Hc[0] - Wr[0], Hc[1] - Wr[1], Hc[2] - Wr[2]]);
      // which side is the palm: the base mesh's fingers are slightly flexed, so the fingertips lie on the palm side of
      // the hand's mid-plane. (This test had the sign the wrong way round: the forearm was turned so that the palms
      // faced backward and out, and the finger curl bent the fingers back, splayed, instead of toward the palm.)
      let tip = H[0], td = -1e9; for (const i of H) { const d = (P[i * 3] - Wr[0]) * u[0] + (P[i * 3 + 1] - Wr[1]) * u[1] + (P[i * 3 + 2] - Wr[2]) * u[2]; if (d > td) { td = d; tip = i; } }
      if ((P[tip * 3] - Hc[0]) * p[0] + (P[tip * 3 + 1] - Hc[1]) * p[1] + (P[tip * 3 + 2] - Hc[2]) * p[2] < 0) p = [-p[0], -p[1], -p[2]];
      // target: the palm faces the thigh, barely backward (thumb forward), perpendicular to the forearm
      const sx = side ? 1 : -1;
      let t = [sx, 0, -0.12]; const ta = dot(t, a); t = norm([t[0] - ta * a[0], t[1] - ta * a[1], t[2] - ta * a[2]]);
      const pa = dot(p, a); const pp = norm([p[0] - pa * a[0], p[1] - pa * a[1], p[2] - pa * a[2]]);
      let phi = Math.atan2(dot(cross(pp, t), a), dot(pp, t));
      phi = clamp(phi, -1.7, 1.7);
      // the turn is spread along the forearm (radius rolling over the ulna): none at the elbow, all of it at the wrist
      const fw = this.foreW[side], FI = this.foreIdx || (this.foreIdx = [0, 1].map(sd => Uint32Array.from(this.foreW[sd].reduce((l, w, i) => (w && l.push(i), l), []))));
      const ids = FI[side], ax = a[0], ay = a[1], az = a[2];
      if (Math.abs(phi) > 0.01) for (const i of ids) {
        const vx = P[i * 3] - El[0], vy = P[i * 3 + 1] - El[1], vz = P[i * 3 + 2] - El[2], kd = vx * ax + vy * ay + vz * az;
        const w = fw[i] * smooth(0.05, 1.0, kd / Lf);
        if (!w) continue;
        const an = phi * w, c = Math.cos(an), sn = Math.sin(an);
        const cx = ay * vz - az * vy, cy = az * vx - ax * vz, cz = ax * vy - ay * vx;
        P[i * 3] = El[0] + vx * c + cx * sn + ax * kd * (1 - c);
        P[i * 3 + 1] = El[1] + vy * c + cy * sn + ay * kd * (1 - c);
        P[i * 3 + 2] = El[2] + vz * c + cz * sn + az * kd * (1 - c);
      }
      if (!curl) continue;
      p = rot(p, a, phi);
      const Wr2 = cen(this.wristIdx[side]), Hc2 = cen(H);
      u = norm([Hc2[0] - Wr2[0], Hc2[1] - Wr2[1], Hc2[2] - Wr2[2]]);
      const pu = dot(p, u); p = norm([p[0] - pu * u[0], p[1] - pu * u[1], p[2] - pu * u[2]]);
      let Lh = 0; for (const i of H) Lh = Math.max(Lh, (P[i * 3] - Wr2[0]) * u[0] + (P[i * 3 + 1] - Wr2[1]) * u[1] + (P[i * 3 + 2] - Wr2[2]) * u[2]);
      const kd = 0.48 * Lh, K = [Wr2[0] + u[0] * kd, Wr2[1] + u[1] * kd, Wr2[2] + u[2] * kd], kap = curl / (Lh - kd);
      for (const i of ids) {
        const vx = P[i * 3] - K[0], vy = P[i * 3 + 1] - K[1], vz = P[i * 3 + 2] - K[2], d = vx * u[0] + vy * u[1] + vz * u[2];
        if (d <= 0) continue;
        const h = vx * p[0] + vy * p[1] + vz * p[2], th = kap * d, R = 1 / kap - h, st = Math.sin(th), ct = Math.cos(th);
        for (let k = 0; k < 3; k++) {
          const vk = k === 0 ? vx : k === 1 ? vy : vz;
          P[i * 3 + k] = K[k] + (vk - d * u[k] - h * p[k]) + p[k] / kap + R * (st * u[k] - ct * p[k]);
        }
      }
    }
  }

  // Envelope of the non-arm body: largest radius from the trunk axis per (height, angle) bin.
  buildEnvelope(P) {
    const NB = 48, YB = 160, y0 = -9, dy = 0.1, env = this.envR;
    env.fill(0);
    let cz = 0; for (const i of this.obstacle) cz += P[i * 3 + 2]; cz /= this.obstacle.length;
    for (const i of this.obstacle) {
      const x = P[i * 3], z = P[i * 3 + 2] - cz, yb = Math.floor((P[i * 3 + 1] - y0) / dy);
      if (yb < 0 || yb >= YB) continue;
      const r = Math.hypot(x, z), ab = ((Math.floor((Math.atan2(z, x) + Math.PI) / (2 * Math.PI) * NB) % NB) + NB) % NB;
      const k = yb * NB + ab; if (r > env[k]) env[k] = r;
    }
    // wide = 1: max over the neighbouring angle bins too (conservative, for the pose search)
    const look = (x, y, z, wide = 1) => {
      const yb = Math.floor((y - y0) / dy); if (yb < 1 || yb >= YB - 1) return 0;
      const ab = ((Math.floor((Math.atan2(z - cz, x) + Math.PI) / (2 * Math.PI) * NB) % NB) + NB) % NB;
      let r = 0;
      for (let a = -1; a <= 1; a++) for (let b = -wide; b <= wide; b++) { const v = env[(yb + a) * NB + ((ab + b + NB) % NB)]; if (v > r) r = v; }
      return r;
    };
    return { cz, look };
  }

  // Arms rest against the body instead of floating. Soft tissue is pressed between arm and trunk, so in obesity the
  // arm's axis only has to stay half an arm's thickness outside the trunk (a full thickness when lean): (1) the shoulder abducts until the
  // upper-arm axis is there; (2) the elbow turns the forearm toward the body until its axis is there too (or away,
  // if it would pass through). The second pass then flattens the arm where it presses on the trunk (contactArms).
  clearArms(P, maxTh = 1.15, soft = 0, flex = 0) {
    const { cz, look } = this.buildEnvelope(P);
    const cen = (S, stride) => { const c = [0, 0, 0]; let n = 0; for (let k = 0; k < S.length; k += stride) { const i = S[k]; c[0] += P[i * 3]; c[1] += P[i * 3 + 1]; c[2] += P[i * 3 + 2]; n++; } return c.map(v => v / n); };
    const radius = (S, stride, c, j) => {   // mean distance of the samples from the axis joint→c
      const ax = [c[0] - j[0], c[1] - j[1], c[2] - j[2]], L = Math.hypot(...ax) || 1; ax[0] /= L; ax[1] /= L; ax[2] /= L;
      let d = 0, n = 0;
      for (let k = 0; k < S.length; k += stride) {
        const i = S[k], v = [P[i * 3] - c[0], P[i * 3 + 1] - c[1], P[i * 3 + 2] - c[2]], t = v[0] * ax[0] + v[1] * ax[1] + v[2] * ax[2];
        d += Math.hypot(v[0] - t * ax[0], v[1] - t * ax[1], v[2] - t * ax[2]); n++;
      }
      return d / n;
    };
    // is point p, rotated by ang about c in the frontal plane, deeper than `margin` inside the trunk?
    const inside = (p, c, ang, margin, wide = 1) => {
      const cs = Math.cos(ang), sn = Math.sin(ang), x = p[0] - c[0], y = p[1] - c[1];
      const rx = cs * x - sn * y + c[0], ry = sn * x + cs * y + c[1], e = look(rx, ry, p[2], wide);
      return e > 0 && Math.hypot(rx, p[2] - cz) < e - margin;
    };
    const out = [0, 0, 0, 0, 0, 0];
    for (const side of [0, 1]) {
      const sg = side ? -1 : 1, c = this.jointCenter(P, side ? 'r-shoulder' : 'l-shoulder');
      const U = this.upSamples[side], cu = cen(U, 1), ce0 = this.jointCenter(P, side ? 'r-elbow' : 'l-elbow');
      // clearance of the axis: a full arm radius when lean (no overlap), half of it when fat can be compressed
      const mU = -(1 - 0.5 * soft) * radius(U, 1, cu, c);
      let th = 0;
      while (th < maxTh && (inside(cu, c, sg * th, mU) || inside(ce0, c, sg * th, mU))) th += 0.02;
      if (th > 0) this.rotateZ(P, side ? 'armR' : 'armL', c, sg * th);
      const ce = this.jointCenter(P, side ? 'r-elbow' : 'l-elbow'), S = this.armSamples[side], H = this.handIdx[side];
      let cf = cen(S, 2), ch = cen(H, 1);
      // forearm and hand hang by the hip and thigh, close to the skin (gravity), not held out from them
      const mF = -(0.6 - 0.3 * soft) * radius(S, 2, cf, ce), mH = -0.06;
      // very wide hips: the forearms come forward until they meet the side of the belly, as heavy people hold
      // them, instead of lying sideways on the hip rolls
      let fl = 0;
      if (flex) {
        const rx = (p, a) => { const y = p[1] - ce[1], z = p[2] - ce[2], cs = Math.cos(a), sn = Math.sin(a); return [p[0], ce[1] + cs * y + sn * z, ce[2] - sn * y + cs * z]; };
        const hitX = (a) => inside(rx(cf, a), ce, 0, mF) || inside(rx(ch, a), ce, 0, mH);
        // at most until the forearm is near horizontal (it already points forward-down in the rest pose); a forearm
        // the fat has pushed forward and up is lowered instead, until it lies on the belly
        // (kept to about 40° from vertical: further, the forearms stuck out in front of the belly)
        const a0 = Math.atan2(cf[2] - ce[2], ce[1] - cf[1]), fmax = clamp(0.7 - a0, 0, flex);
        if (!hitX(0)) {
          if (fmax > 0) { while (fl + 0.04 <= fmax && !hitX(fl + 0.04)) fl += 0.04; }
          else if (a0 > 1.25) { const lo = -flex * (a0 - 0.7); while (fl - 0.04 >= lo && !hitX(fl - 0.04)) fl -= 0.04; }
        }
        if (fl) { this.rotateX(P, this.foreW[side], ce, fl); cf = cen(S, 2); ch = cen(H, 1); }
      }
      out[4 + side] = fl;
      const hit = (ang) => inside(cf, ce, ang, mF, 0) || inside(ch, ce, ang, mH, 0);
      // the forearm hangs plumb from the elbow (gravity), whatever angle the upper arm takes over the trunk's fat;
      // only where the hip or belly is in the way does it lie against them, turned out just enough to clear.
      // (Turning it in until it touched the hip gave a hands-on-hips stance with the elbows out.)
      const out0 = Math.atan2(sg * (ch[0] - ce[0]), ce[1] - ch[1]);
      let ph = clamp(-out0, -0.9, 0.9);
      while (ph < 0.9 && hit(sg * ph)) ph += 0.02;
      if (ph) this.rotateZ(P, this.foreW[side], ce, sg * ph);
      out[side] = th; out[side + 2] = ph;
    }
    return out;
  }

  // Where the posed arm presses into the trunk, flatten it onto the trunk surface (soft contact) instead of
  // letting it pass through: push inside vertices out to the envelope, relax them, push again.
  contactArms(P) {
    const { cz, look } = this.buildEnvelope(P);
    const F = this.m.fields, gap = 0.03;
    for (const side of [0, 1]) {
      const V = this.armVerts[side];
      const w = V.map(i => smooth(0.3, 0.6, this.armAlong[i]) * (1 - 0.6 * F.hand[i]));
      const push = () => {
        let moved = 0;
        for (let k = 0; k < V.length; k++) {
          const i = V[k], x = P[i * 3], z = P[i * 3 + 2] - cz, e = look(x, P[i * 3 + 1], P[i * 3 + 2], 0);
          if (!e) continue;
          const r = Math.hypot(x, z); if (r >= e + gap || r < 1e-4) continue;
          const d = (e + gap - r) * w[k]; P[i * 3] += x / r * d; P[i * 3 + 2] += z / r * d; moved++;
        }
        return moved;
      };
      if (!push()) continue;
      // relax the pressed region a little so the contact patch is smooth, then enforce the contact again
      const tmp = new Float32Array(V.length * 3), adj = this.adj, ptr = this.adjPtr;
      for (let it = 0; it < 2; it++) {
        for (let k = 0; k < V.length; k++) {
          const i = V[k]; let sx = 0, sy = 0, sz = 0, n = 0;
          for (let a = ptr[i]; a < ptr[i + 1]; a++) { const j = adj[a]; sx += P[j * 3]; sy += P[j * 3 + 1]; sz += P[j * 3 + 2]; n++; }
          const t = 0.5 * w[k];
          tmp[k * 3] = P[i * 3] + (sx / n - P[i * 3]) * t; tmp[k * 3 + 1] = P[i * 3 + 1] + (sy / n - P[i * 3 + 1]) * t; tmp[k * 3 + 2] = P[i * 3 + 2] + (sz / n - P[i * 3 + 2]) * t;
        }
        for (let k = 0; k < V.length; k++) { const i = V[k]; P[i * 3] = tmp[k * 3]; P[i * 3 + 1] = tmp[k * 3 + 1]; P[i * 3 + 2] = tmp[k * 3 + 2]; }
        push();
      }
    }
  }

  ring(y0, tol) {
    const b = this.m.base, F = this.m.fields, out = [];
    for (let i = 0; i < this.nv; i++) {
      if (!this.isBody[i]) continue;
      if (Math.abs(b[i * 3 + 1] - y0) < tol && F.armL[i] + F.armR[i] < 0.05 && F.hand[i] < 0.01) out.push(i);
    }
    return new Uint32Array(out);
  }

  vertexNormals(P, out) {
    out.fill(0);
    const q = this.bodyQuads, nq = q.length / 4;
    for (let i = 0; i < nq; i++) {
      const a = q[i * 4] * 3, b = q[i * 4 + 1] * 3, c = q[i * 4 + 2] * 3, d = q[i * 4 + 3] * 3;
      // quad normal from its diagonals
      const ux = P[c] - P[a], uy = P[c + 1] - P[a + 1], uz = P[c + 2] - P[a + 2];
      const vx = P[d] - P[b], vy = P[d + 1] - P[b + 1], vz = P[d + 2] - P[b + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const k of [a, b, c, d]) { out[k] += nx; out[k + 1] += ny; out[k + 2] += nz; }
    }
    this.normalize(out);
  }
  normalize(n) {
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
    }
  }
  smoothVec(n, iters) {
    const tmp = new Float32Array(n.length), p = this.adjPtr, a = this.adj;
    for (let it = 0; it < iters; it++) {
      for (let i = 0; i < this.nv; i++) {
        let x = n[i * 3], y = n[i * 3 + 1], z = n[i * 3 + 2];
        for (let k = p[i]; k < p[i + 1]; k++) { const j = a[k] * 3; x += n[j]; y += n[j + 1]; z += n[j + 2]; }
        tmp[i * 3] = x; tmp[i * 3 + 1] = y; tmp[i * 3 + 2] = z;
      }
      n.set(tmp); this.normalize(n);
    }
  }

  smoothDispRaw(D, iters) { return this.smoothDisp(D, iters); }
  vertexArea(P, out) {
    out.fill(0);
    const q = this.bodyQuads, nq = q.length / 4;
    for (let f = 0; f < nq; f++) {
      const a = q[f * 4] * 3, b = q[f * 4 + 1] * 3, c = q[f * 4 + 2] * 3, d = q[f * 4 + 3] * 3;
      const ux = P[c] - P[a], uy = P[c + 1] - P[a + 1], uz = P[c + 2] - P[a + 2];
      const vx = P[d] - P[b], vy = P[d + 1] - P[b + 1], vz = P[d + 2] - P[b + 2];
      const ar = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 4;
      out[a / 3] += ar; out[b / 3] += ar; out[c / 3] += ar; out[d / 3] += ar;
    }
  }
  // local concavity (dm): >0 in folds and creases — used as per-vertex ambient occlusion
  cavity(P, out, iters = 6) {
    const nv = this.nv, n = this.tmpC || (this.tmpC = new Float32Array(nv * 3)), S = this.tmpC2 || (this.tmpC2 = new Float32Array(nv * 3));
    this.vertexNormals(P, n);
    S.set(P);
    const tmp = new Float32Array(nv * 3), p = this.adjPtr, a = this.adj;
    for (let it = 0; it < iters; it++) {
      for (let i = 0; i < nv; i++) {
        const deg = p[i + 1] - p[i];
        if (!deg) { tmp[i * 3] = S[i * 3]; tmp[i * 3 + 1] = S[i * 3 + 1]; tmp[i * 3 + 2] = S[i * 3 + 2]; continue; }
        let x = 0, y = 0, z = 0;
        for (let k = p[i]; k < p[i + 1]; k++) { const j = a[k] * 3; x += S[j]; y += S[j + 1]; z += S[j + 2]; }
        tmp[i * 3] = x / deg; tmp[i * 3 + 1] = y / deg; tmp[i * 3 + 2] = z / deg;
      }
      S.set(tmp);
    }
    for (let i = 0; i < nv; i++) {
      out[i] = this.isBody[i] ? (S[i * 3] - P[i * 3]) * n[i * 3] + (S[i * 3 + 1] - P[i * 3 + 1]) * n[i * 3 + 1] + (S[i * 3 + 2] - P[i * 3 + 2]) * n[i * 3 + 2] : 0;
    }
  }
  smoothDisp(D, iters) { // average with neighbours: rounds folds without losing meaningful volume
    const tmp = this.tmpS || (this.tmpS = new Float32Array(D.length)), p = this.adjPtr, a = this.adj;
    for (let it = 0; it < iters; it++) {
      for (let i = 0; i < this.nv; i++) {
        const deg = p[i + 1] - p[i];
        if (!deg) { tmp[i * 3] = D[i * 3]; tmp[i * 3 + 1] = D[i * 3 + 1]; tmp[i * 3 + 2] = D[i * 3 + 2]; continue; }
        let x = D[i * 3] * deg, y = D[i * 3 + 1] * deg, z = D[i * 3 + 2] * deg;
        for (let k = p[i]; k < p[i + 1]; k++) { const j = a[k] * 3; x += D[j]; y += D[j + 1]; z += D[j + 2]; }
        tmp[i * 3] = x / (2 * deg); tmp[i * 3 + 1] = y / (2 * deg); tmp[i * 3 + 2] = z / (2 * deg);
      }
      D.set(tmp);
    }
  }
  addT(out, name, w) {
    if (!w) return;
    const t = this.m.targets[name]; if (!t) return;
    const idx = t.idx, d = t.d;
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k] * 3;
      out[i] += d[k * 3] * w; out[i + 1] += d[k * 3 + 1] * w; out[i + 2] += d[k * 3 + 2] * w;
    }
  }
  jointCenter(P, name) {
    const ids = this.m.joints[name]; const c = [0, 0, 0];
    for (const i of ids) { c[0] += P[i * 3]; c[1] += P[i * 3 + 1]; c[2] += P[i * 3 + 2]; }
    return c.map(v => v / ids.length);
  }
  rotateZ(P, field, c, ang) {
    if (!ang) return;
    const cs = Math.cos(ang), sn = Math.sin(ang), w = typeof field === 'string' ? this.m.fields[field] : field;
    for (let i = 0; i < this.nv; i++) {
      const wi = w[i]; if (!wi) continue;
      const x = P[i * 3] - c[0], y = P[i * 3 + 1] - c[1];
      const rx = cs * x - sn * y, ry = sn * x + cs * y;
      P[i * 3] += (rx - x) * wi; P[i * 3 + 1] += (ry - y) * wi;
    }
  }

  // rotation in the sagittal plane about c (positive: a limb hanging down swings forward)
  rotateX(P, field, c, ang) {
    if (!ang) return;
    const cs = Math.cos(ang), sn = Math.sin(ang), w = typeof field === 'string' ? this.m.fields[field] : field;
    for (let i = 0; i < this.nv; i++) {
      const wi = w[i]; if (!wi) continue;
      const y = P[i * 3 + 1] - c[1], z = P[i * 3 + 2] - c[2];
      const ry = cs * y + sn * z, rz = -sn * y + cs * z;
      P[i * 3 + 1] += (ry - y) * wi; P[i * 3 + 2] += (rz - z) * wi;
    }
  }

  // s: {sex: 0|1 (1 = male), age: 0..1 (MakeHuman parameter), f: fat (0 thin, .5 average, 1 MakeHuman obese, >1 excess)}
  // Two passes: the first finds how far the arms must move to rest against the fattened trunk; the second poses
  // them first and grows the fat around the posed arms, so the chest is not dragged along with a raised arm.
  evaluate(s, out) {
    if (s.fast || s.noCollide || s.pose) return this.evaluate1(s, out);
    const r = this.evaluate1({ ...s, fast: true }, out);
    if (!r.clear.some(v => Math.abs(v) > 0.03)) return r;
    // lean bodies: the first pass already left the arms posed in place (clearArms works on its output) and there is
    // no fat layer to grow round them, so a second pass would give the same body
    if (r.T < 0.2 && !(r.X > 0)) return r;
    return this.evaluate1({ ...s, pose: r.clear }, out);
  }

  evaluate1(s, out) {
    const m = this.m, nv = this.nv;
    out.set(m.base);
    const G = s.sex, A = ageVals(s.age), f = s.f;
    const wp = clamp(f, 0, 1);
    const e = Math.max(0, f - 1);                     // excess beyond MakeHuman's “maxweight”
    const lean = Math.max(0, -f);                     // deficit below “minweight”
    const minW = Math.max(0, 1 - 2 * wp) + cap(lean, 0.7) * 0.9;
    const maxW = Math.max(0, 2 * wp - 1) + cap(e, 0.55);
    for (const [g, gv] of [['female', 1 - G], ['male', G]]) {
      if (!gv) continue;
      for (const a of ['baby', 'child', 'young', 'old']) {
        const av = A[a]; if (!av) continue;
        this.addT(out, `race-${g}-${a}`, gv * av);
        this.addT(out, `u-${g}-${a}-minweight`, gv * av * minW);
        this.addT(out, `u-${g}-${a}-maxweight`, gv * av * maxW);
        if (s.face) { this.addT(out, `rA-${g}-${a}`, gv * av * s.face.rA); this.addT(out, `rS-${g}-${a}`, gv * av * s.face.rS); }
      }
    }
    if (s.face) {
      // children's features are smaller and less individual: weaker blend
      const fk = clamp(A.young + A.old + 0.6 * A.child + 0.3 * A.baby, 0, 1);
      for (const [n, w] of s.face.feat) this.addT(out, n, w * fk);
    }
    const adult = A.young + A.old + A.child * 0.15;
    const grown = clamp(adult / 0.6, 0, 1);            // 0 = child, 1 = adult body
    const uC = 1 - grown;                              // weight of the paediatric fat pattern
    let ylo = Infinity, yhi = -Infinity;
    for (let i = 0; i < nv; i++) if (this.isBody[i]) { const y = out[i * 3 + 1]; if (y < ylo) ylo = y; if (y > yhi) yhi = y; }
    const sz = clamp((yhi - ylo) / 17.0, 0.35, 1.1);
    const fem = 1 - G;
    // breasts (female): volume and ptosis follow fat and age
    if (fem && adult) {
      const cup = clamp((f - 0.42) * 1.05, -0.1, 1.15), sag = clamp((f - 0.55) * 0.8, 0, 0.9) + A.old * 0.5;
      const mw = clamp(maxW, 0, 1);
      const k = fem * adult;
      this.addT(out, 'breast-maxweight-maxcup-averagefirmness', k * cup * mw);
      this.addT(out, 'breast-averageweight-maxcup-averagefirmness', k * cup * (1 - mw));
      this.addT(out, 'breast-maxweight-averagecup-minfirmness', k * sag * mw);
      this.addT(out, 'breast-averageweight-averagecup-minfirmness', k * sag * (1 - mw));
      this.addT(out, 'breastdown', k * cap(e, 0.8) * 0.7);
    }
    // double chin and cheeks start before the excess
    const pre = smooth(0.62, 1.0, f);
    this.addT(out, 'doublechin', Math.min(1, pre * 0.5 + cap(e, 1.0) * 0.6) * adult);   // the rest of the double chin comes from the fat layer (avoids a “beak”)
    this.addT(out, 'cheeks', pre * 0.35 + cap(e, 0.9) * 0.8);
    this.addT(out, 'stomachtone', (A.old * 0.5 + pre * 0.3 + cap(e, 0.6) * 0.5) * (G ? 0.4 : 1));   // men: firm visceral belly, little hanging
    if (lean) { // extreme thinness: cheeks and buttocks hollow out
      this.addT(out, 'cheeks', -cap(lean, 1) * 0.9);
      this.addT(out, 'buttocks', -cap(lean, 1) * 0.8);
      this.addT(out, 'upperlegfat', -cap(lean, 1) * 0.6);
      this.addT(out, 'upperarmfat', -cap(lean, 1) * 0.6);
    }
    // regional excess (anatomical measurement targets)
    if (e > 0) {
      const ex = (c, k) => cap(e, c) * k;
      const male = G, female = fem;
      // children: much less of the forward "belly ball", more thighs, buttocks, arms, chest and neck
      const kb = 0.2 + 0.8 * grown * grown, kp = 1 + 0.4 * uC;
      this.addT(out, 'waist', ex(1.2, (0.75 + 0.3 * male) * (0.55 + 0.45 * grown)));
      this.addT(out, 'pregnant', ex(1.1, (0.45 - 0.17 * male) * kb * kb));   // only a little: alone it makes a ball under the navel
      this.addT(out, 'hips', ex(1.2, (0.55 + 0.45 * female) * kp));
      this.addT(out, 'buttocks', ex(1.0, (0.5 + 0.5 * female) * kp));
      this.addT(out, 'thigh', ex(1.2, (0.6 + 0.35 * female) * kp));
      this.addT(out, 'upperlegfat', ex(1.0, 0.7 * kp));
      this.addT(out, 'upperarm', ex(1.0, 0.65 * kp));
      this.addT(out, 'upperarmfat', ex(1.0, 0.75 * kp));
      this.addT(out, 'lowerarmfat', ex(1.0, 0.45 * kp));
      this.addT(out, 'neck', ex(1.0, 0.6 * kp));
      this.addT(out, 'calf', ex(1.0, 0.45));
      this.addT(out, 'lowerlegfat', ex(1.0, 0.6));
      this.addT(out, 'knee', ex(1.0, 0.45));
      this.addT(out, 'ankle', ex(1.0, 0.35));
      this.addT(out, 'bust', ex(1.0, 0.4 * (1 + 0.6 * uC)));
      this.addT(out, 'underbust', ex(1.0, 0.45));
      this.addT(out, 'torsodepth', ex(1.2, 0.35 * (0.6 + 0.4 * grown)));
      this.addT(out, 'hipwide', ex(1.0, 0.25 + 0.25 * female));
    }
    {
      // abdominal dome (dm at its peak): starts with overweight, larger in men and with age (visceral fat)
      const dA = (0.62 * G + 0.28 * fem) * (cap(e, 1.6) * (0.75 + 0.45 * A.old) + pre * 0.12 * G) * (0.2 + 0.8 * grown * grown);
      if (dA > 0) {
        const W = G ? this.domeM : this.domeF, rn = this.restN;
        for (let i = 0; i < nv; i++) {
          const w = W[i] * dA; if (!w) continue;
          out[i * 3] += w * 0.45 * rn[i * 3]; out[i * 3 + 1] -= w * 0.06; out[i * 3 + 2] += w;
        }
      }
    }
    // fat layer (thickness in dm, growing without a ceiling) + posture
    // children: the even layer starts right away (their excess is mostly subcutaneous all over), adults after e = 0.25
    const e0 = 0.25 * grown, kT = 0.62 * (1 + 1.3 * uC);
    const Traw = e > e0 ? (e - e0) * kT + 0.08 * (e - e0) ** 2 : lean ? -cap(lean, 1.6) * 0.2 : 0;
    // Beyond TMAX the fat layer would fold through itself (the apron wraps around the body), which happens first
    // on short bodies at extreme BMI. The rest of the volume is added as a horizontal inflation instead.
    const tmax = this.TMAX * (0.62 + 0.38 * grown);    // children's shapes fold through themselves earlier
    const T = Math.min(Traw, tmax), X = Math.max(0, Traw - tmax);
    // arms: relaxed posture (closer to the body) at low weights; torso and arm fat push them out
    const down = 0.42 * (1 - smooth(1.15, 2.9, f)) + 0.14 * (1 - smooth(1.5, 4.5, Math.max(0, T)));
    const arm = 0.05 * cap(e, 1.5) + 0.02 * fem * Math.max(0, T) - down;   // contact with the trunk does the rest (clearArms)
    const leg = clamp(0.035 * cap(e, 2) + 0.012 * Math.max(0, T), 0, 0.16);
    this.relaxElbows(out);
    if (arm) {
      this.rotateZ(out, 'armL', this.jointCenter(out, 'l-shoulder'), arm);
      this.rotateZ(out, 'armR', this.jointCenter(out, 'r-shoulder'), -arm);
    }
    if (s.pose) {   // contact pose found by the first pass: shoulders, then elbows
      const [tl, tr, pl, pr, fl = 0, fr = 0] = s.pose;
      this.rotateZ(out, 'armL', this.jointCenter(out, 'l-shoulder'), tl);
      this.rotateZ(out, 'armR', this.jointCenter(out, 'r-shoulder'), -tr);
      this.rotateX(out, this.foreW[0], this.jointCenter(out, 'l-elbow'), fl);
      this.rotateX(out, this.foreW[1], this.jointCenter(out, 'r-elbow'), fr);
      this.rotateZ(out, this.foreW[0], this.jointCenter(out, 'l-elbow'), pl);
      this.rotateZ(out, this.foreW[1], this.jointCenter(out, 'r-elbow'), -pr);
    }
    if (!s.noHands) this.poseHands(out, s.handCurl ?? 0.8);
    if (leg) {
      this.rotateZ(out, 'legL', this.jointCenter(out, 'l-upper-leg'), leg);
      this.rotateZ(out, 'legR', this.jointCenter(out, 'r-upper-leg'), -leg);
    }
    // knock knees (genu valgum): frequent in severe childhood obesity, also in adults; knees in, feet out
    const valg = clamp((0.02 + 0.035 * uC) * Math.max(0, T), 0, 0.05 + 0.07 * uC);
    if (valg > 0) {
      this.rotateZ(out, this.shinW[0], this.jointCenter(out, 'l-knee'), valg);
      this.rotateZ(out, this.shinW[1], this.jointCenter(out, 'r-knee'), -valg);
    }
    let pubicT = 0;   // suprapubic fat-pad thickness (dm), drives the buried-penis effect
    if (T !== 0) {
      const n = this.tmpN, D = this.tmpN2, aT = Math.abs(T);
      this.vertexNormals(out, n); this.smoothVec(n, 5 + Math.min(10, Math.round(aT * 2)));
      const phi = G ? this.phiM : this.phiF, head = m.fields.head;
      // children's tissue is firmer: less apron and fewer drops; adults: apron down to the knees at grade 5
      const sagK = (0.25 + 0.5 * smooth(0, 3.5, T)) * (0.45 + 0.55 * clamp(adult / 0.35, 0, 1));
      const phiS = G ? this.phiMs : this.phiFs, ly = 0.6 * smooth(1.2, 4.5, T), lymph = this.lymph, sac = 0.3 * smooth(1.5, 4.5, T);
      D.fill(0);
      const isPub = this.isPubic || (this.isPubic = (() => { const a = new Uint8Array(nv); for (const i of this.monsIdx) a[i] = 1; return a; })());
      let pubSum = 0, pubN = 0;
      for (let i = 0; i < nv; i++) {
        if (!this.isBody[i]) continue;
        let t = T * sz * (phi[i] * (1 - uC) + this.phiC[i] * uC + (T > 0 ? ly * lymph[i] + sac * this.sacral[i] : 0)); if (!t) continue;
        const ny = n[i * 3 + 1];
        if (t > 0) t *= 1 - 0.55 * Math.max(0, ny) * (1 - head[i]);  // fat does not pile upward
        if (isPub[i]) { pubSum += t; pubN++; }
        const sg = t > 0 ? sagK : 0;
        D[i * 3] = n[i * 3] * t;
        D[i * 3 + 1] = ny * t - t * this.sagW[i] * sg;
        D[i * 3 + 2] = n[i * 3 + 2] * t + t * this.fwdW[i] * sg * 0.35;
      }
      pubicT = pubN ? pubSum / pubN : 0;
      const it = T > 0.5 ? Math.min(30, Math.round(T * 4 + 2 * T * smooth(2.5, 4.6, T))) : 0;   // extreme layers: rounder lobes
      if (it) this.smoothDisp(D, it);
      if (T > 0.6) this.blendNeck(D, Math.round(100 * smooth(0.6, 3.5, T)));
      // folds: a narrow crease + a lobe dropping over it (after smoothing, so they are not lost)
      if (T > 0.12) {
        const late = smooth(0.7, 2.6, T), late2 = smooth(2.2, 4.4, T), R = this.tmpF || (this.tmpF = new Float32Array(nv * 3));
        R.fill(0);
        for (let i = 0; i < nv; i++) {
          // at extreme thickness the knee crease gives way to the thigh lobes hanging over it (no ring at knee height)
          const kf = 1 - Math.min(1, this.m.fields.thigh[i] + this.m.fields.shin[i]) * late2;
          const g = this.fg1[i] * kf + this.fg2[i] * late, o = this.fo1[i] * kf + this.fo2[i] * late;
          if (g + o < 1e-3) continue;
          const dg = 0.38 * sz * cap(T * phiS[i], 2.2) * smooth(0.12, 0.6, T);
          const oa = this.foA[i] * smooth(1.5, 4, T);
          const a = (-0.7 * g + 0.6 * (o - 0.6 * oa)) * dg;
          R[i * 3] = n[i * 3] * a; R[i * 3 + 1] = n[i * 3 + 1] * a - (0.42 * o + 0.25 * oa) * dg; R[i * 3 + 2] = n[i * 3 + 2] * a - 0.2 * oa * dg;
        }
        this.smoothDisp(R, 2 + Math.round(4 * smooth(1.5, 4.6, T)));   // thick fat makes broad, rounded rolls, not sharp ledges
        for (let i = 0; i < nv * 3; i++) D[i] += R[i];
        // navel: the fat round it grows while its scar stays tethered to the fascia, so it becomes a deep funnel;
        // in super obesity the stretched umbilical ring often gives way (umbilical hernia) and the navel bulges out
        const deep = 0.3 * sz * smooth(0.1, 1.4, T) * (1 - 0.75 * smooth(2.0, 3.4, T)), bulge = 0.34 * sz * smooth(2.0, 3.4, T);
        for (const i of this.navIds) {
          const a = bulge * this.navDome[i] - deep * this.navCore[i];
          D[i * 3] += n[i * 3] * a; D[i * 3 + 1] += n[i * 3 + 1] * a; D[i * 3 + 2] += n[i * 3 + 2] * a;
        }
      }
      if (T > 1.4) {
        const A = this.apron, k = smooth(1.4, 3.6, T), tmp = new Float32Array(A.ids.length * 3);
        for (let a = 0; a < A.ids.length; a++) {
          let sx = 0, sy = 0, sz = 0, sw = 0;
          for (let q = A.ptr[a]; q < A.ptr[a + 1]; q++) { const j = A.nb[q], w = A.nw[q]; sx += D[j * 3] * w; sy += D[j * 3 + 1] * w; sz += D[j * 3 + 2] * w; sw += w; }
          tmp[a * 3] = sx / sw; tmp[a * 3 + 1] = sy / sw; tmp[a * 3 + 2] = sz / sw;
        }
        for (let a = 0; a < A.ids.length; a++) {
          const i = A.ids[a], b = k * A.w[a];
          // sideways (x) stays: blending it would pull the sides of the apron in toward the midline
          D[i * 3 + 1] += (tmp[a * 3 + 1] - D[i * 3 + 1]) * b; D[i * 3 + 2] += (tmp[a * 3 + 2] - D[i * 3 + 2]) * b;
        }
      }
      for (let i = 0; i < nv * 3; i++) out[i] += D[i];
      // the walls of the natal cleft grow toward each other: they meet at the midline instead of passing through
      // (two crossing walls showed as a V-shaped tear above the buttocks)
      if (T > 0.5) {
        const F = m.fields, b = m.base;
        for (let i = 0; i < nv; i++) {
          if (!this.isBody[i]) continue;
          const bx = b[i * 3], ax = Math.abs(bx);
          if (ax < 1e-4 || ax > 0.8 || F.armL[i] + F.armR[i] > 0.5) continue;
          const sg = Math.sign(bx), lim = 0.006 + 0.04 * ax;
          if (sg * out[i * 3] < lim) out[i * 3] = sg * lim;
        }
      }
    }
    let clear = [0, 0, 0, 0];
    if (s.pose) { clear = s.pose; if (T > 0.2) this.contactArms(out); }
    else if (!s.noCollide) clear = this.clearArms(out, Math.max(0, 1.15 - Math.max(0, arm)), smooth(0.2, 2.0, T), (s.flex ?? 1.0) * smooth(2.6, 4.4, T));
    if (X > 0) this.inflate(out, 1 + 0.085 * X + 0.004 * X * X);
    return { T, X, arm, leg, e, clear, sz, pubicT, grown, valg, navOut: smooth(2.0, 3.4, T), navDeep: smooth(0.1, 1.4, T) };
  }

  // The fat of the neck grows sideways and that of the chest, shoulders and upper back upward: offset along their
  // own normals, the chest and back rose in front of and behind the neck as a lip, a ring like a collar round it.
  // Fat is one continuous mass there (the head comes to sit on a mound), so the displacement field is blended
  // over the junction: neighbouring skin moves together and the neck widens with the shoulders.
  blendNeck(D, iters) {
    const idx = this.neckFillIdx, w = this.neckFillW, p = this.adjPtr, a = this.adj;
    const L = this.tmpL || (this.tmpL = new Float32Array(idx.length * 3));
    for (let it = 0; it < iters; it++) {
      for (let k = 0; k < idx.length; k++) {
        const i = idx[k], s = p[i], e = p[i + 1];
        let x = 0, y = 0, z = 0;
        for (let j = s; j < e; j++) { const q = a[j] * 3; x += D[q]; y += D[q + 1]; z += D[q + 2]; }
        const c = 1 / (e - s), f = 0.8 * w[i];
        L[k * 3] = (x * c - D[i * 3]) * f; L[k * 3 + 1] = (y * c - D[i * 3 + 1]) * f; L[k * 3 + 2] = (z * c - D[i * 3 + 2]) * f;
      }
      for (let k = 0; k < idx.length; k++) { const i = idx[k] * 3; D[i] += L[k * 3]; D[i + 1] += L[k * 3 + 1]; D[i + 2] += L[k * 3 + 2]; }
    }
  }

  // Horizontal scale about the body's vertical axis. Head, hands and feet keep their size and only move with
  // the part they hang from, so they are not stretched.
  inflate(P, s) {
    const F = this.m.fields, nv = this.nv, k = s - 1;
    let cz = 0, n = 0;
    for (let i = 0; i < nv; i++) if (this.isBody[i] && (F.abdomen[i] + F.chest[i] + F.pelvis[i]) > 0.5) { cz += P[i * 3 + 2]; n++; }
    cz /= n || 1;
    const parts = [['head', 0], ['hand', -1], ['hand', 1], ['foot', -1], ['foot', 1]];
    const anchor = parts.map(([f, side]) => {
      let x = 0, z = 0, w = 0;
      for (let i = 0; i < nv; i++) { const a = F[f][i]; if (a < 0.5 || (side && Math.sign(P[i * 3]) !== side)) continue; x += P[i * 3] * a; z += P[i * 3 + 2] * a; w += a; }
      return [x / (w || 1), z / (w || 1)];
    });
    for (let i = 0; i < nv; i++) {
      const x = P[i * 3], z = P[i * 3 + 2];
      const wh = F.head[i], wa = F.hand[i], wf = F.foot[i];
      const w = Math.min(1, wh + wa + wf), free = 1 - w;
      let dx = free * k * x, dz = free * k * (z - cz);
      if (w > 0) {
        const side = x < 0 ? -1 : 1;
        const ah = anchor[0], aa = anchor[side < 0 ? 1 : 2], af = anchor[side < 0 ? 3 : 4];
        dx += k * (wh * ah[0] + wa * aa[0] + wf * af[0]) * (w / (wh + wa + wf));
        dz += k * (wh * (ah[1] - cz) + wa * (aa[1] - cz) + wf * (af[1] - cz)) * (w / (wh + wa + wf));
      }
      P[i * 3] = x + dx; P[i * 3 + 2] = z + dz;
    }
  }

  volume(P) { // dm³
    const t = this.tris; let v = 0;
    for (let k = 0; k < t.length; k += 3) {
      const a = t[k] * 3, b = t[k + 1] * 3, c = t[k + 2] * 3;
      v += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1])
         - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c])
         + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]);
    }
    return Math.abs(v) / 6;
  }
  bounds(P) {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < this.nv; i++) if (this.isBody[i]) { const y = P[i * 3 + 1]; if (y < lo) lo = y; if (y > hi) hi = y; }
    return [lo, hi];
  }
  // convex-hull perimeter in the xz plane (like a tape measure)
  girth(P, ring) {
    const pts = Array.from(ring, i => [P[i * 3], P[i * 3 + 2]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], hi = [];
    for (const p of pts) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (hi.length > 1 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
    const h = lo.slice(0, -1).concat(hi.slice(0, -1));
    let per = 0; for (let i = 0; i < h.length; i++) { const a = h[i], b = h[(i + 1) % h.length]; per += Math.hypot(a[0] - b[0], a[1] - b[1]); }
    return per;
  }

  // volume(f) table for one sex/age — used to find the shape whose mass matches the requested weight.
  buildTable(sex, age) {
    const P = new Float32Array(this.nv * 3);
    this.evaluate({ sex, age, f: 0.5 }, P);
    const [lo, hi] = this.bounds(P);
    const H = hi - lo;
    const fs = [];
    for (let f = -3; f < 0; f += 0.25) fs.push(f);
    for (let f = 0; f < 1; f += 0.1) fs.push(f);
    for (let e = 0; e <= 14.0001; e += e < 1 ? 0.2 : e < 4 ? 0.5 : 1) fs.push(1 + e);
    const vs = fs.map(f => { this.evaluate({ sex, age, f, fast: true }, P); return this.volume(P); });
    for (let i = 1; i < vs.length; i++) vs[i] = Math.max(vs[i], vs[i - 1] + 1e-6);
    return { sex, age, H, fs, vs };
  }
  static solveF(table, V) {
    const { fs, vs } = table;
    if (V <= vs[0]) return { f: fs[0], clampLo: true };
    if (V >= vs[vs.length - 1]) return { f: fs[fs.length - 1], clampHi: true };
    let i = 1; while (vs[i] < V) i++;
    const t = (V - vs[i - 1]) / (vs[i] - vs[i - 1]);
    return { f: fs[i - 1] + t * (fs[i] - fs[i - 1]) };
  }
}

// ---------- Catmull-Clark (1 level) as a sparse matrix ----------
export function buildSubdivision(nv, quadLists, uvLists) {
  const all = []; for (const q of quadLists) for (let i = 0; i < q.length; i++) all.push(q[i]);
  const nf = all.length / 4;
  const ekey = (a, b) => a < b ? a * 65536 + b : b * 65536 + a;
  const emap = new Map(); const edges = []; // [a,b,f1,f2]
  for (let f = 0; f < nf; f++) for (let k = 0; k < 4; k++) {
    const a = all[f * 4 + k], b = all[f * 4 + ((k + 1) & 3)], key = ekey(a, b);
    let id = emap.get(key);
    if (id === undefined) { id = edges.length; emap.set(key, id); edges.push([a, b, f, -1]); }
    else edges[id][3] = f;
  }
  const ne = edges.length;
  const vFaces = Array.from({ length: nv }, () => []), vEdges = Array.from({ length: nv }, () => []);
  for (let f = 0; f < nf; f++) for (let k = 0; k < 4; k++) vFaces[all[f * 4 + k]].push(f);
  edges.forEach((e, i) => { vEdges[e[0]].push(i); vEdges[e[1]].push(i); });
  const rows = [];
  const facePt = (f, w, acc) => { for (let k = 0; k < 4; k++) { const v = all[f * 4 + k]; acc.set(v, (acc.get(v) || 0) + w / 4); } };
  // original vertices
  for (let v = 0; v < nv; v++) {
    const acc = new Map();
    const es = vEdges[v];
    if (!es.length) { acc.set(v, 1); rows.push(acc); continue; }
    const bnd = es.filter(i => edges[i][3] < 0);
    if (bnd.length >= 2) {
      acc.set(v, 0.75);
      for (const i of bnd.slice(0, 2)) { const o = edges[i][0] === v ? edges[i][1] : edges[i][0]; acc.set(o, (acc.get(o) || 0) + 0.125); }
    } else {
      const n = es.length, fs = vFaces[v];
      for (const f of fs) facePt(f, 1 / (fs.length * n), acc);               // F/n
      for (const i of es) { const [a, b] = edges[i]; acc.set(a, (acc.get(a) || 0) + 1 / n / n); acc.set(b, (acc.get(b) || 0) + 1 / n / n); } // 2R/n, R = mean of the edge midpoints
      acc.set(v, (acc.get(v) || 0) + (n - 3) / n);
    }
    rows.push(acc);
  }
  for (let f = 0; f < nf; f++) { const acc = new Map(); facePt(f, 1, acc); rows.push(acc); }
  for (const [a, b, f1, f2] of edges) {
    const acc = new Map();
    if (f2 < 0) { acc.set(a, 0.5); acc.set(b, 0.5); }
    else { acc.set(a, 0.25); acc.set(b, (acc.get(b) || 0) + 0.25); facePt(f1, 0.25, acc); facePt(f2, 0.25, acc); }
    rows.push(acc);
  }
  let nnz = 0; for (const r of rows) nnz += r.size;
  const ptr = new Uint32Array(rows.length + 1), col = new Uint32Array(nnz), w = new Float32Array(nnz);
  let k = 0; rows.forEach((r, i) => { ptr[i] = k; for (const [c, x] of r) { col[k] = c; w[k] = x; k++; } }); ptr[rows.length] = k;
  // fine quads → triangles, per group (fine-mesh indices without seams: used for normals and the silhouette)
  // and, when UVs are given, a render mesh with vertices duplicated along texture seams.
  const idxLists = [], rIdx = [], rMap = [], rUV = [], rKey = new Map(); let fBase = 0;
  const rv = (fid, u, v) => {
    const key = fid * 1e8 + Math.round(u * 8191) * 8192 + Math.round(v * 8191);
    let id = rKey.get(key);
    if (id === undefined) { id = rMap.length; rKey.set(key, id); rMap.push(fid); rUV.push(u, v); }
    return id;
  };
  quadLists.forEach((q, gi) => {
    const n = q.length / 4, tri = new Uint32Array(n * 24), uvq = uvLists && uvLists[gi];
    const rt = uvq ? new Uint32Array(n * 24) : null;
    for (let f = 0; f < n; f++) {
      const gf = fBase + f, fp = nv + gf;
      const c = [0, 1, 2, 3].map(k => q[f * 4 + k]);
      const ep = [0, 1, 2, 3].map(k => nv + nf + emap.get(ekey(c[k], c[(k + 1) & 3])));
      for (let k = 0; k < 4; k++) {
        const a = c[k], b = ep[k], d = ep[(k + 3) & 3];
        tri.set([a, b, fp, a, fp, d], (f * 4 + k) * 6);
      }
      if (rt) {
        const U = (k) => [uvq[f * 8 + k * 2], uvq[f * 8 + k * 2 + 1]];
        const cu = [0, 1, 2, 3].map(U);
        const mid = (p0, p1) => [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
        const fc = [(cu[0][0] + cu[1][0] + cu[2][0] + cu[3][0]) / 4, (cu[0][1] + cu[1][1] + cu[2][1] + cu[3][1]) / 4];
        const rf = rv(fp, fc[0], fc[1]);
        const re = [0, 1, 2, 3].map(k => { const m = mid(cu[k], cu[(k + 1) & 3]); return rv(ep[k], m[0], m[1]); });
        const rc = [0, 1, 2, 3].map(k => rv(c[k], cu[k][0], cu[k][1]));
        for (let k = 0; k < 4; k++) rt.set([rc[k], re[k], rf, rc[k], rf, re[(k + 3) & 3]], (f * 4 + k) * 6);
      }
    }
    idxLists.push(tri); rIdx.push(rt); fBase += n;
  });
  return {
    n: rows.length, ptr, col, w, idx: idxLists,
    render: uvLists ? { n: rMap.length, map: Uint32Array.from(rMap), uv: Float32Array.from(rUV), idx: rIdx } : null,
    // scatter a fine-mesh attribute to the render vertices
    gather(src, dst, comps) {
      const m = this.render.map;
      if (comps === 1) for (let i = 0; i < m.length; i++) dst[i] = src[m[i]];
      else for (let i = 0; i < m.length; i++) { const a = m[i] * 3, b = i * 3; dst[b] = src[a]; dst[b + 1] = src[a + 1]; dst[b + 2] = src[a + 2]; }
    },
    // smooth normals on the fine mesh (no UV seams)
    normals(P, out, groups) {
      out.fill(0);
      for (const g of groups) {
        const t = idxLists[g];
        for (let k = 0; k < t.length; k += 3) {
          const a = t[k] * 3, b = t[k + 1] * 3, c = t[k + 2] * 3;
          const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
          const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
          const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
          out[a] += nx; out[a + 1] += ny; out[a + 2] += nz; out[b] += nx; out[b + 1] += ny; out[b + 2] += nz; out[c] += nx; out[c + 1] += ny; out[c + 2] += nz;
        }
      }
      for (let i = 0; i < out.length; i += 3) { const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1; out[i] /= l; out[i + 1] /= l; out[i + 2] /= l; }
    },
    apply1(src, dst) {
      for (let i = 0; i < this.n; i++) { let x = 0; for (let j = ptr[i]; j < ptr[i + 1]; j++) x += src[col[j]] * w[j]; dst[i] = x; }
    },
    apply(src, dst, comps = 3) {
      for (let i = 0; i < this.n; i++) {
        let x = 0, y = 0, z = 0;
        for (let j = ptr[i]; j < ptr[i + 1]; j++) { const c = col[j] * comps, ww = w[j]; x += src[c] * ww; y += src[c + 1] * ww; z += src[c + 2] * ww; }
        dst[i * comps] = x; dst[i * comps + 1] = y; dst[i * comps + 2] = z;
      }
    },
  };
}

// ---------- physiology ----------
// body fat %: Deurenberg (adults 1991; children/adolescents 1991) — limited to a plausible range.
export function bodyFat(bmi, age, male) {
  let bf = age >= 16 ? 1.2 * bmi + 0.23 * age - 10.8 * male - 5.4 : 1.51 * bmi - 0.70 * age - 3.6 * male + 1.4;
  if (bf > 45) bf = 45 + 27 * (1 - Math.exp(-(bf - 45) / 27)); // saturates near 72% (values measured in super-obese people)
  return clamp(bf, male ? 3 : 8, 72);
}
// body density (Siri, 2 compartments): fat 0.9007 g/cm³; lean mass 1.100 g/cm³
export function density(bfPct) { const b = bfPct / 100; return 1 / (b / 0.9007 + (1 - b) / 1.1); }
