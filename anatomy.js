// External genitalia and pubic hair for adult bodies.
// Shapes are procedural and anchored to body vertices, so they follow every change of weight, age and height.
// Dimensions (flaccid penis ~9 cm long, ~9.3 cm girth) follow Veale et al., BJU Int 2015 (n > 15 000 men).
// Severe obesity: the suprapubic fat pad progressively covers the shaft ("buried penis").
import * as THREE from 'three';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// smooth 2D value noise on a periodic u axis (for irregular scrotal rugae)
function vnoise(u, v, seed) {
  const h = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453; return x - Math.floor(x); };
  const iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv, su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv);
  return (h(iu, iv) * (1 - su) + h(iu + 1, iv) * su) * (1 - sv) + (h(iu, iv + 1) * (1 - su) + h(iu + 1, iv + 1) * su) * sv;
}
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

function grid(rows, cols, closeEnd) {
  const idx = [];
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols; c++) {
    const a = r * cols + c, b = r * cols + (c + 1) % cols, d = (r + 1) * cols + c, e = (r + 1) * cols + (c + 1) % cols;
    idx.push(a, b, d, b, e, d);   // outward-facing for rings that turn counter-clockwise about the running direction
  }
  if (closeEnd) { const tip = rows * cols; for (let c = 0; c < cols; c++) idx.push((rows - 1) * cols + c, (rows - 1) * cols + (c + 1) % cols, tip); }
  return idx;
}

function skinLike(NOISE, { rugae = 0 } = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.5, metalness: 0, specularIntensity: 0.45,
    sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color(0.75, 0.42, 0.36),
  });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;' + NOISE)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        float fw = length(fwidth(vObj));
        float pores = (vn(vObj*900.0)-0.5) * smoothstep(0.0004,0.00015,fw);
        float fine = (vn(vObj*260.0)-0.5) * smoothstep(0.0012,0.0005,fw);
        float h = pores*0.00003 + fine*0.00005 + ${rugae.toFixed(2)} * (vn(vObj*vec3(300.0,900.0,300.0))-0.5)*0.00012*smoothstep(0.0012,0.0004,fw);
        normal = bumpN(-vViewPosition, normal, h, faceDirection);
      }`);
  };
  m.customProgramCacheKey = () => 'genital-skin-' + rugae;
  return m;
}

export class Genitals {
  constructor(scene, NOISE) {
    this.R = 40;            // ring resolution
    this.SN = 34;           // shaft rings
    this.CN = 30; this.CU = 40;   // scrotum rows / columns
    const shaftG = new THREE.BufferGeometry();
    shaftG.setAttribute('position', new THREE.BufferAttribute(new Float32Array((this.SN * this.R + 1) * 3), 3));
    shaftG.setAttribute('color', new THREE.BufferAttribute(new Float32Array((this.SN * this.R + 1) * 3), 3));
    shaftG.setIndex(grid(this.SN, this.R, true));
    const scrG = new THREE.BufferGeometry();
    scrG.setAttribute('position', new THREE.BufferAttribute(new Float32Array((this.CN * this.CU + 1) * 3), 3));
    scrG.setAttribute('color', new THREE.BufferAttribute(new Float32Array((this.CN * this.CU + 1) * 3), 3));
    scrG.setIndex(grid(this.CN, this.CU, true));
    this.shaft = new THREE.Mesh(shaftG, skinLike(NOISE));
    this.scrotum = new THREE.Mesh(scrG, skinLike(NOISE, { rugae: 1 }));
    for (const me of [this.shaft, this.scrotum]) { me.castShadow = true; me.receiveShadow = true; me.frustumCulled = false; me.visible = false; scene.add(me); }
    const r = rng(7); this.noise = Array.from({ length: 64 }, () => r());
  }
  set visible(v) { this.shaft.visible = v; this.scrotum.visible = v; }

  // W: coarse body positions in world metres; s: solve result (k = metres per model dm); tone: linear skin colour
  update(E, W, s, age, tone) {
    const cen = (ids) => { const c = [0, 0, 0]; for (const i of ids) for (let k = 0; k < 3; k++) c[k] += W[i * 3 + k]; return c.map(v => v / ids.length); };
    const R0 = cen(E.pubicIdx), S0 = cen(E.scrotIdx), k = s.k;
    const pad = Math.max(0, s.pubicT || 0);
    const older = smooth(40, 80, age);
    // ---- shaft (in model dm, converted with k) ----
    const L0 = 0.92, r0 = 0.148;
    const Lv = Math.max(0.1, L0 - 0.85 * pad);             // visible length shrinks as the pad engulfs the shaft
    const inset = 0.22, total = inset + Lv, SN = this.SN, RN = this.R;
    const pos = this.shaft.geometry.attributes.position.array, col = this.shaft.geometry.attributes.color.array;
    let px = R0[0], py = R0[1] + 0.03 * k, pz = R0[2] - inset * k * 0.95;   // start inside the pubic pad
    const th0 = 1.2, th1 = Math.PI / 2 - 0.05 + 0.03 * older;           // the suspensory ligament turns it down near the root; flaccid, it hangs almost straight down
    const capL = Math.min(0.17, Lv * 0.55);
    const ds = total / (SN - 1);
    // genital skin is more pigmented than the trunk (melanocyte density), the prepuce tip slightly redder
    const shaftC = [tone.r * 0.8, tone.g * 0.66, tone.b * 0.62], tipC = [tone.r * 0.84, tone.g * 0.6, tone.b * 0.6];
    for (let j = 0; j < SN; j++) {
      const sj = j * ds - inset;                          // < 0 inside the body
      const th = sj < 0 ? 0.25 : th0 + (th1 - th0) * smooth(0, 0.22, sj);
      const ty = -Math.sin(th), tz = Math.cos(th);          // tangent in the y-z plane
      if (j) { px += 0.1 * ds * k * smooth(0.05, 0.5, sj); py += ty * ds * k; pz += tz * ds * k; }   // most hang slightly to one side
      // normal in the sagittal plane (pointing "up/forward" of the curve) and lateral axis
      const ny = tz, nz = -ty;
      const q = clamp((sj - (Lv - capL)) / capL, 0, 1);
      let rad = r0 * (1.06 - 0.06 * smooth(0, 0.3, sj)) * Math.sqrt(Math.max(0, 1 - q * q)) * (1 - 0.22 * smooth(0.7, 1, q));
      rad *= 1 - 0.035 * Math.exp(-(((sj - (Lv - capL - 0.03)) / 0.025) ** 2));   // coronal sulcus under the foreskin
      if (j === SN - 1) rad = r0 * 0.04;
      const c = q > 0.5 ? tipC : shaftC, mix = smooth(0.4, 0.9, q);
      for (let u = 0; u < RN; u++) {
        const a = (u / RN) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const wr = 1 + 0.01 * (this.noise[(j * 7 + u) & 63] - 0.5) * (q > 0.6 ? 6 : 1);   // preputial wrinkles near the tip
        const rx = rad * 1.05 * wr, rn = rad * 0.95 * wr;
        const o = (j * RN + u) * 3;
        pos[o] = px + ca * rx * k; pos[o + 1] = py + sa * rn * ny * k; pos[o + 2] = pz + sa * rn * nz * k;
        // ventral raphe: a faint darker line on the side facing the scrotum
        const raphe = Math.exp(-(((a - Math.PI * 1.5) / 0.12) ** 2)) * 0.06;
        col[o] = (shaftC[0] * (1 - mix) + c[0] * mix) * (1 - raphe); col[o + 1] = (shaftC[1] * (1 - mix) + c[1] * mix) * (1 - raphe * 1.3); col[o + 2] = (shaftC[2] * (1 - mix) + c[2] * mix) * (1 - raphe * 1.3);
      }
    }
    { const o = SN * RN * 3, th = th1; pos[o] = px; pos[o + 1] = py - Math.sin(th) * 0.004 * k; pos[o + 2] = pz + Math.cos(th) * 0.004 * k; col[o] = tipC[0] * 0.8; col[o + 1] = tipC[1] * 0.75; col[o + 2] = tipC[2] * 0.75; }
    const g1 = this.shaft.geometry; g1.attributes.position.needsUpdate = true; g1.attributes.color.needsUpdate = true; g1.computeVertexNormals(); g1.computeBoundingSphere();

    // ---- scrotum: two testes in a common sac, left one lower; hangs lower with age ----
    const CN = this.CN, CU = this.CU;
    const sp = this.scrotum.geometry.attributes.position.array, sc = this.scrotum.geometry.attributes.color.array;
    const Ls = (0.74 + 0.16 * older) * (1 - 0.25 * smooth(0.3, 1.6, pad));   // the thighs and the pad engulf it as fat grows
    const hw = 0.27, hd = 0.25;   // somewhat compressed sideways between the thighs
    // the sac hangs just below and behind the penile root
    const top = [R0[0], R0[1] * 0.5 + S0[1] * 0.5, R0[2] * 0.62 + S0[2] * 0.38], bot = [top[0], top[1] - Ls * k, top[2] + 0.16 * k];
    const scC = [tone.r * 0.74, tone.g * 0.6, tone.b * 0.56];
    for (let j = 0; j < CN; j++) {
      const v = j / (CN - 1);
      const cy = top[1] + (bot[1] - top[1]) * v, cz = top[2] + (bot[2] - top[2]) * v + 0.06 * k * Math.sin(Math.PI * v);
      const prof = v < 0.55 ? 0.55 + 0.45 * smooth(0, 0.55, v) : Math.sqrt(Math.max(0, 1 - ((v - 0.55) / 0.45) ** 2));
      for (let u = 0; u < CU; u++) {
        const a = (u / CU) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        // two lobes with a midline (raphe) groove front and back
        const groove = 1 - 0.1 * (Math.exp(-(((a - Math.PI / 2) / 0.3) ** 2)) + Math.exp(-(((a - Math.PI * 1.5) / 0.3) ** 2))) * smooth(0.2, 0.6, v);
        // rugae: irregular, mostly transverse wrinkles of the dartos (flatter with age)
        const uu = (u / CU) * 9, nA = vnoise(uu, v * 5, 1), nB = vnoise(uu * 2.3, v * 11, 2);
        const rug = 1 + 0.028 * Math.sin(v * 38 + 5 * nA + 2 * Math.sin(a * 2)) * (0.35 + 0.65 * nB) * (1 - 0.5 * older) * smooth(0.05, 0.3, v) * smooth(1, 0.85, v);
        const rr = prof * groove * rug;
        const o = (j * CU + u) * 3;
        const drop = 0.07 * Math.max(0, ca) * smooth(0.45, 1, v);          // the left testis usually hangs lower
        sp[o] = top[0] + ca * hw * rr * k; sp[o + 1] = cy - drop * k; sp[o + 2] = cz + sa * hd * rr * k;
        const shade = (1 + 1.6 * (rug - 1)) * (1 - 0.18 * (1 - groove) / 0.1) * (0.94 + 0.12 * nA);
        sc[o] = scC[0] * shade; sc[o + 1] = scC[1] * shade; sc[o + 2] = scC[2] * shade;
      }
    }
    { const o = CN * CU * 3; sp[o] = bot[0]; sp[o + 1] = bot[1] - 0.035 * k; sp[o + 2] = bot[2]; sc[o] = scC[0]; sc[o + 1] = scC[1]; sc[o + 2] = scC[2]; }
    const g2 = this.scrotum.geometry; g2.attributes.position.needsUpdate = true; g2.attributes.color.needsUpdate = true; g2.computeVertexNormals(); g2.computeBoundingSphere();
    return { visibleCm: Lv * 10, padCm: pad * 10 };
  }
}

// Pubic hair as individual curly strands rooted on the subdivided skin (female: triangle on the mons;
// male: diamond reaching towards the navel). Density follows a soft mask in rest coordinates.
export class PubicHair {
  constructor(scene) {
    this.K = 7;
    this.mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.55, metalness: 0, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    this.mesh.castShadow = false; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.visible = false;
    scene.add(this.mesh);
    this.sex = -1;
  }
  static density(x, y, z, sex) {
    if (z < 0.75) return 0;
    const ax = Math.abs(x);
    const wob = 0.06 * Math.sin(x * 23 + y * 7) * Math.sin(y * 17 - x * 5);   // irregular natural edge
    if (sex) {
      const tri = smooth(-0.42, -0.25, y) * smooth(0.82 + wob, 0.5 + wob, y) * smooth(0.4 + 0.5 * smooth(0.75, -0.15, y) + wob, 0.22 + 0.42 * smooth(0.75, -0.15, y), ax);
      const trail = smooth(0.6, 0.85, y) * smooth(2.2, 1.7, y) * smooth(0.09, 0.03, ax) * 0.14;
      return Math.max(tri, trail);
    }
    return smooth(-0.3, -0.12, y) * smooth(0.74 + wob, 0.5 + wob, y) * smooth(0.12 + 0.6 * smooth(-0.25, 0.65, y) + wob, 0.52 * smooth(-0.25, 0.65, y), ax);
  }
  build(fineRest, triIdx, sex) {
    this.sex = sex;
    const r = rng(sex ? 11 : 23), cands = [], w = [];
    let tot = 0;
    for (let t = 0; t < triIdx.length; t += 3) {
      const a = triIdx[t], b = triIdx[t + 1], c = triIdx[t + 2];
      const cx = (fineRest[a * 3] + fineRest[b * 3] + fineRest[c * 3]) / 3, cy = (fineRest[a * 3 + 1] + fineRest[b * 3 + 1] + fineRest[c * 3 + 1]) / 3, cz = (fineRest[a * 3 + 2] + fineRest[b * 3 + 2] + fineRest[c * 3 + 2]) / 3;
      const d = PubicHair.density(cx, cy, cz, sex); if (d < 0.02) continue;
      const ux = fineRest[b * 3] - fineRest[a * 3], uy = fineRest[b * 3 + 1] - fineRest[a * 3 + 1], uz = fineRest[b * 3 + 2] - fineRest[a * 3 + 2];
      const vx = fineRest[c * 3] - fineRest[a * 3], vy = fineRest[c * 3 + 1] - fineRest[a * 3 + 1], vz = fineRest[c * 3 + 2] - fineRest[a * 3 + 2];
      const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      tot += area * d; cands.push(t); w.push(tot);
    }
    const N = sex ? 5200 : 4600, K = this.K;
    this.strands = [];
    for (let n = 0; n < N && cands.length; n++) {
      const pick = r() * tot; let lo = 0, hi = w.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (w[mid] < pick) lo = mid + 1; else hi = mid; }
      let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const t = cands[lo];
      const len = 0.007 + 0.009 * r(), curl = (1.3 + 1.6 * r()) * (r() < 0.5 ? -1 : 1), lift = 0.12 + 0.2 * r(), ph = r() * 6.283;
      // strand centreline in the local frame (n = out of the skin, g = growth direction, b = sideways), metres
      const pts = []; let gx = 0, bx = 0, hx = 0, ang = ph * 0.15;
      for (let k = 0; k < K; k++) {
        pts.push([hx, gx, bx]);
        const step = len / (K - 1);
        ang += curl * 0.9;
        gx += step * (0.6 + 0.4 * Math.cos(ang)); bx += step * 0.8 * Math.sin(ang); hx += step * (k < 2 ? lift : -0.12 + 0.18 * Math.cos(ang * 1.3));
        hx = Math.max(hx, 0.0004);
      }
      this.strands.push({ a: triIdx[t], b: triIdx[t + 1], c: triIdx[t + 2], u, v, pts, toMid: 0.25 + 0.4 * r(), w: 0.00032 + 0.0002 * r(), grey: r(), shade: 0.8 + 0.4 * r() });
    }
    const S = this.strands.length;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(S * K * 2 * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(S * K * 2 * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(S * K * 2 * 3), 3));
    const idx = new Uint32Array(S * (K - 1) * 6); let o = 0;
    for (let s = 0; s < S; s++) for (let k = 0; k < K - 1; k++) { const b0 = (s * K + k) * 2; idx.set([b0, b0 + 1, b0 + 2, b0 + 1, b0 + 3, b0 + 2], o); o += 6; }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mesh.geometry.dispose(); this.mesh.geometry = g;
  }
  // dark: pigmented hair colour; grey: white hair; greyFrac: share of strands that have turned white (salt and pepper)
  update(fine, fineN, dark, grey, greyFrac) {
    if (!this.strands) return;
    const P = this.mesh.geometry.attributes.position.array, Nn = this.mesh.geometry.attributes.normal.array, K = this.K;
    const C = this.mesh.geometry.attributes.color.array;
    let o = 0;
    for (const st of this.strands) {
      const { a, b, c, u, v } = st, w0 = 1 - u - v;
      const rx = fine[a * 3] * w0 + fine[b * 3] * u + fine[c * 3] * v, ry = fine[a * 3 + 1] * w0 + fine[b * 3 + 1] * u + fine[c * 3 + 1] * v, rz = fine[a * 3 + 2] * w0 + fine[b * 3 + 2] * u + fine[c * 3 + 2] * v;
      let nx = fineN[a * 3] * w0 + fineN[b * 3] * u + fineN[c * 3] * v, ny = fineN[a * 3 + 1] * w0 + fineN[b * 3 + 1] * u + fineN[c * 3 + 1] * v, nz = fineN[a * 3 + 2] * w0 + fineN[b * 3 + 2] * u + fineN[c * 3 + 2] * v;
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      // growth: downward and towards the midline, projected on the skin
      let gx = -Math.sign(rx) * st.toMid, gy = -1, gz = 0;
      const d = gx * nx + gy * ny + gz * nz; gx -= d * nx; gy -= d * ny; gz -= d * nz;
      const gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl;
      const bx = ny * gz - nz * gy, by = nz * gx - nx * gz, bz = nx * gy - ny * gx;
      for (let k = 0; k < K; k++) {
        const [h, gg, bb] = st.pts[k];
        const x = rx + nx * h + gx * gg + bx * bb, y = ry + ny * h + gy * gg + by * bb, z = rz + nz * h + gz * gg + bz * bb;
        const hw = st.w * (1 - 0.6 * k / (K - 1));
        P[o] = x + bx * hw; P[o + 1] = y + by * hw; P[o + 2] = z + bz * hw;
        P[o + 3] = x - bx * hw; P[o + 4] = y - by * hw; P[o + 5] = z - bz * hw;
        Nn[o] = Nn[o + 3] = nx; Nn[o + 1] = Nn[o + 4] = ny; Nn[o + 2] = Nn[o + 5] = nz;
        const cc = st.grey < greyFrac ? grey : dark, sh = st.grey < greyFrac ? 1 : st.shade;
        C[o] = C[o + 3] = cc.r * sh; C[o + 1] = C[o + 4] = cc.g * sh; C[o + 2] = C[o + 5] = cc.b * sh;
        o += 6;
      }
    }
    const g = this.mesh.geometry; g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true; g.attributes.color.needsUpdate = true; g.computeBoundingSphere();
  }
}
