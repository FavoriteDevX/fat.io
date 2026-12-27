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

// Genital skin: thin, more pigmented, with real-size detail drawn in the shader (gp = along in dm, cos/sin of the
// angle round the axis, amplitude). Shaft: fine circumferential wrinkles of flaccid skin and the superficial dorsal
// vein. Scrotum: crowded, wavy rugae of the dartos muscle, darker in their furrows.
function skinLike(NOISE, { rugae = 0 } = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.55, metalness: 0, specularIntensity: 0.4,
    sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color(0.7, 0.4, 0.35),
  });
  const RUG = rugae ? 1 : 0;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 gp;\nvarying vec3 vObj;\nvarying vec4 vGp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position; vGp = gp;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;\nvarying vec4 vGp;\n#define RUG ' + RUG + '\n#define RUGF ' + RUG.toFixed(1) + '\n' + NOISE + `
// fine: ~3 mm apart (seen close up); coarse: folds ~8 mm apart (seen from further away). fw = metres per pixel
float gRidge(vec3 p){ float r = 1.0 - abs(2.0 * vn(p) - 1.0); return r * r * r * r; }
float gWr(float fw){
  // ridged, anisotropic noise: irregular, wavy, branching furrows that run mostly round the axis
  vec3 c = vec3(vGp.y, vGp.z, 0.0);
  float fF = smoothstep(0.0012, 0.0005, fw), fC = smoothstep(0.004, 0.0016, fw);
#if RUG
  vec3 w = vec3(vn(c * 2.0 + vec3(0.0, 0.0, vGp.x * 9.0)), vn(c * 2.0 + vec3(5.0, 1.0, vGp.x * 9.0)), 0.0) * 0.8;
  float fine = gRidge(c * 3.5 + w + vec3(0.0, 0.0, vGp.x * 34.0)) + 0.6 * gRidge(c * 6.0 + w.yxz + vec3(3.0, 0.0, vGp.x * 52.0));
  float coarse = gRidge(c * 1.6 + w * 0.6 + vec3(7.0, 2.0, vGp.x * 13.0));
  return -(fine * 0.8 - 0.25) * fF - (coarse * 1.6 - 0.35) * fC;
#else
  vec3 w = vec3(vn(c * 1.5 + vec3(0.0, 0.0, vGp.x * 6.0)), 0.0, 0.0) * 0.6;
  float fine = gRidge(c * 2.5 + w + vec3(0.0, 0.0, vGp.x * 40.0));
  float coarse = gRidge(c * 1.2 + w + vec3(4.0, 0.0, vGp.x * 16.0));
  return -(fine - 0.3) * fF - (coarse * 1.3 - 0.3) * fC;
#endif
}
float gVein(){
  float a = atan(vGp.z, vGp.y), av = 1.5708 + 0.32 * sin(vGp.x * 8.0 + 1.0) + 0.12 * sin(vGp.x * 21.0);
  return exp(-pow((a - av) / 0.14, 2.0)) * smoothstep(0.02, 0.15, vGp.x) * (1.0 - RUGF);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float fw0 = length(fwidth(vObj));
        float mott = (vn(vObj * 50.0) - 0.5) * 0.16 + (vn(vObj * 140.0) - 0.5) * 0.12 + (vn(vObj * 420.0) - 0.5) * 0.06;
        diffuseColor.rgb *= 1.0 + mott;
        float wr = gWr(fw0) * vGp.w;
        diffuseColor.rgb *= 1.0 + (RUG == 1 ? 0.16 : 0.05) * min(wr, 0.0);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.9, 0.92, 1.0), gVein() * 0.35);
      }`)
      .replace('#include <roughness_fragment>', `#include <roughness_fragment>
      roughnessFactor = clamp(roughnessFactor + (vn(vObj * 300.0) - 0.5) * 0.15, 0.3, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        float fw = length(fwidth(vObj));
        float pores = (vn(vObj*900.0)-0.5) * smoothstep(0.0004,0.00015,fw);
        float fine = (vn(vObj*260.0)-0.5) * smoothstep(0.0012,0.0005,fw);
        float wr = gWr(fw) * vGp.w;
        float h = pores*0.00003 + fine*0.00005 + wr * (RUG == 1 ? 0.00045 : 0.00012) + gVein() * 0.00035;
        normal = bumpN(-vViewPosition, normal, h, faceDirection);
      }`);
  };
  m.customProgramCacheKey = () => 'genital-skin-v2-' + RUG;
  return m;
}

export class Genitals {
  constructor(scene, NOISE) {
    this.R = 48;            // ring resolution
    this.SN = 72;           // shaft rings
    this.CN = 64; this.CU = 64;   // scrotum rows / columns
    const mk = (rows, cols) => {
      const g = new THREE.BufferGeometry(), n = rows * cols + 1;
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      g.setAttribute('gp', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
      g.setIndex(grid(rows, cols, true));
      return g;
    };
    this.shaft = new THREE.Mesh(mk(this.SN, this.R), skinLike(NOISE));
    this.scrotum = new THREE.Mesh(mk(this.CN, this.CU), skinLike(NOISE, { rugae: 1 }));
    for (const me of [this.shaft, this.scrotum]) { me.castShadow = true; me.receiveShadow = true; me.frustumCulled = false; me.visible = false; scene.add(me); }
    const r = rng(7); this.noise = Array.from({ length: 64 }, () => r());
    this.cl = new Float32Array(this.SN * 3);
  }
  set visible(v) { this.shaft.visible = v; this.scrotum.visible = v; }

  // W: coarse body positions in world metres; s: solve result (k = metres per model dm); tone: linear skin colour
  update(E, W, s, age, tone) {
    const cen = (ids) => { const c = [0, 0, 0]; for (const i of ids) for (let k = 0; k < 3; k++) c[k] += W[i * 3 + k]; return c.map(v => v / ids.length); };
    const R0 = cen(E.pubicIdx), S0 = cen(E.scrotIdx), k = s.k;
    const pad = Math.max(0, s.pubicT || 0);
    const older = smooth(40, 80, age);
    const F = E.m.fields;
    if (!this.thighIdx) {
      const b = E.m.base; this.thighIdx = [];
      for (let i = 0; i < E.nv; i++) if (F.thigh[i] > 0.6 && Math.abs(b[i * 3]) < 1.3 && b[i * 3 + 1] > -3.5 && b[i * 3 + 1] < 1.0) this.thighIdx.push(i);
    }
    // inner surface of the thighs (|x|, world metres) at a given height: the sac is squeezed between them
    const gapAt = (y) => {
      let g = 1e9;
      for (const i of this.thighIdx) if (Math.abs(W[i * 3 + 1] - y) < 0.18 * k && W[i * 3 + 2] > R0[2] - 0.7 * k && W[i * 3 + 2] < R0[2] + 0.1 * k) g = Math.min(g, Math.abs(W[i * 3] - R0[0]));
      return g;
    };

    // ---- scrotum: one sac holding both testes (left usually lower), pear-shaped, behind and below the penile root ----
    const CN = this.CN, CU = this.CU;
    const sp = this.scrotum.geometry.attributes.position.array, sc = this.scrotum.geometry.attributes.color.array, sg = this.scrotum.geometry.attributes.gp.array;
    const Ls = (0.86 + 0.16 * older) * (1 - 0.3 * smooth(0.3, 1.6, pad));   // hangs lower with age; the pad and thighs engulf it
    const hw = 0.33, hd = 0.25;
    const top = [R0[0], R0[1] - 0.1 * k, R0[2] * 0.4 + S0[2] * 0.6], bot = [top[0], top[1] - Ls * k, R0[2] - 0.3 * k];
    const scC = [tone.r * 0.46, tone.g * 0.31, tone.b * 0.29], trunkC = [tone.r * 0.74, tone.g * 0.64, tone.b * 0.6];
    const front = new Float32Array(CN * 2);   // per row: y and front-most z (to drape the penis over the sac)
    const rugA = 1 - 0.45 * older;
    const roomA = new Float32Array(CN);
    const V0 = -0.18, vOf = (j) => V0 + (1 - V0) * j / (CN - 1);   // v < 0: the neck of the sac, tucked up into the groin
    for (let j = 0; j < CN; j++) roomA[j] = Math.min(hw * 1.2, Math.max(0.12, gapAt(top[1] + (bot[1] - top[1]) * vOf(j)) / k - 0.02));
    // squeezed between the thighs as a whole (keeps its pear shape): narrower, and deeper front to back to keep its volume.
    // No more than about a third narrower: the rest is pressed into the thighs, where it meets their skin.
    const profOf = (v) => v < 0 ? 0.6 - 0.25 * smooth(0, V0, v) : v < 0.58 ? 0.6 + 0.4 * smooth(0, 0.58, v) : Math.sqrt(Math.max(0, 1 - ((v - 0.58) / 0.42) ** 2));
    let sxy = 1;
    for (let j = 0; j < CN; j++) { const v = vOf(j); if (v > 0.3 && v < 0.92) sxy = Math.min(sxy, roomA[j] / (hw * profOf(v))); }
    sxy = Math.max(0.64, 0.64 + 0.36 * smooth(0.4, 1.0, sxy));
    const sq = Math.min(1.25, 1 / Math.sqrt(sxy));
    for (let j = 0; j < CN; j++) {
      const v = vOf(j);
      const cy = top[1] + (bot[1] - top[1]) * v, cz = top[2] + (bot[2] - top[2]) * smooth(0, 1, v) + 0.05 * k * Math.sin(Math.PI * Math.max(0, v)) + Math.min(0, v) * 0.6 * k;
      const prof = profOf(v);
      const room = roomA[j], wNat = hw * Math.max(prof, 0.02), wEff = wNat * sxy;
      const depth = (v < 0.3 ? hd * (1.25 - 0.25 * smooth(0, 0.3, v)) : hd) * Math.max(prof, 0.02) * sq;
      front[j * 2] = cy; front[j * 2 + 1] = cz + depth * k;
      for (let u = 0; u < CU; u++) {
        const a = (u / CU) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        // two testes: a shallow groove front and back along the raphe, lobes at the bottom
        const groove = 1 - 0.06 * (Math.exp(-(((a - Math.PI / 2) / 0.35) ** 2)) + Math.exp(-(((a - Math.PI * 1.5) / 0.35) ** 2))) * smooth(0.35, 0.75, v);
        const o = (j * CU + u) * 3;
        const pole = smooth(0, 0.45, prof);                                // (both vanish at the bottom pole)
        const drop = 0.07 * Math.max(0, ca) * smooth(0.4, 1, v) * pole;   // the left testis usually hangs lower
        const notch = 0.05 * (1 - ca * ca) * smooth(0.75, 1, v) * pole;   // midline of the bottom sits a little higher
        sp[o] = top[0] + ca * wEff * groove * k;
        sp[o + 1] = cy - (drop - notch) * k;
        sp[o + 2] = cz + sa * depth * groove * k;
        const raphe = Math.exp(-((Math.min(Math.abs(a - Math.PI / 2), Math.abs(a - Math.PI * 1.5)) / 0.05) ** 2)) * 0.12;
        const tb = smooth(0.1, -0.06, v);   // the top blends into the skin of the groin
        for (let c = 0; c < 3; c++) sc[o + c] = (scC[c] * (1 - tb) + trunkC[c] * tb) * (1 - raphe);
        const g4 = (j * CU + u) * 4;
        sg[g4] = Math.max(0, v) * Ls; sg[g4 + 1] = ca; sg[g4 + 2] = sa; sg[g4 + 3] = rugA * smooth(0.04, 0.25, v) * (1 - 0.6 * raphe / 0.12);
      }
    }
    { const o = CN * CU * 3; sp[o] = bot[0]; sp[o + 1] = bot[1] - 0.01 * k; sp[o + 2] = bot[2]; for (let c = 0; c < 3; c++) sc[o + c] = scC[c]; const g4 = CN * CU * 4; sg[g4] = Ls; sg[g4 + 3] = 0; }
    const g2 = this.scrotum.geometry; g2.attributes.position.needsUpdate = true; g2.attributes.color.needsUpdate = true; g2.attributes.gp.needsUpdate = true; g2.computeVertexNormals(); g2.computeBoundingSphere();
    const sacFront = (y) => {   // front of the sac at height y (world), -inf outside it
      for (let j = 0; j < CN - 1; j++) if (y <= front[j * 2] && y >= front[j * 2 + 2]) { const t = (front[j * 2] - y) / (front[j * 2] - front[j * 2 + 2] || 1); return front[j * 2 + 1] * (1 - t) + front[j * 2 + 3] * t; }
      return -1e9;
    };

    // ---- penis: flaccid, uncircumcised; hangs from the pubis and drapes over the front of the sac ----
    const L0 = 0.92, r0 = 0.148;
    const Lv = Math.max(0.1, L0 - 0.85 * pad);             // visible length shrinks as the pad engulfs the shaft
    const inset = 0.22, total = inset + Lv, SN = this.SN, RN = this.R;
    const pos = this.shaft.geometry.attributes.position.array, col = this.shaft.geometry.attributes.color.array, gpa = this.shaft.geometry.attributes.gp.array;
    const th0 = 1.32, th1 = Math.PI / 2 - 0.05 + 0.03 * older;   // the suspensory ligament turns it down at the root
    const ds = total / (SN - 1), cl = this.cl, rad = new Float32Array(SN), sjA = new Float32Array(SN);
    const capL = Math.min(0.3, Lv * 0.5);      // glans under the foreskin, then the preputial tip
    // centreline first
    let px = R0[0], py = R0[1] - 0.02 * k, pz = R0[2] - inset * k * 0.9;
    for (let j = 0; j < SN; j++) {
      const sj = j * ds - inset; sjA[j] = sj;
      const th = (sj < 0 ? 0.45 + (th0 - 0.45) * smooth(-0.12, 0, sj) : th0 + (th1 - th0) * smooth(0, 0.22, sj)) - 0.1 * smooth(Lv - 0.35, Lv, sj);
      if (j) { px += 0.05 * ds * k * smooth(0.05, 0.5, sj); py -= Math.sin(th) * ds * k; pz += Math.cos(th) * ds * k; }
      const q = clamp((sj - (Lv - capL)) / capL, 0, 1);
      let r = r0 * (1 - 0.04 * smooth(0.05, 0.45, sj));
      r *= 1 + 0.1 * smooth(0.0, -0.12, sj);                                     // widens inside the pad (no edge where it meets the pubis)
      r *= 1 + 0.03 * Math.exp(-(((q - 0.15) / 0.12) ** 2));                     // corona of the glans, faint under the foreskin
      r *= Math.pow(Math.max(0, 1 - Math.pow(q, 2.4)), 0.42) * (1 - 0.25 * smooth(0.75, 1, q));   // dome, then the narrow preputial tip
      r = Math.max(r, q < 1 ? r0 * 0.1 : 0);
      rad[j] = r;
      if (sj > 0.05) pz = Math.max(pz, sacFront(py) + r * k * 0.8);   // rests on the sac
      cl[j * 3] = px; cl[j * 3 + 1] = py; cl[j * 3 + 2] = pz;
    }
    // genital skin is more pigmented than the trunk; the preputial tip slightly redder
    const shaftC = [tone.r * 0.52, tone.g * 0.36, tone.b * 0.33], tipC = [tone.r * 0.54, tone.g * 0.32, tone.b * 0.31];
    for (let j = 0; j < SN; j++) {
      const sj = sjA[j], jp = Math.max(0, j - 1), jn = Math.min(SN - 1, j + 1);
      let tx = cl[jn * 3] - cl[jp * 3], ty = cl[jn * 3 + 1] - cl[jp * 3 + 1], tz = cl[jn * 3 + 2] - cl[jp * 3 + 2];
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      // n = t × x̂ (forward / dorsal when hanging), b = n × t
      let nx = 0, ny = tz, nz = -ty; const nl = Math.hypot(ny, nz) || 1; ny /= nl; nz /= nl;
      const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
      const q = clamp((sj - (Lv - capL)) / capL, 0, 1), pk = smooth(0.8, 1, q);
      const root = smooth(0.12, -0.04, sj), mix = smooth(0.5, 0.95, q);
      for (let u = 0; u < RN; u++) {
        const a = (u / RN) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        // preputial tip: the foreskin gathers into radial puckers
        const pucker = 1 + 0.09 * pk * Math.sin(a * 9 + 3 * this.noise[u % 64] * pk) + 0.01 * (this.noise[(j * 7 + u) & 63] - 0.5);
        const vent = 1 - 0.05 * Math.max(0, -sa) ** 2 + 0.02 * Math.exp(-(((a - Math.PI * 1.5) / 0.15) ** 2));   // flatter underside, raphe ridge
        const rx = rad[j] * 1.06 * pucker, rn = rad[j] * 0.95 * pucker * vent;
        const o = (j * RN + u) * 3;
        pos[o] = cl[j * 3] + (bx * ca * rx + nx * sa * rn) * k;
        pos[o + 1] = cl[j * 3 + 1] + (by * ca * rx + ny * sa * rn) * k;
        pos[o + 2] = cl[j * 3 + 2] + (bz * ca * rx + nz * sa * rn) * k;
        const raphe = Math.exp(-(((a - Math.PI * 1.5) / 0.1) ** 2)) * 0.08;
        for (let c = 0; c < 3; c++) {
          const base = shaftC[c] * (1 - mix) + tipC[c] * mix;
          col[o + c] = (base * (1 - root) + trunkC[c] * root) * (1 - raphe * (c ? 1.3 : 1));
        }
        const g4 = (j * RN + u) * 4;
        gpa[g4] = Math.max(0, sj); gpa[g4 + 1] = ca; gpa[g4 + 2] = sa;
        gpa[g4 + 3] = smooth(0.03, 0.15, sj) * (1 - smooth(0.0, 0.25, q) * 0.7) * (0.6 + 0.4 * Math.max(0, -sa)) * (1 - 0.4 * older);
      }
    }
    {
      // the opening of the foreskin: a small dimple behind the last ring
      const j = SN - 1, o = SN * RN * 3, d = 0.025 * k;
      let tx = cl[j * 3] - cl[(j - 1) * 3], ty = cl[j * 3 + 1] - cl[(j - 1) * 3 + 1], tz = cl[j * 3 + 2] - cl[(j - 1) * 3 + 2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      pos[o] = cl[j * 3] - tx / tl * d; pos[o + 1] = cl[j * 3 + 1] - ty / tl * d; pos[o + 2] = cl[j * 3 + 2] - tz / tl * d;
      col[o] = tipC[0] * 0.55; col[o + 1] = tipC[1] * 0.42; col[o + 2] = tipC[2] * 0.45;
      gpa[SN * RN * 4 + 3] = 0;
    }
    const g1 = this.shaft.geometry; g1.attributes.position.needsUpdate = true; g1.attributes.color.needsUpdate = true; g1.attributes.gp.needsUpdate = true; g1.computeVertexNormals(); g1.computeBoundingSphere();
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
      const A = triIdx[t], B = triIdx[t + 1], C = triIdx[t + 2];
      const ex = fineRest[B * 3] - fineRest[A * 3], ey = fineRest[B * 3 + 1] - fineRest[A * 3 + 1], ez = fineRest[B * 3 + 2] - fineRest[A * 3 + 2];
      const fx = fineRest[C * 3] - fineRest[A * 3], fy = fineRest[C * 3 + 1] - fineRest[A * 3 + 1], fz = fineRest[C * 3 + 2] - fineRest[A * 3 + 2];
      const area0 = 0.5 * Math.hypot(ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx);   // rest area (dm²)
      this.strands.push({ a: A, b: B, c: C, u, v, pts, area0, keep: r(), toMid: 0.25 + 0.4 * r(), w: 0.00032 + 0.0002 * r(), grey: r(), shade: 0.8 + 0.4 * r() });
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
  // kM: metres per rest-space dm (body size). Follicles do not multiply when the skin grows: on a pannus stretched
  // several times over the hair thins out, and the skin rubbed under the apron loses much of it; strands that stayed
  // dense and thick there read as dark specks
  update(fine, fineN, dark, grey, greyFrac, kM = 0.1) {
    if (!this.strands) return;
    const P = this.mesh.geometry.attributes.position.array, Nn = this.mesh.geometry.attributes.normal.array, K = this.K;
    const C = this.mesh.geometry.attributes.color.array;
    let o = 0;
    for (const st of this.strands) {
      const { a, b, c, u, v } = st, w0 = 1 - u - v;
      const ex = fine[b * 3] - fine[a * 3], ey = fine[b * 3 + 1] - fine[a * 3 + 1], ez = fine[b * 3 + 2] - fine[a * 3 + 2];
      const fx = fine[c * 3] - fine[a * 3], fy = fine[c * 3 + 1] - fine[a * 3 + 1], fz = fine[c * 3 + 2] - fine[a * 3 + 2];
      const stretch = 0.5 * Math.hypot(ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx) / Math.max(1e-12, st.area0 * kM * kM);
      const thin = st.keep < 1.4 / Math.max(1, stretch) ? 1 / Math.sqrt(Math.max(1, stretch)) : 0;   // fewer, finer hairs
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
        const hw = st.w * thin * (1 - 0.6 * k / (K - 1));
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
