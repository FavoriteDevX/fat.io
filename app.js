import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadModel, BodyEngine, buildSubdivision, fitProxy, ageParam, bodyFat, density, makeFace } from './body.js';
import { Genitals, PubicHair } from './anatomy.js';
import { classifyPart, fatAt, PARTS, weightLevel, LEVEL_NAMES } from './parts.js';

{
const $ = (id) => document.getElementById(id);
const fmt = (x, d = 1) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------- references ----------------
const TONES = [['Light', '#e8c6af'], ['Medium', '#cfa085'], ['Tan', '#9c7058'], ['Dark', '#634032']];
const CLASSES = [ // adult BMI (WHO)
  { max: 16, name: 'Severe thinness', c: '#2f6fae' },
  { max: 18.5, name: 'Underweight', c: '#3b8fd0' },
  { max: 25, name: 'Healthy weight', c: '#2e9e6a' },
  { max: 30, name: 'Overweight', c: '#c99a12' },
  { max: 35, name: 'Obesity class I', c: '#e07a24' },
  { max: 40, name: 'Obesity class II', c: '#d44a2a' },
  { max: Infinity, name: 'Obesity class III', c: '#a3192b' },
];
// IOTF cut-offs (Cole et al., 2000) equivalent to adult BMI 25 and 30, ages 2 to 18
const IOTF = {
  OW: [[18.41, 17.89, 17.55, 17.42, 17.55, 17.92, 18.44, 19.10, 19.84, 20.55, 21.22, 21.91, 22.62, 23.29, 23.90, 24.46, 25],
       [18.02, 17.56, 17.28, 17.15, 17.34, 17.75, 18.35, 19.07, 19.86, 20.74, 21.68, 22.58, 23.34, 23.94, 24.37, 24.70, 25]],
  OB: [[20.09, 19.57, 19.29, 19.30, 19.78, 20.63, 21.60, 22.77, 24.00, 25.10, 26.02, 26.84, 27.63, 28.30, 28.88, 29.41, 30],
       [19.81, 19.36, 19.15, 19.17, 19.65, 20.51, 21.57, 22.81, 24.11, 25.42, 26.67, 27.76, 28.57, 29.11, 29.43, 29.69, 30]],
};
const iotf = (kind, age, male) => IOTF[kind][male ? 0 : 1][clamp(Math.round(age) - 2, 0, 16)];
// approximate median height (cm), ages 1 to 18; adults lose a little after 45
const HM = [76, 87, 96, 103, 110, 116, 122, 128, 133, 138, 143, 149, 156, 164, 170, 173, 174, 174];
const HF = [74, 86, 95, 102, 109, 115, 121, 127, 133, 138, 144, 151, 157, 160, 161, 161, 161, 161];
function typicalHeight(age, male) {
  const t = male ? HM : HF;
  if (age <= 18) return t[clamp(Math.round(age), 1, 18) - 1];
  return Math.round(t[17] - Math.max(0, age - 45) * 0.12 - Math.max(0, age - 65) * 0.18);
}
const kgFromU = (u) => 20 * Math.pow(50, u / 1000);
const uFromKg = (kg) => 1000 * Math.log(kg / 20) / Math.log(50);

// ---------------- state ----------------
const state = { kg: 112, age: 38, sex: 1, cm: 174, autoH: true, tone: 1, face: 7, ghost: false, under: false, spin: false, view: 'front' };
let faceCache = null;
const faceOf = (seed) => (faceCache && faceCache.seed === seed ? faceCache : (faceCache = makeFace(seed)));

// ---------------- scene ----------------
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;   // PCF honours shadow.radius: soft edges on the skin
stage.prepend(renderer.domElement);
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.34;
const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 60);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.minDistance = 0.6; controls.maxDistance = 14;
controls.minPolarAngle = 0.15; controls.maxPolarAngle = Math.PI * 0.62;
let userZoomed = false;
controls.addEventListener('start', () => { stage.querySelectorAll('#views button').forEach(b => b.setAttribute('aria-pressed', 'false')); });
renderer.domElement.addEventListener('wheel', () => { userZoomed = true; }, { passive: true });

const key = new THREE.DirectionalLight(0xfff6ee, 2.55);
key.position.set(2.2, 4.2, 3.2); key.castShadow = true;
key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.025;
key.shadow.radius = 4;          // a studio key is a large soft box, not a point: no hard dark stripes from the arms
key.shadow.intensity = 0.78;    // skin bounces light into its own shadows, but folds and overhangs must read as shadow
const fill = new THREE.DirectionalLight(0xdfe9ff, 0.55); fill.position.set(-3.5, 2.2, 2.0);
const rim = new THREE.DirectionalLight(0xffffff, 1.6); rim.position.set(-1.2, 3.2, -4);
const rim2 = new THREE.DirectionalLight(0xfff4ea, 0.9); rim2.position.set(3, 2, -3);
const hemi = new THREE.HemisphereLight(0xffffff, 0x6a5a52, 0.28);
scene.add(key, key.target, fill, rim, rim2, hemi);
const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 64), new THREE.ShadowMaterial({ opacity: 0.34 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const blobTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(0,0,0,.55)'); r.addColorStop(0.45, 'rgba(0,0,0,.22)'); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }));
blob.rotation.x = -Math.PI / 2; blob.position.y = 0.002; scene.add(blob);

// ---------------- materials ----------------
const NOISE = `
const mat3 ROT = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);   // breaks the noise lattice's alignment
float h31(vec3 p){ p = fract(p*0.3183099+vec3(.1,.2,.3)); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
// value noise with quintic blending: with a cubic one, the lattice planes show as ring-shaped lines where a curved
// surface (a breast, a belly) cuts through them
float vn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*f*(f*(f*6.0-15.0)+10.0);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
// distance to the nearest cell wall of a jittered 3D cell pattern (F2 - F1, in cell units): a branching network
float cellEdge(vec3 p){
  vec3 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z)), c = i + g;
    vec3 r = g + vec3(h31(c), h31(c + 19.1), h31(c + 47.7)) - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return sqrt(d2) - sqrt(d1);
}
vec3 bumpG(vec3 sp, vec3 n, vec2 dh, float fd){
  vec3 sx=dFdx(sp), sy=dFdy(sp); vec3 r1=cross(sy,n), r2=cross(n,sx);
  float det=dot(sx,r1)*fd;
  vec3 g=sign(det)*(dh.x*r1+dh.y*r2); return normalize(abs(det)*n-g);
}
vec3 bumpN(vec3 sp, vec3 n, float h, float fd){ return bumpG(sp, n, vec2(dFdx(h), dFdy(h)), fd); }`;
const uCell = { value: 0 }, uDetail = { value: 1 }, uUnder = { value: 0 }, uClothC = { value: new THREE.Color('#2a2f38') }, uVulva = { value: 0 };
const uHairC = { value: new THREE.Color('#2a1b12') }, uOil = { value: 1 }, uFresh = { value: 1 }, uKneeBlur = { value: 0 };
// landmarks (rest coordinates and texture coordinates) and their real-size parameters
const uNipL = { value: new THREE.Vector3() }, uNipR = { value: new THREE.Vector3() }, uNav = { value: new THREE.Vector3() };
const uLmUV = { value: new THREE.Vector4() }, uNavUV = { value: new THREE.Vector2() }, uKReal = { value: 1 };
const uAre = { value: new THREE.Vector4(0.14, 0.035, 0.0025, 1) }, uAreC = { value: new THREE.Color(0.86, 0.66, 0.62) };
const uNavP = { value: new THREE.Vector4() }, uXtr = { value: new THREE.Vector4() };
// skin micro-relief (skin lines and pores of a 2 cm patch, tileable; see tools/skin_detail.py), flat until it loads
const uDet = { value: (() => { const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); t.needsUpdate = true; return t; })() };
// moles and other spots of this person (rest position + real radius in dm; type, darkness, raised, seed)
const MARKS = 64;
const uMol = { value: Array.from({ length: MARKS }, () => new THREE.Vector4()) }, uMolT = { value: Array.from({ length: MARKS }, () => new THREE.Vector4()) };
const uSpot = { value: new THREE.Vector4() };
// strength of the light that scatters under the skin and back out past the shadow line: melanin in darker skin
// absorbs much of it (with the full amount, brown skin came out orange)
const uSss = { value: 1 };
// nipple style: x = Montgomery tubercles and areolar wrinkles, y = nipple darker than the areola, z = soft areola edge,
// w = shadow where the nipple meets the areola (adult women 1,1,0,1; men fewer tubercles; children soft and plain)
const uNipK = { value: new THREE.Vector4(1, 1, 0, 1) };   // x = vein visibility, y = freckles, z = mole contrast (all by skin tone)
// Nipple and areola in real size, shared by the vertex shader (the nipple really projects: it shows in profile) and
// the fragment shader (shading, pigment, tubercles). uAre = (areola radius dm, nipple radius dm, nipple projection m,
// areola mound m) for a body of base size; they grow far less than the skin round them as the breast fills.
const NIPG = `
uniform vec3 uNipL; uniform vec3 uNipR; uniform vec4 uAre; uniform float uKReal;
// round the nearer nipple, real size: x = distance (dm), y = angle (mirrored, so both sides match), z = areola radius, w = nipple radius
vec4 nipFrame(vec3 rest, float sc){
  vec3 dl = rest - uNipL, dr = rest - uNipR; bool left = dot(dl, dl) < dot(dr, dr);
  vec3 dv = left ? dl : dr; float st = max(sc / uKReal, 1.0);
  float R = uAre.x * uKReal * (1.0 + 0.3 * (min(st, 5.0) - 1.0));
  float Rn = uAre.y * uKReal * (1.0 + 0.12 * (min(st, 4.0) - 1.0));
  return vec4(length(dv) * sc, atan(dv.y, left ? dv.x : -dv.x) + (left ? 0.0 : 1.7), R, Rn);
}
// height above the skin (m): a short, round-topped cylinder on a low areolar mound
float nipHeight(vec4 f){
  float t = f.x / f.w, rr = f.x / f.z;
  float nip = uAre.z * uKReal * (1.0 - smoothstep(0.62, 1.2, t)) * (1.0 - 0.32 * min(t * t, 1.0));
  float mound = uAre.w * uKReal * (1.0 - smoothstep(0.3, 1.05, rr));
  return nip + mound;
}
float sstepD(float a, float b, float x){ float t = clamp((x - a) / (b - a), 0.0, 1.0); return 6.0 * t * (1.0 - t) / (b - a); }
// d(nipHeight)/dr (m per dm), so the shading needs no screen-space slope of a steep profile (that came out as dots)
float nipSlope(vec4 f){
  float t = f.x / f.w, rr = f.x / f.z, A = uAre.z * uKReal, B = uAre.w * uKReal;
  float S = smoothstep(0.62, 1.2, t), q = 1.0 - 0.32 * min(t * t, 1.0), dq = t < 1.0 ? -0.64 * t : 0.0;
  return A / f.w * (-sstepD(0.62, 1.2, t) * q + (1.0 - S) * dq) - B / f.z * sstepD(0.3, 1.05, rr);
}`;
function makeSkin() {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.47, metalness: 0, specularIntensity: 0.75,
    sheen: 0.08, sheenRoughness: 0.55, sheenColor: new THREE.Color(0.8, 0.45, 0.38),
    clearcoat: 0.06, clearcoatRoughness: 0.42,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uCell = uCell; sh.uniforms.uDetail = uDetail; sh.uniforms.uUnder = uUnder; sh.uniforms.uClothC = uClothC; sh.uniforms.uVulva = uVulva;
    sh.uniforms.uHairC = uHairC; sh.uniforms.uOil = uOil; sh.uniforms.uFresh = uFresh; sh.uniforms.uKneeBlur = uKneeBlur;
    Object.assign(sh.uniforms, { uDet, uMol, uMolT, uSpot, uNipK, uSss });
    Object.assign(sh.uniforms, { uNipL, uNipR, uNav, uLmUV, uNavUV, uKReal, uAre, uAreC, uNavP, uXtr });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 rest; attribute float cell; attribute float clothD; attribute vec4 fx; attribute float ani; attribute vec3 rnor; attribute vec2 skx; varying vec3 vRest; varying float vCell; varying float vCloth; varying vec4 vFx; varying float vAni; varying vec3 vRN; varying vec2 vSkx; uniform float uUnder;' + NIPG)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = rest; vCell = cell; vCloth = clothD; vFx = fx; vAni = ani; vRN = rnor; vSkx = skx;\n' +
        // (not under a top: the garment holds the nipple flat)
        'transformed += normalize(objectNormal) * nipHeight(nipFrame(rest, fx.z)) * (1.0 - uUnder * smoothstep(-0.008, 0.008, clothD));');
    // subsurface scattering (approximation): light wraps past the terminator, red travelling furthest in skin
    const lp = THREE.ShaderChunk.lights_physical_pars_fragment;
    const lambert = 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
    if (lp.includes(lambert)) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', 'uniform float uSss;\n' + lp.replace(lambert,
        `{ float nl = dot( geometryNormal, directLight.direction ); vec3 w = vec3( 0.42, 0.17, 0.11 ) * uSss;
           vec3 wrapped = clamp( ( vec3( nl ) + w ) / ( 1.0 + w ), 0.0, 1.0 ) * ( 1.0 + w * 0.35 );
           reflectedLight.directDiffuse += wrapped * directLight.color * BRDF_Lambert( material.diffuseColor ); }`));
    }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest; varying float vCell; varying float vCloth; varying vec4 vFx; varying float vAni; varying vec3 vRN; varying vec2 vSkx;\n' +
        `uniform vec4 uNipK; uniform sampler2D uDet; uniform vec4 uMol[${MARKS}]; uniform vec4 uMolT[${MARKS}]; uniform vec4 uSpot;\nvec3 gDetG; float gDetH; float gMolH; float gMolR;\n` +
        'uniform float uCell; uniform float uDetail; uniform float uUnder; uniform vec3 uClothC; uniform float uVulva; uniform vec3 uHairC; uniform float uOil; uniform float uFresh; uniform float uKneeBlur;\n' +
        'uniform vec3 uNav; uniform vec4 uLmUV; uniform vec2 uNavUV;\n' +
        'uniform vec3 uAreC; uniform vec4 uNavP; uniform vec4 uXtr;' + NOISE + NIPG + `
// nipple/areola masks: x = areola pigment (irregular, soft margin), y = nipple, z = r / areola radius, w = r / nipple radius
vec4 areola(){
  vec4 f = nipFrame(vRest, vFx.z); vec2 dir = vec2(cos(f.y), sin(f.y));
  float edge = 1.0 + 0.18 * (vn(vec3(dir * 1.5, 3.0)) - 0.5) + 0.07 * (vn(vec3(dir * 5.0, 9.0)) - 0.5);
  return vec4(1.0 - smoothstep(0.62 - 0.3 * uNipK.z, 1.04 + 0.12 * uNipK.z, f.x / (f.z * edge)), 1.0 - smoothstep(0.8, 1.15 + 0.4 * uNipK.z, f.x / f.w), f.x / f.z, f.x / f.w);
}
// Montgomery tubercles: a dozen small raised glands scattered over the outer areola (one per sector, some missing)
float tubercles(vec4 f){
  const float TAU = 6.2831853, N = 13.0;
  float k = mod(floor(f.y / TAU * N), N);
  float h = fract(sin(k * 41.37 + 7.0) * 43758.5453), h2 = fract(h * 73.1), h3 = fract(h * 19.7);
  if (h < 0.3) return 0.0;
  float ac = (k + 0.5 + (h2 - 0.5) * 0.5) / N * TAU, rc = f.z * (0.5 + 0.38 * h3);
  float d = length(f.x * vec2(cos(f.y), sin(f.y)) - rc * vec2(cos(ac), sin(ac))) / ((0.012 + 0.008 * h2) * uKReal);
  return 1.0 - smoothstep(0.2, 1.0, d);
}
// navel, in real size: x = radius (dm), yz = offset (horizontal, vertical; dm)
vec3 navelP(){ vec3 d = vRest - uNav; return vec3(length(d) * vFx.z, d.x * vFx.z, d.y * vFx.z); }
// The photograph's pores, freckles and blotches are stretched with the skin, magnified and drawn out into streaks
// (worst where the skin grew most in one direction). Blur the photo by the skin's largest stretch, keeping only its
// colour and broad tones; the fine detail is drawn procedurally at its real size instead (realP).
float skinL(){ return max(1.0, max(vAni, vFx.z / uKReal)); }
float mapBlur(){ float L = skinL(); return 1.35 * log2(L) * smoothstep(1.08, 1.5, L); }
// stretch marks: spindle-shaped bands fixed in the skin (they stretch with it), laid perpendicular to the main pull:
// rays from below the pubis on the belly, rays round the nipples and the navel, across the limbs and hips elsewhere
float stripes(float p, float along, float wid, float seed, float dp){
  float id = floor(p);
  float h = fract(sin(id * 12.9898 + seed * 78.233) * 43758.5453), h2 = fract(h * 91.7), h3 = fract(h * 47.31);
  float u = fract(p) - 0.5 - (h2 - 0.5) * 0.5;   // not evenly spaced: no ruled rows
  // long streaks with tapered ends, each with its own length; some lanes stay empty
  float seg = smoothstep(0.42, 0.72, vn(vec3(id * 0.61 + seed, along * (0.8 + 0.9 * h3) + h * 9.0, seed * 3.1)));
  float w = wid * seg * (0.4 + 1.2 * h3) * step(0.55, h) * (0.7 + 0.6 * vn(vec3(along * 4.0, id, seed)));
  float aa = dp * 0.75 + 0.18 * w + 1e-4;        // soft edges: atrophic dermis, not a cut
  float b = (1.0 - smoothstep(w * 0.5 - aa, w * 0.5 + aa, abs(u))) * smoothstep(0.0, 1.5 * dp, w);   // a line thinner than a pixel covers only part of it
  return mix(b, wid * 0.28, smoothstep(0.22, 0.45, dp));   // far away: their average lightening, no moire
}
// the photo's knee (kneecap, popliteal crease) is stretched round a lymphoedematous leg into a band: blur it away
float kneeBias(){ return 5.0 * uKneeBlur * exp(-pow((vRest.y + 3.75) / 0.5, 2.0)) * smoothstep(0.25, 0.6, abs(vRest.x)); }
// stretch marks (striae distensae): wider where the skin stretched more; clustered
float striae(vec3 r, float k, float fw){
  if (k < 0.01) return 0.0;
  const float TAU = 6.2831853;
  float wid = 0.14 + 0.22 * k, warp = (vn(r * 1.7 + 4.0) - 0.5) * 1.2 + (vn(r * 6.0 + 2.0) - 0.5) * 0.3, ax = abs(r.x);
  // belly and lower flanks: near-vertical, fanning slightly outward (rays from far below the pubis)
  vec2 bc = r.xy - vec2(0.0, -7.0); float lb = length(bc);
  float wBel = smoothstep(-0.9, -0.2, r.y) * smoothstep(3.3, 2.5, r.y) * smoothstep(1.75, 1.2, ax) * smoothstep(-0.1, 0.5, r.z);
  float sBel = stripes(atan(bc.x, bc.y) * 75.0 + warp, lb, wid, 1.0, 75.0 * fw / lb);
  // breasts and navel: rays round them (an integer count per turn: no seam)
  vec2 dn = (r - (r.x > 0.0 ? uNipL : uNipR)).xy; float ln = length(dn) + 1e-4;
  // (they start well outside the areola: where the rays converge they would be hair-thin and crowded)
  float wBr = smoothstep(1.15, 0.65, ln) * smoothstep(0.32, 0.55, ln) * smoothstep(0.0, 0.6, r.z);
  float sBr = stripes(atan(dn.x, dn.y) * (30.0 / TAU) + warp * 0.5, ln, wid, 2.0, 30.0 / TAU * fw / ln);
  vec2 dv = (r - uNav).xy; float lv = length(dv) + 1e-4;
  float wNv = smoothstep(0.95, 0.55, lv) * smoothstep(0.1, 0.22, lv) * smoothstep(0.3, 0.8, r.z);
  float sNv = stripes(atan(dv.x, dv.y) * (50.0 / TAU) + warp * 0.4, lv, wid, 3.0, 50.0 / TAU * fw / lv);
  // elsewhere: across the body's long axis (hips, buttocks, thighs, arms, back)
  float warpH = warp * 1.6 + (vn(r * vec3(0.9, 3.0, 0.9) + 11.0) - 0.5) * 1.4;   // they follow the skin's curves, not level lines
  float sH = stripes(r.y * 5.5 + warpH, (r.x < 0.0 ? -r.x : r.x) + r.z * 0.7, wid * 1.25, 4.0, 5.5 * fw);
  float wN = wNv, wB = wBr * (1.0 - wN), wE = wBel * (1.0 - wN) * (1.0 - wB), wH = max(0.0, 1.0 - wN - wB - wE);
  float line = sNv * wN + sBr * wB + sBel * wE + sH * wH;
  return line * smoothstep(0.45, 0.7, vn(r * 1.3 + 7.3)) * k;
}
// fx.z = real size of a rest-space unit (skin grown with the fat, body height): detail stays at its true size in mm
// instead of being magnified with the photo texture
// Real-size coordinates. Rest position × local skin scale (vFx.z) shears wherever that scale changes over the skin:
// the absolute position multiplies the scale's gradient, and fine noise in such a domain is drawn into streaks like
// wood grain. Instead take the rest position at the two powers of two either side of the local scale (each an exact
// similarity, so features keep their shape) and blend them, keeping the contrast of the blend.
float gRt, gRk; vec3 gRp0, gRp1, gRdx, gRdy;
void realSetup(){ float L = log2(clamp(vFx.z, 0.05, 32.0)), k = floor(L); gRt = L - k; gRk = exp2(k); gRp0 = vRest * gRk; gRp1 = gRp0 * 2.0; gRdx = dFdx(vRest); gRdy = dFdy(vRest); }
float rNorm(){ return inversesqrt((1.0 - gRt) * (1.0 - gRt) + gRt * gRt); }
float rmix(float a, float b){ return (mix(a, b, gRt) - 0.5) * rNorm() + 0.5; }
float vnR(float f, vec3 o){ return rmix(vn(gRp0 * f + o), vn(gRp1 * f + o)); }
float vnRo(float f, vec3 o){ return rmix(vn(ROT * (gRp0 * f) + o), vn(ROT * (gRp1 * f) + o)); }
// skin micro-relief tile (2 cm) at real-size coordinates p: height slope per pixel (xy) and height (z)
// (slopes per pixel from the rest position's own derivatives: those of p jump where the scale crosses a power of two,
// and came out as dotted lines along those contours)
vec3 relief(vec3 p, float sc, vec3 tw){
  vec3 tp = p * 5.0 + vec3(0.37, 0.11, 0.73), ex = gRdx * sc * 5.0, ey = gRdy * sc * 5.0;
  vec4 sx = tw.x > 0.01 ? textureGrad(uDet, tp.zy, ex.zy, ey.zy) : vec4(0.5);
  vec4 sy = tw.y > 0.01 ? textureGrad(uDet, tp.xz, ex.xz, ey.xz) : vec4(0.5);
  vec4 sz = tw.z > 0.01 ? textureGrad(uDet, tp.xy, ex.xy, ey.xy) : vec4(0.5);
  const float SL = 0.0148;   // slope encoding (m of height per tile)
  vec3 G = (tw.x * vec3(0.0, sx.g - 0.5, sx.r - 0.5) + tw.y * vec3(sy.r - 0.5, 0.0, sy.g - 0.5) + tw.z * vec3(sz.r - 0.5, sz.g - 0.5, 0.0)) * SL;
  return vec3(dot(G, ex), dot(G, ey), tw.x * sx.b + tw.y * sy.b + tw.z * sz.b - 0.5);
}
// oily T-zone (forehead, nose, chin) in rest coordinates
float tZone(vec3 r){ return smoothstep(6.5, 6.75, r.y) * smoothstep(1.0, 1.35, r.z) * smoothstep(0.55, 0.22, abs(r.x)); }
// adult female vulva in rest coordinates (dm): pudendal cleft between the labia majora, from the mons to the perineum
float vulvaMask(vec3 r){ return uVulva * smoothstep(0.03, -0.07, r.y) * smoothstep(-0.5, -0.4, r.y) * smoothstep(0.38, 0.5, r.z) * smoothstep(0.3, 0.18, abs(r.x)); }`)
      .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>
#ifdef USE_MAP
// The photo's own nipples and navel are small marks that the fat stretched into blotches: paint them out with the
// skin round them (blurred samples from just outside, blended by distance), and draw nipples and navel procedurally
// at their real size instead. (Mirroring the ring inward turned the photo's chest hair into concentric rings.)
vec4 inpaint(vec2 uv, vec2 c, float R, vec4 col){
  vec2 d = uv - c; float l = length(d); if (l >= R) return col;
  vec4 a = vec4(0.0); float ws = 0.0;
  for (int k = 0; k < 6; k++) {
    float an = float(k) * 1.0471976; vec2 sp = c + 1.55 * R * vec2(cos(an), sin(an));
    float w = 1.0 / (dot(uv - sp, uv - sp) + 1e-6); a += textureLod(map, sp, 3.5) * w; ws += w;
  }
  return mix(a / ws, col, smoothstep(0.6 * R, R, l));
}
// (the photo's nipples sit ~0.008 to the side of the mesh's nipple vertex: measured on all the skin textures)
vec4 skinTex(vec2 uv){
  float b = exp2(kneeBias() + mapBlur());
  vec4 c = textureGrad(map, uv, dFdx(uv) * b, dFdy(uv) * b);
  c = inpaint(uv, uLmUV.xy + vec2(0.008, 0.002), 0.017, c);
  c = inpaint(uv, uLmUV.zw + vec2(-0.0073, 0.002), 0.017, c);
  return inpaint(uv, uNavUV, 0.013, c);
}
#endif`)
      .replace('#include <map_fragment>', THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'skinTex( vMapUv )'))
      .replace('#include <color_fragment>', `#include <color_fragment>
      float clothM = uUnder * smoothstep(-0.008, 0.008, vCloth);
      float fwc = length(fwidth(vRest));
      float gStr = 0.0, gTub = 0.0; vec4 gAr = areola(); vec3 gNv = navelP();
      {
        // skin micro-relief: a 2 cm patch of real skin (furrows of the skin lines, pores) at its real size, projected
        // along the three axes of the skin's rest frame. Mipmapped, so what a pixel cannot resolve averages out.
        realSetup();
        vec3 rn = normalize(vRN); vec3 tw = pow(abs(rn), vec3(6.0)); tw /= dot(tw, vec3(1.0));
        vec3 r0 = relief(gRp0, gRk, tw), r1 = relief(gRp1, 2.0 * gRk, tw), rd = mix(r0, r1, gRt) * rNorm();
        gDetG = rd.xyx; gDetH = rd.z;   // height change per pixel (x, y), height
        // furrows and pores hold a little shadow
        diffuseColor.rgb *= 1.0 + 0.32 * gDetH * uDetail * vec3(0.85, 1.0, 1.1);
      }
      gMolH = 0.0; gMolR = 0.0;
      {
        // moles (naevi), and with age cherry angiomas and seborrhoeic keratoses: placed per person, fixed in the
        // skin, at their real size; one smaller than a pixel tints it by its share
        float fr = fwc * vFx.z * 0.5;   // about one pixel, in dm of skin
        for (int k = 0; k < ${MARKS}; k++) {
          vec4 M = uMol[k]; if (M.w <= 0.0) break;
          vec3 d3 = vRest - M.xyz; float d = length(d3) * vFx.z;
          if (d > M.w * 1.25 + 2.0 * fr) continue;
          vec4 T = uMolT[k];
          float e = 1.0 + 0.14 * (vn(normalize(d3 + 1e-6) * 2.5 + T.w * 17.0) - 0.5);
          float r = d / (M.w * e), cov = min(1.0, M.w * M.w / max(fr * fr, 1e-9));
          float a = (1.0 - smoothstep(0.6, 1.08, r)) * cov;
          vec3 c = T.x < 0.5 ? mix(vec3(1.0), vec3(0.52, 0.38, 0.31) * (0.9 + 0.2 * vn(vRest * 900.0 + T.w)), T.y)
                 : T.x < 1.5 ? vec3(0.86, 0.36, 0.38) : mix(vec3(1.0), vec3(0.66, 0.53, 0.42) * (0.85 + 0.3 * vn(vRest * 600.0)), T.y);
          diffuseColor.rgb *= mix(vec3(1.0), c, a * uSpot.z);
          gMolH += T.z * max(0.0, 1.0 - r * r) * M.w * 0.04 * (T.x > 1.5 ? 1.0 + 0.4 * (vn(vRest * 700.0) - 0.5) : 1.0) * smoothstep(M.w * 0.5, M.w * 0.15, fr);
          gMolR = max(gMolR, a * step(1.5, T.x));
        }
        // veins seen through thin skin (breasts, inner arms, backs of the hands, feet, legs), soft and bluish
        float vw = vSkx.x * uSpot.x;
        if (vw > 0.01) {
          vec3 vp = vRest * uKReal * 1.25; vp += 0.4 * vec3(vn(vp * 1.7 + 1.0), vn(vp * 1.7 + 7.0), vn(vp * 1.7 + 13.0));
          // (antialiasing from the pixel size, not fwidth: derivatives are undefined inside this branch)
          // a sparse, broken network of soft lines a few millimetres wide (cell walls ~6 cm apart, then finer branches),
          // blurred by the skin over them
          float e1 = cellEdge(vp * 1.3), a1 = max(1.7 * fr, 0.01);
          float l1 = (1.0 - smoothstep(0.0, 0.045 + a1, e1)) * min(1.0, 0.06 / a1) * smoothstep(0.42, 0.62, vn(vp * 0.9 + 9.0));
          float e2 = cellEdge(vp * 3.4 + 11.0), a2 = max(4.4 * fr, 0.01);
          float l2 = (1.0 - smoothstep(0.0, 0.06 + a2, e2)) * min(1.0, 0.07 / a2) * smoothstep(0.5, 0.7, vn(vp * 2.2 + 5.0)) * smoothstep(0.35, 0.6, vn(vp * 0.9 + 9.0));
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.82, 0.89, 0.99), clamp(max(l1, 0.6 * l2) * vw, 0.0, 1.0));
        }
        // freckles on sun-exposed light skin
        float fk = vSkx.y * uSpot.y; fr = fwc * vFx.z;
        if (fk > 0.01) {
          float spot = smoothstep(0.68, 0.8, vnRo(70.0, vec3(0.0))) * smoothstep(0.35, 0.75, vnRo(9.0, vec3(5.0)));
          spot = mix(spot, 0.06, smoothstep(0.002, 0.006, fr));
          diffuseColor.rgb *= 1.0 - spot * fk * 0.32 * vec3(0.55, 1.0, 1.4);
        }
      }
      {
        // skin is not one flat colour: melanin blotches and capillary blush at several scales, sparse nevi
        float fr = fwc * vFx.z;
        float mel = (vnR(2.6, vec3(0.0))-0.5)*0.08 + (vnR(9.0, vec3(5.0))-0.5)*0.07 + (vnR(31.0, vec3(9.0))-0.5)*0.05*smoothstep(0.03,0.01,fr);
        diffuseColor.rgb *= 1.0 - mel*vec3(0.75, 1.0, 1.3);
        float hb = (vnRo(5.0, vec3(21.0))-0.5)*0.12 + (vnRo(17.0, vec3(2.0))-0.5)*0.05*smoothstep(0.03,0.01,fr);
        diffuseColor.rgb *= 1.0 + hb*vec3(0.35, -0.55, -0.45);
        // very stretched, poorly drained skin is blotchy: patches of redness a hand-width across
        float bx = (vnR(1.1, vec3(31.0))-0.5)*0.18 + (vnR(3.3, vec3(17.0))-0.5)*0.08;
        diffuseColor.rgb *= 1.0 + bx * uXtr.x * vec3(0.28, -0.62, -0.5);
        // the detail the blurred photo lost, at its real size: fine mottling and follicle specks
        float lost = smoothstep(1.2, 3.0, skinL());
        if (lost > 0.0) {
          float mot = (vnR(13.0, vec3(40.0))-0.5)*0.06 + (vnR(29.0, vec3(8.0))-0.5)*0.035*smoothstep(0.02,0.008,fr);
          diffuseColor.rgb *= 1.0 - lost * mot * vec3(0.8, 1.0, 1.2);
        }
        float nev = smoothstep(0.9, 0.95, vnR(48.0, vec3(3.0))) * smoothstep(0.6, 0.75, vnR(4.0, vec3(13.0))) * smoothstep(0.012,0.004,fr);
        diffuseColor.rgb *= 1.0 - nev*0.22*vec3(0.75, 1.0, 1.15);
        // body hair: sub-pixel strands darken the skin on average from afar; close up they resolve into strands
        // (rest space: follicles do not multiply when the skin grows, so hair thins out on stretched skin)
        float hd = vFx.w;
        if (hd > 0.01) {
          vec3 hp = vRest * vec3(80.0, 7.0, 80.0);
          float sk = 0.07 + fwc * 80.0 * 0.5;
          float strand = (1.0 - smoothstep(0.0, sk, abs(vn(hp)-0.5))) * smoothstep(0.3, 0.6, vn(hp*vec3(1.3,1.9,1.3)+11.0))
                       * smoothstep(0.45, 0.62, vn(hp*vec3(0.35,1.6,0.35)+17.0));   // short hairs, not long swirling lines
          float near = smoothstep(0.9, 0.25, fwc * 80.0);
          float far = 0.36 * (0.35 + 1.3 * vn(vRest*vec3(38.0, 14.0, 38.0)));   // clumps and partings, not a flat tint
          float cov = mix(far, strand * 0.9 * min(1.0, 0.1 / sk), near) * hd;
          diffuseColor.rgb = mix(diffuseColor.rgb, uHairC, clamp(cov, 0.0, 0.9));
        }
      }
      // stretch marks (overstretched skin): thin clustered streaks, pink when recent, silvery with time
      // stretch marks: violaceous when recent, pale and silvery when old
      float sm = striae(vRest, vFx.x * (1.0 - clothM), fwc); gStr = sm;
      if (sm > 0.0) {
        vec3 c0 = diffuseColor.rgb;
        vec3 freshC = c0 * vec3(1.06, 0.8, 0.9);
        vec3 oldC = mix(c0, vec3(dot(c0, vec3(0.3, 0.59, 0.11))), 0.45) * 1.1 + 0.025;
        diffuseColor.rgb = mix(c0, mix(oldC, freshC, uFresh), sm * 0.8);
      }
      {
        // nipples and areolae: pigment deepest near the nipple, granular toward a soft, uneven margin; paler tubercles
        float cm = 1.0 - clothM; vec4 nf = nipFrame(vRest, vFx.z);
        float inner = 1.0 - smoothstep(0.05, 0.7, gAr.z), margin = smoothstep(0.5, 1.0, gAr.z);
        float pig = gAr.x * (1.0 - margin * 0.5 * smoothstep(0.35, 0.7, vnR(16.0, vec3(3.0))));
        vec3 ac = uAreC * (1.0 - 0.1 * inner) * (0.95 + 0.1 * vnR(7.0, vec3(1.0)));
        diffuseColor.rgb *= mix(vec3(1.0), ac, pig * cm);
        float tipC = 1.0 - smoothstep(0.0, 0.65, gAr.w);
        diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.84, 0.81, 0.81), vec3(0.88, 0.8, 0.8), tipC), gAr.y * cm * uNipK.y);
        // occlusion in the angle where the nipple meets the areola
        float base = smoothstep(0.85, 1.05, gAr.w) * (1.0 - smoothstep(1.1, 1.6, gAr.w)) * step(0.0004, uAre.z);
        diffuseColor.rgb *= 1.0 - 0.1 * base * cm * uNipK.w;
        gTub = tubercles(nf) * gAr.x * uNipK.x;
        diffuseColor.rgb *= 1.0 + 0.05 * gTub * cm * vec3(1.0, 1.04, 1.04);
        // navel: a dark slit that narrows sideways as the belly grows; in super obesity a tight dome (hernia)
        // with a puckered scar in its middle and pinker, shiny stretched skin
        float nOut = uNavP.y, slit = length(vec2(gNv.y * (1.0 + 1.8 * uNavP.x), gNv.z));
        float pit = 1.0 - smoothstep(0.03, 0.1 + 0.05 * uNavP.x, slit);
        float knot = 1.0 - smoothstep(0.03, 0.07, gNv.x), dome = 1.0 - smoothstep(0.12, 0.32, gNv.x);
        diffuseColor.rgb *= 1.0 - 0.55 * pit * mix(1.0, 0.2, nOut) * vec3(0.85, 1.0, 1.05) * cm;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.88, 0.74, 0.72), knot * nOut * cm);
        diffuseColor.rgb *= 1.0 + dome * nOut * 0.07 * vec3(0.4, -0.7, -0.5) * cm;
      }
      {
        float vm = vulvaMask(vRest), ax = abs(vRest.x);
        float cleft = exp(-pow(ax / 0.02, 2.0)), lab = exp(-pow((ax - 0.07) / 0.05, 2.0));
        diffuseColor.rgb *= 1.0 - vm * (0.38 * cleft + 0.12 * lab) * vec3(0.9, 1.05, 1.05);
      }
      diffuseColor.rgb = mix(diffuseColor.rgb, uClothC, clothM);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      {
        // pores and fine lines scatter light (rougher), the T-zone is oilier (glossier)
        roughnessFactor = clamp(roughnessFactor + (vnR(95.0, vec3(0.0))-0.5)*0.14 + (vnR(8.0, vec3(4.0))-0.5)*0.12 - 0.16*tZone(vRest)*uOil, 0.22, 1.0);
        // stretch marks are smooth (no skin lines) and the stretched dome of an everted navel is taut and shiny
        roughnessFactor = max(0.22, roughnessFactor - 0.14 * gStr - 0.16 * uNavP.y * (1.0 - smoothstep(0.1, 0.3, gNv.x)));
        // tense, stretched skin over a large fat mass is a little smoother and glossier (kept slight: more made the
        // belly shine like a balloon)
        roughnessFactor = max(0.3, roughnessFactor - 0.04 * smoothstep(1.4, 3.2, skinL()));
        roughnessFactor = mix(roughnessFactor, 0.85, gMolR);
      }
      roughnessFactor = mix(roughnessFactor, 0.92, clothM);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
      material.clearcoat *= (0.35 + 2.2 * tZone(vRest) * uOil) * (1.0 - clothM);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        float fw = length(fwidth(vRest)), fr = fw * vFx.z;
        // each relief is drawn only once its features span ~8 pixels: slopes are taken per 2x2 pixel block, and
        // features a few pixels across came out as blocky, pixelated grain
        // (pores and the crossing skin lines come from the relief map, gDetG)
        float fine = (vnRo(30.0, vec3(0.0))-0.5) * smoothstep(0.0042,0.0021,fr);
        float c = vCell*uCell; float cel = 0.0;
        // cellulite: shallow "orange-peel" dimples where fibrous septa tether the skin (subtle in real skin)
        // (real size, ~1–3 cm: the dimples are tethers between fat lobules and do not grow with the skin)
        if (c > 0.001) { float a = vnR(4.5, vec3(0.0)); float b = vnR(9.5, vec3(3.1)); cel = -(smoothstep(0.5,0.85,a) + 0.35*smoothstep(0.55,0.9,b)) * c * smoothstep(0.05,0.02,fr); }
        // chronic lymphedema skin (legs, extreme grades): cobblestone relief
        float ly = vFx.y; float lym = 0.0;
        // zero-mean relief: a relief with an offset turns the edge of the affected area into a shaded ring
        // cobblestones about a centimetre across and the follicular pits of peau d'orange, at their real size
        if (ly > 0.001) { lym = -(pow(abs(vnR(7.0, vec3(0.0))-0.5)*2.0, 0.6) - 0.45 + 0.4*(vnR(18.0, vec3(0.0)) - 0.5) + 0.5*(smoothstep(0.62, 0.8, vnR(55.0, vec3(0.0))) - 0.12)*smoothstep(0.0023, 0.0011, fr)) * ly * smoothstep(0.05,0.02,fr); }
        float vm = vulvaMask(vRest), ax = abs(vRest.x);
        float vul = vm * (-0.0045 * exp(-pow(ax / 0.022, 2.0)) + 0.0022 * exp(-pow((ax - 0.075) / 0.05, 2.0)));
        // striae are slightly depressed (atrophic); the dip is only resolved close up: from a screen-space slope of a
        // line a pixel or two wide it came out as a dotted, stitched double line
        float atro = gStr * smoothstep(0.016, 0.005, fr);
        vec2 gDhN = vec2(0.0);
        float h = (fine*0.00022 - atro*0.0005 + cel*0.0008 + lym*0.0025 + gMolH) * uDetail * (1.0 - clothM) + vul * (1.0 - clothM);
        {
          // nipple (a few millimetres high), puffy areola with tubercles and fine wrinkles; navel pit or dome
          float cm = 1.0 - clothM;
          // the nipple's own shape (also displaced in the vertex shader, for its profile), tubercles, and fine
          // concentric wrinkles of the areola and creases on the nipple, resolved only close up
          vec4 nf = nipFrame(vRest, vFx.z); vec2 ndir = vec2(cos(nf.y), sin(nf.y));
          vec2 dhN = nipSlope(nf) * vec2(dFdx(nf.x), dFdy(nf.x));
          float wr = (vn(vec3(nf.x / uKReal * 170.0, ndir * 3.0)) - 0.5) * 0.00012 * gAr.x * smoothstep(0.0008, 0.0004, fr) * uNipK.x;
          float cr = (vnRo(200.0, vec3(0.0)) - 0.5) * 0.0002 * gAr.y * smoothstep(0.0007, 0.00035, fr) * (0.3 + 0.7 * uNipK.x);
          float hp = 0.00012 * uKReal * gTub + wr + cr;
          float nIn = uNavP.x * (1.0 - uNavP.y), nOut = uNavP.y;
          float slit = length(vec2(gNv.y * (1.0 + 1.8 * uNavP.x), gNv.z));
          float pitH = -0.004 * uKReal * nIn * (1.0 - smoothstep(0.02, 0.12, slit));
          float pucker = sin(atan(gNv.z, gNv.y) * 9.0 + 4.0 * vn(vec3(gNv.yz * 40.0, 1.0))) * smoothstep(0.02, 0.05, gNv.x) * smoothstep(0.13, 0.06, gNv.x);
          float knotH = (-0.0025 * (1.0 - smoothstep(0.0, 0.05, gNv.x)) + 0.0005 * pucker) * nOut;
          h += (hp + pitH + knotH) * cm; gDhN = dhN * cm;
        }
        normal = bumpG(-vViewPosition, normal, vec2(dFdx(h), dFdy(h)) + gDhN + gDetG.xy * 0.8 * uDetail * (1.0 - clothM), faceDirection);
      }`);
  };
  m.customProgramCacheKey = () => 'skin-v18';
  return m;
}
const skin = makeSkin();
const genitals = new Genitals(scene, NOISE);   // adult male, shown only without underwear
const pubic = new PubicHair(scene);            // adults only, shown only without underwear
const eyeMat = new THREE.MeshPhysicalMaterial({ roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03, alphaTest: 0.5 });  // cornea: alpha 0 in the texture
// The texture's iris is a saturated red-brown that no real eye has. Keep its fibres and limbal ring, recolour it to
// the person's own iris colour (drawn per person from the frequencies for the skin tone), and take the red cast off
// the sclera.
const uIris = { value: new THREE.Color(0.1, 0.042, 0.016) };
eyeMat.onBeforeCompile = (sh) => {
  sh.uniforms.uIris = uIris;
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec3 uIris;')
    .replace('#include <map_fragment>', `#include <map_fragment>
    #ifdef USE_MAP
    {
      // iris centres and radius in the texture (two eyes side by side)
      vec2 uv = vMapUv; float r = min(distance(uv, vec2(0.703, 0.702)), distance(uv, vec2(0.290, 0.292)));
      float iris = 1.0 - smoothstep(0.104, 0.118, r);
      float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      vec3 ic = uIris * clamp(l / 0.05, 0.0, 2.6);
      // warmer collarette round the pupil, as in most real irises
      ic *= mix(vec3(1.0), vec3(1.25, 1.05, 0.8), smoothstep(0.075, 0.045, r) * (1.0 - smoothstep(0.03, 0.04, r)));
      vec3 sc = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.33))), 0.45) * vec3(1.02, 1.0, 0.98);
      diffuseColor.rgb = mix(sc, ic, iris);
    }
    #endif`);
};
eyeMat.customProgramCacheKey = () => 'eye-v1';
// iris colours (linear RGB) and their frequency by skin tone (light, medium, tan, dark)
const IRIS = [[0.028, 0.012, 0.006], [0.085, 0.036, 0.014], [0.15, 0.095, 0.03], [0.1, 0.14, 0.06], [0.09, 0.17, 0.27], [0.19, 0.23, 0.27]];
const IRIS_P = [[0.02, 0.3, 0.2, 0.12, 0.26, 0.1], [0.15, 0.45, 0.22, 0.08, 0.08, 0.02], [0.5, 0.4, 0.1, 0, 0, 0], [0.8, 0.2, 0, 0, 0, 0]];
function setIris() {
  let t = ((state.face ^ 0x2c1b3c6d) >>> 0) / 4294967296; t = (t * 9301 + 0.2127) % 1;
  const P = IRIS_P[state.tone]; let k = 0, acc = P[0];
  while (k < P.length - 1 && t > acc) acc += P[++k];
  uIris.value.setRGB(...IRIS[k]);
}
function hairMaterial(extra = {}) {
  return new THREE.MeshStandardMaterial({ visible: false, alphaToCoverage: true, alphaTest: 0.04, side: THREE.DoubleSide, roughness: 0.62, metalness: 0, ...extra });
}
const hairMats = { short02: hairMaterial({ normalScale: new THREE.Vector2(0.6, 0.6) }), ponytail01: hairMaterial(), brows: hairMaterial({ roughness: 0.8 }), lashes: hairMaterial({ roughness: 0.7, opacity: 0.6 }) };

// ---------------- textures (MakeHuman CC0), loaded on demand ----------------
const texLoader = new THREE.TextureLoader();
const texCache = new Map();
let manifest = null;
function loadTex(url, srgb = true) {
  if (texCache.has(url)) return texCache.get(url);
  const p = new Promise((res, rej) => texLoader.load(url, (t) => {
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    res(t);
  }, undefined, rej));
  texCache.set(url, p);
  return p;
}
const lin = (hex) => new THREE.Color(hex);           // colour in the linear working space
let skinAvg = null, skinKey = '';
function skinKeyFor() {
  const y = state.age, dark = state.tone >= 2 ? 'dark' : 'light';
  const grp = y < 35 ? 'young' : y < 60 ? 'middleage' : 'old';
  const sx = y < 10 ? 'm' : state.sex ? 'm' : 'f';    // before puberty the torso is the same for both sexes
  return `${grp}-${dark}-${sx}`;
}
function applySkinTint() {
  const tone = lin(TONES[state.tone][1]);
  uSss.value = [1, 0.85, 0.6, 0.45][state.tone];
  if (skinAvg) skin.color.setRGB(tone.r / skinAvg[0], tone.g / skinAvg[1], tone.b / skinAvg[2]);
  else skin.color.copy(tone);
}
function refreshSkinTexture() {
  if (!manifest) return;
  const k = skinKeyFor();
  if (k === skinKey) { applySkinTint(); return; }
  skinKey = k;
  const info = manifest.skins[k];
  loadTex(info.file).then((t) => {
    if (skinKey !== k) return;
    const had = !!skin.map;
    skin.map = t; skinAvg = info.avg; applySkinTint();
    if (!had) skin.needsUpdate = true;
  }).catch(() => {});
}
function hairColor() {
  const y = state.age, dark = state.tone >= 2;
  const c = lin(y < 12 && !dark ? '#5b412e' : dark ? '#17110d' : '#35251a');
  c.lerp(lin('#8f8a84'), smooth(38, 72, y)).lerp(lin('#d8d4cc'), smooth(68, 90, y) * 0.55);
  return c;
}
function applyHairColors() {
  if (!manifest) return;
  const h = hairColor(), H = manifest.hair;
  const set = (mat, c, mean) => mat.color.setRGB(c.r / mean, c.g / mean, c.b / mean);
  set(hairMats.short02, h, H.short02.mean); set(hairMats.ponytail01, h, H.ponytail01.mean);
  const b = h.clone().lerp(lin(state.tone >= 2 ? '#120c09' : '#2a1d14'), 0.45);
  set(hairMats.brows, b, H.brows.mean);
  set(hairMats.lashes, lin(state.tone >= 2 ? '#0d0907' : '#1c130d'), H.lashes.mean);
  // the base lashes are thick, like mascara: thinner on men and children
  hairMats.lashes.opacity = state.sex || state.age < 14 ? 0.45 : 0.62;
  setIris();
}
const ghostMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
  uniforms: { color: { value: new THREE.Color('#2e9e6a') } },
  vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=-mv.xyz; gl_Position=projectionMatrix*mv; }',
  fragmentShader: 'uniform vec3 color; varying vec3 vN; varying vec3 vV; void main(){ float f=1.0-abs(dot(normalize(vN),normalize(vV))); f=pow(f,3.0); gl_FragColor=vec4(color, 0.03+0.9*f); }',
});

// ---------------- body ----------------
let colorTimer = 0;
let E, SD, RD, geo, mesh, ghostGeo, ghost, coarse, fine, fineN, rPos, rNor, fineRest, lastSolve;
const proxies = {};   // hair, eyebrows, eyelashes, eyes
const tables = new Map();
let tableTimer = 0;
function table(sex, age) {
  const k = sex + '|' + age;
  if (tables.has(k)) return tables.get(k);
  // while dragging, use the nearest table and compute the exact one on a pause
  let best = null, bd = Infinity;
  for (const t of tables.values()) if (t.sexK === sex && Math.abs(t.ageK - age) < bd) { bd = Math.abs(t.ageK - age); best = t; }
  if (best && bd > 0) {
    clearTimeout(tableTimer);
    tableTimer = setTimeout(() => { if (!tables.has(k)) { const t = E.buildTable(sex, ageParam(age)); t.sexK = sex; t.ageK = age; tables.set(k, t); update(); } }, 220);
    return best;
  }
  const t = E.buildTable(sex, ageParam(age)); t.sexK = sex; t.ageK = age; tables.set(k, t);
  return t;
}

function solve(st, kg) {
  const t = table(st.sex, st.age);
  const h = st.cm / 100, bmi = kg / (h * h);
  const bf = bodyFat(bmi, st.age, st.sex);
  const rho = density(bf);                       // kg/L
  const air = 2.6 * (h / 1.75) ** 3 * (st.age < 12 ? 0.8 : 1); // residual lung air + gas (L)
  const VL = kg / rho + air;
  const k = h / t.H;                              // metres per model decimetre
  const Vmodel = VL / (1000 * k ** 3);
  const r = BodyEngine.solveF(t, Vmodel);
  return { ...r, k, bmi, bf, rho, air, VL };
}

function shape(st, kg, P) {
  const s = solve(st, kg);
  const sp = { sex: st.sex, age: ageParam(st.age), f: s.f, face: faceOf(st.face | 0) };
  let info = E.evaluate(sp, P);
  // the table is built in one pass; posing the arms before the fat changes the volume a little: one secant step
  const Vt = s.VL / (1000 * s.k ** 3), V1 = E.volume(P);
  if (!s.clampLo && !s.clampHi && Math.abs(V1 / Vt - 1) > 0.004) {
    const { fs, vs } = table(st.sex, st.age);
    let i = 1; while (i < fs.length - 1 && fs[i] < s.f) i++;
    const slope = (vs[i] - vs[i - 1]) / (fs[i] - fs[i - 1]);
    if (slope > 0) { sp.f = s.f + (Vt - V1) / slope; info = E.evaluate(sp, P); s.f = sp.f; }
  }
  const [lo] = E.bounds(P);
  const Vm = E.volume(P) * s.k ** 3 * 1000;
  return { ...s, ...info, lo, modelKg: (Vm - s.air) * s.rho };
}

function toWorld(src, dst, s) {
  for (let i = 0; i < src.length; i += 3) {
    dst[i] = src[i] * s.k; dst[i + 1] = (src[i + 1] - s.lo) * s.k; dst[i + 2] = (src[i + 2] - 0.25) * s.k;
  }
}

let colorF = null;
// Per-vertex colour = modulation over the photographic texture: occlusion in folds, intertrigo, acanthosis, venous stasis;
// fx = (stretch marks, lymphedema skin).
const hash3 = (x, y, z) => { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); };
// Moles of this person (seeded by the face), and with age cherry angiomas and seborrhoeic keratoses: positions on the
// rest skin (more on the trunk, back and arms; none on the scalp, palms, soles or genitals), real radius in dm.
function placeMarks() {
  const m = E.m, F = m.fields, b = m.base, nv = E.nv, age = state.age;
  let sd = (state.face ^ 0x5bd1e995) >>> 0;
  const rnd = () => { sd = (sd + 0x6D2B79F5) >>> 0; let t = sd; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const cum = new Float64Array(nv); let tot = 0;
  for (let i = 0; i < nv; i++) {
    let w = 0;
    if (E.isBody[i]) {
      const y = b[i * 3 + 1], x = b[i * 3];
      w = (1.2 * clamp(1 - F.armL[i] - F.armR[i] - F.legL[i] - F.legR[i] - F.head[i], 0, 1) + (F.armL[i] + F.armR[i]) * (1 - 0.7 * F.hand[i])
        + (F.legL[i] + F.legR[i]) * 0.8 * (1 - 0.8 * F.foot[i]) + F.head[i] * 0.6 * smooth(6.95, 6.6, y)) * E.restArea[i];
      if (PubicHair.density(x, y, b[i * 3 + 2], state.sex) > 0.05) w = 0;
    }
    tot += Math.max(0, w); cum[i] = tot;
  }
  const pick = () => { const v = rnd() * tot; let lo = 0, hi = nv - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < v) lo = mid + 1; else hi = mid; } return lo; };
  const pv = 0.6 + 0.8 * rnd();   // some people have many moles, some few
  const nNev = Math.round((age < 3 ? 2 : age < 20 ? 3 + (age - 3) * 1.4 : age < 50 ? 27 : Math.max(12, 27 - (age - 50) * 0.3)) * pv);
  const nAng = Math.round(clamp((age - 30) * 0.5, 0, 22) * (0.5 + rnd()));
  const nSeb = Math.round(clamp((age - 45) * 0.3, 0, 12) * (0.5 + rnd()));
  const list = [];
  for (let k = 0; k < nNev; k++) list.push([0, 0.009 + 0.02 * rnd() ** 2, 0.5 + 0.4 * rnd(), rnd() < 0.35 ? 1 : 0]);
  for (let k = 0; k < nAng; k++) list.push([1, 0.004 + 0.009 * rnd(), 1, 0.6]);
  for (let k = 0; k < nSeb; k++) list.push([2, 0.02 + 0.03 * rnd(), 0.5 + 0.4 * rnd(), 1]);
  for (let k = 0; k < MARKS; k++) {
    const M = uMol.value[k], T = uMolT.value[k];
    if (k < list.length && tot > 0) {
      const i = pick(), L = list[k];   // the fine mesh keeps the coarse vertices first, on the smoothed surface
      M.set(fineRest[i * 3], fineRest[i * 3 + 1], fineRest[i * 3 + 2], L[1]); T.set(L[0], L[2], L[3], rnd());
    } else M.set(0, 0, 0, 0);
  }
  uSpot.value.set([1, 0.7, 0.3, 0.12][state.tone], [0.7, 0.3, 0.05, 0][state.tone] * smooth(3, 10, age) * (0.4 + 0.8 * rnd()), [1, 0.85, 0.6, 0.45][state.tone], 0);
}
// skin covered by each hair mesh, softened: the scalp under the hair takes the hair's colour, so the hair mesh's edge
// is not a helmet sitting on bare skin. Covered = fitted to a hair vertex whose texture is opaque there (the mesh
// itself reaches down to the eyebrows: its front rows are transparent strand tips)
const scalpCov = {}, hairAlpha = {};
function readAlpha(k, tex) {
  const im = tex.image, S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, S, S);
  hairAlpha[k] = { S, a: g.getImageData(0, 0, S, S).data };
  delete scalpCov[k];
  if (E && coarse && lastSolve) buildColors(coarse, lastSolve.T);
}
function scalpMask(k) {
  if (scalpCov[k]) return scalpCov[k];
  const p = E.m.proxies[k], ha = hairAlpha[k];
  if (!p || !ha) return null;
  const nv = E.nv, F = E.m.fields, A = new Float32Array(nv), B = new Float32Array(nv), op = new Uint8Array(p.n);
  for (let r = 0; r < p.nr; r++) {
    // (texture flipped on load: v up)
    const x = Math.min(ha.S - 1, Math.max(0, Math.floor(p.uv[r * 2] * ha.S))), y = Math.min(ha.S - 1, Math.max(0, Math.floor((1 - p.uv[r * 2 + 1]) * ha.S)));
    if (ha.a[(y * ha.S + x) * 4 + 3] > 200) op[p.map[r]] = 1;
  }
  for (let v = 0; v < p.n; v++) if (op[v]) for (let q = 0; q < 3; q++) { const i = p.refs[v * 3 + q]; if (F.head[i] > 0.5) A[i] = 1; }
  for (let it = 0; it < 2; it++) {
    for (let i = 0; i < nv; i++) { let sm = A[i], n = 1; for (let a = E.adjPtr[i]; a < E.adjPtr[i + 1]; a++) { sm += A[E.adj[a]]; n++; } B[i] = sm / n; }
    A.set(B);
  }
  for (let i = 0; i < nv; i++) A[i] = smooth(0.3, 0.85, A[i]);
  return (scalpCov[k] = A);
}
function buildColors(P = coarse, T = 0) {
  const m = E.m, b = m.base, F = m.fields, nv = E.nv;
  colorF = lastSolve ? lastSolve.f : null;
  const out = new Float32Array(nv * 3), fxC = new Float32Array(nv * 3), hairD = new Float32Array(nv * 3), skC = new Float32Array(nv * 3);
  // a tan shows more on light skin; veins show through light, thin skin
  const tanAmt = [0.15, 0.12, 0.07, 0.03][state.tone] * smooth(2, 14, state.age);
  const kReal = lastSolve ? lastSolve.k * 10 : 1;   // body height relative to the 1.73 m base mesh
  // body hair (terminal hair): limbs from puberty, chest and abdominal trail in adult men only
  const aL = smooth(13, 20, state.age), aT = smooth(17, 25, state.age);
  const cav = new Float32Array(nv); E.cavity(P, cav, 5);
  const cav2 = new Float32Array(nv); E.cavity(P, cav2, 14);
  const area = new Float32Array(nv); E.vertexArea(P, area);
  const nrm = new Float32Array(nv * 3); E.vertexNormals(P, nrm);
  const Tp = Math.max(0, T), yrs = state.age;
  const fold = smooth(0.15, 1.5, Tp), acan = smooth(0.3, 2.0, Tp) * smooth(10, 16, yrs), stasis = smooth(1.6, 4.0, Tp) * smooth(16, 30, yrs);
  const lymphSkin = smooth(2.2, 5.0, Tp), dep = smooth(1.2, 4.0, Tp);
  const fresh = smooth(60, 25, yrs);           // recent (pink) vs old (silvery) stretch marks
  uFresh.value = smooth(55, 30, yrs);
  uKneeBlur.value = smooth(2.4, 4.4, Tp);
  const sc = lastSolve ? 1 / lastSolve.k : 10;  // model dm per metre
  const scalp = state.age >= 2 ? scalpMask(state.sex ? 'hairM' : 'hairF') : null;
  const hc = hairColor(), tc = lin(TONES[state.tone][1]);
  for (let i = 0; i < nv; i++) {
    let r = 1, g = 1, bl = 1;
    if (E.isBody[i] || E.isGen[i]) {
      const x = b[i * 3], y = b[i * 3 + 1], z = b[i * 3 + 2];
      // occlusion: fine concavity (creases) and broad concavity (between fat lobes)
      const ao = clamp(cav[i] / 0.07, 0, 1) * 0.55 + clamp(cav2[i] / 0.3, 0, 1) * 0.45;
      const occ = 1 - (0.42 + 0.12 * dep) * Math.pow(ao, 0.85);
      r *= occ; g *= occ; bl *= occ;
      // intertrigo in deep folds (moisture/friction): reddish brown
      const it = clamp(cav[i] / 0.06 - 0.35, 0, 1) * fold;
      r *= 1 - (0.05 + 0.05 * dep) * it; g *= 1 - (0.16 + 0.12 * dep) * it; bl *= 1 - (0.14 + 0.08 * dep) * it;
      // dependent rubor: skin that faces the floor under a heavy apron or roll is dusky red (stasis, friction)
      const down = clamp(-nrm[i * 3 + 1] - 0.15, 0, 1) * (1 - F.head[i]) * (1 - F.hand[i]) * (1 - F.foot[i]) * dep;
      r *= 1 - 0.04 * down; g *= 1 - 0.15 * down; bl *= 1 - 0.09 * down;
      // acanthosis nigricans: nape, armpits, groin
      const nape = F.neck[i] * smooth(0.0, -0.3, z) + F.head[i] * smooth(6.4, 6.0, y) * smooth(-0.2, -0.5, z);
      const axil = (F.upperarm[i] * F.chest[i]) * 4;
      const groin = F.thigh[i] * F.pelvis[i] * 4 * smooth(1.3, 0.55, Math.abs(x)) * smooth(-0.35, 0.1, restN ? restN[i * 3 + 2] : 0);   // inguinal crease only, not a ring round the hips
      const an = clamp(nape + axil + groin, 0, 1) * acan * (0.6 + 0.4 * hash3(x * 3, y * 3, z * 3));
      r *= 1 - 0.3 * an; g *= 1 - 0.38 * an; bl *= 1 - 0.42 * an;
      // ochre stasis dermatitis on the legs (lymphedema / venous insufficiency)
      const st = F.shin[i] * smooth(-5.2, -7.0, y) * stasis * (0.55 + 0.45 * hash3(x * 2.1, y * 2.1, z * 2.1));
      r *= 1 - 0.12 * st; g *= 1 - 0.32 * st; bl *= 1 - 0.42 * st;
      // stretch marks where skin stretched beyond ~1.8× its original area
      const strReg = clamp(F.abdomen[i] + F.pelvis[i] + F.breast[i] + F.thigh[i] * 0.9 + F.upperarm[i] * 0.8 + (F.chest[i] * smooth(3.8, 2.6, y)), 0, 1);
      const ratio = area[i] / Math.max(1e-6, E.restArea[i]);
      fxC[i * 3] = strReg * smooth(1.7, 3.6, ratio) * smooth(9, 14, yrs) * (0.7 + 0.3 * fresh);
      fxC[i * 3 + 1] = F.shin[i] * smooth(-4.8, -6.8, y) * lymphSkin;   // starts well below the knee: no ring at knee height
      fxC[i * 3 + 2] = clamp(Math.sqrt(Math.max(ratio, 0.25)) * kReal, 0.4, 5);
      {
        const nzr = restN ? restN[i * 3 + 2] : 0, nyr = restN ? restN[i * 3 + 1] : 0, fz = clamp(nzr, 0, 1);
        let limbs, trunk = 0;
        if (state.sex) {
          limbs = F.shin[i] * (0.75 + 0.25 * fz) * smooth(-7.75, -7.3, y) + F.thigh[i] * 0.55 * (0.55 + 0.45 * clamp(nzr + 0.3, 0, 1)) * smooth(-0.4, -1.3, y)
            + F.forearm[i] * 0.85 + F.upperarm[i] * 0.2 + F.hand[i] * 0.14 + F.foot[i] * 0.18 * clamp(nyr + 0.2, 0, 1);
          const chest = (F.chest[i] + F.breast[i]) * fz * Math.exp(-((x / 1.15) ** 2)) * smooth(3.1, 3.7, y) * smooth(5.0, 4.4, y) * 1.0;
          const trail = fz * Math.exp(-((x / 0.24) ** 2)) * smooth(-0.15, 0.35, y) * smooth(2.1, 1.6, y) * 0.8;
          trunk = chest + trail + F.abdomen[i] * fz * 0.1 + (F.pelvis[i] + F.abdomen[i] + F.chest[i]) * clamp(-nzr, 0, 1) * 0.04;
        } else {
          limbs = F.shin[i] * 0.1 + F.forearm[i] * 0.14 + F.thigh[i] * 0.03;   // fine vellus hair
        }
        hairD[i * 3] = clamp(limbs * aL + trunk * aT, 0, 1) / Math.pow(Math.max(1, ratio), 0.6) * (1 - F.head[i]);
      }
      // vascular redness: knees, elbows, cheeks, nose, ears, hands and feet are pinker than the trunk
      const nzr = restN ? restN[i * 3 + 2] : 0;
      // kneecap only (front), and it disappears under the thigh lobes in extreme obesity: no pink ring round the leg
      const knee = F.thigh[i] * F.shin[i] * 4 * smooth(0.25, 0.75, nzr) * (1 - 0.8 * lymphSkin), elbow = F.upperarm[i] * F.forearm[i] * 4 * clamp(-nzr + 0.2, 0, 1);
      const cheek = F.head[i] * Math.exp(-(((Math.abs(x) - 0.42) / 0.22) ** 2) - (((y - 6.62) / 0.22) ** 2)) * clamp(nzr, 0, 1);
      const nose = F.head[i] * Math.exp(-((x / 0.12) ** 2) - (((y - 6.72) / 0.14) ** 2)) * smooth(1.45, 1.65, z);
      const ears = F.head[i] * smooth(0.62, 0.72, Math.abs(x)) * smooth(6.2, 6.5, y) * smooth(7.1, 6.85, y);
      const red = clamp(knee * 0.8 + elbow * 0.6 + cheek * 0.9 + nose * 0.7 + ears * 0.6 + F.hand[i] * 0.45 + F.foot[i] * 0.5, 0, 1);
      r *= 1 + 0.03 * red; g *= 1 - 0.075 * red; bl *= 1 - 0.065 * red;
      {
        // sun-exposed skin (face, neck, V of the chest, shoulders, forearms, backs of the hands, lower legs) is a
        // little darker and warmer than skin that is usually covered (trunk, buttocks, breasts)
        const front = clamp(nzr, 0, 1), backS = clamp(-nzr, 0, 1);
        const sun = clamp(F.head[i] * 0.9 + F.neck[i] * 0.85 + F.chest[i] * front * smooth(4.7, 5.4, y) * Math.exp(-((x / 0.8) ** 2)) * 0.6
          + F.chest[i] * backS * smooth(4.9, 5.6, y) * 0.45 + F.forearm[i] * 0.9 + F.hand[i] * 0.85 + F.upperarm[i] * 0.4
          + F.shin[i] * 0.55 + F.foot[i] * 0.45, 0, 1) * (1 - F.breast[i]);
        const tn = sun * tanAmt;
        r *= 1 - 0.3 * tn; g *= 1 - 0.62 * tn; bl *= 1 - 0.85 * tn;
        skC[i * 3 + 1] = sun;
        // superficial veins: where the skin is thin, and over a breast or belly stretched tight; the fat of the limbs hides them
        const fem = !state.sex, older = smooth(35, 75, yrs);
        let vein = F.breast[i] * (fem ? 1 : 0.25) * (0.6 + 0.4 * smooth(1.0, 2.5, ratio)) * smooth(11, 16, yrs)
          + F.forearm[i] * 0.45 + F.hand[i] * (0.45 + 0.4 * older) + F.foot[i] * 0.5 + F.neck[i] * 0.12 + F.upperarm[i] * 0.18
          + F.shin[i] * (fem ? 0.45 : 0.3) * (0.6 + 0.6 * older) + F.thigh[i] * clamp(0.2 - nzr, 0, 1) * (fem ? 0.35 : 0.12)
          + F.abdomen[i] * smooth(2.0, 4.5, ratio) * 0.35;
        vein *= 1 - 0.55 * smooth(0.4, 2.5, Tp) * clamp(1 - F.breast[i] - F.abdomen[i], 0, 1);
        skC[i * 3] = clamp(vein, 0, 1) * (1 - F.head[i]);
      }
      if (scalp && scalp[i] > 0) {
        // scalp under the hair: hair-coloured; along the hairline, fine short hairs (drawn like body hair)
        const a = scalp[i];
        r *= 1 + (hc.r / tc.r - 1) * 0.85 * a; g *= 1 + (hc.g / tc.g - 1) * 0.85 * a; bl *= 1 + (hc.b / tc.b - 1) * 0.85 * a;
        hairD[i * 3] = Math.max(hairD[i * 3], 3.2 * a * (1 - a));
      }
      if (yrs >= 18) { const ph = PubicHair.density(x, y, z, state.sex) * 0.42; r *= 1 - ph; g *= 1 - ph * 1.12; bl *= 1 - ph * 1.2; }   // dense hair hides the skin
      void sc;
    }
    out[i * 3] = r; out[i * 3 + 1] = g; out[i * 3 + 2] = bl;
  }
  const fc = new Float32Array(SD.n * 3), rc = new Float32Array(RD.n * 3);
  SD.apply(out, fc); SD.gather(fc, rc, 3);
  geo.setAttribute('color', new THREE.BufferAttribute(rc, 3));
  {
    // the skin scale per vertex comes from the area of its own faces and jumps between neighbours: smooth it
    const A = new Float32Array(nv), B = new Float32Array(nv);
    for (let i = 0; i < nv; i++) A[i] = fxC[i * 3 + 2];
    for (let it = 0; it < 4; it++) {
      for (let i = 0; i < nv; i++) { let sm = A[i], n = 1; for (let a = E.adjPtr[i]; a < E.adjPtr[i + 1]; a++) { sm += A[E.adj[a]]; n++; } B[i] = sm / n; }
      A.set(B);
    }
    for (let i = 0; i < nv; i++) fxC[i * 3 + 2] = A[i];
  }
  const ff = new Float32Array(SD.n * 3), rf = new Float32Array(RD.n * 3);
  SD.apply(fxC, ff); SD.gather(ff, rf, 3);
  const fh = new Float32Array(SD.n * 3), rh = new Float32Array(RD.n * 3);
  SD.apply(hairD, fh); SD.gather(fh, rh, 3);
  // largest stretch of the skin round each vertex (edge length / rest length), smoothed: drives the photo blur
  const aniC = new Float32Array(nv * 3);
  {
    const A = new Float32Array(nv), B = new Float32Array(nv);
    for (let i = 0; i < nv; i++) {
      let mx = 1;
      for (let a = E.adjPtr[i]; a < E.adjPtr[i + 1]; a++) {
        const j = E.adj[a];
        const d = Math.hypot(P[i * 3] - P[j * 3], P[i * 3 + 1] - P[j * 3 + 1], P[i * 3 + 2] - P[j * 3 + 2]);
        const d0 = Math.hypot(b[i * 3] - b[j * 3], b[i * 3 + 1] - b[j * 3 + 1], b[i * 3 + 2] - b[j * 3 + 2]);
        if (d0 > 1e-6) mx = Math.max(mx, d / d0);
      }
      A[i] = Math.min(mx, 12);
    }
    for (let it = 0; it < 3; it++) {
      for (let i = 0; i < nv; i++) { let s = A[i], n = 1; for (let a = E.adjPtr[i]; a < E.adjPtr[i + 1]; a++) { s += A[E.adj[a]]; n++; } B[i] = s / n; }
      A.set(B);
    }
    for (let i = 0; i < nv; i++) aniC[i * 3] = A[i];
  }
  const fa = new Float32Array(SD.n * 3), ra2 = new Float32Array(RD.n * 3);
  SD.apply(aniC, fa); SD.gather(fa, ra2, 3);
  const aniR = new Float32Array(RD.n); for (let i = 0; i < RD.n; i++) aniR[i] = ra2[i * 3];
  geo.setAttribute('ani', new THREE.BufferAttribute(aniR, 1));
  {
    const fs = new Float32Array(SD.n * 3), rs = new Float32Array(RD.n * 3);
    SD.apply(skC, fs); SD.gather(fs, rs, 3);
    const a = geo.getAttribute('skx');
    for (let i = 0; i < RD.n; i++) { a.array[i * 2] = rs[i * 3]; a.array[i * 2 + 1] = rs[i * 3 + 1]; }
    a.needsUpdate = true;
  }
  placeMarks();
  const fx = new Float32Array(RD.n * 4);
  for (let i = 0; i < RD.n; i++) { fx[i * 4] = rf[i * 3]; fx[i * 4 + 1] = rf[i * 3 + 1]; fx[i * 4 + 2] = rf[i * 3 + 2]; fx[i * 4 + 3] = rh[i * 3]; }
  geo.setAttribute('fx', new THREE.BufferAttribute(fx, 4));
  // body hair colour follows the scalp hair, greying with age
  uHairC.value.copy(lin(state.tone >= 2 ? '#120c09' : '#2a1b12')).lerp(lin('#a9a49c'), 0.6 * smooth(45, 85, state.age));
  // ptosis: a heavy breast turns its nipple down and forward over the belly. The nipple is kept on the skin
  // that faces forward and down instead of on top of the chest (it slides over the breast as the fat grows)
  {
    const pt = smooth(0.8, 3.0, Tp);
    [uNipL, uNipR].forEach((U, sd) => {
      const ni = E.nipIdx[sd]; let best = ni, bs = -1e9;
      for (let i = 0; i < nv; i++) {
        if ((F.breast[i] < 0.2 && F.chest[i] < 0.5) || b[i * 3] * b[ni * 3] <= 0 || Math.abs(b[i * 3]) < 0.35) continue;
        const d = Math.hypot(b[i * 3] - b[ni * 3], b[i * 3 + 1] - b[ni * 3 + 1], b[i * 3 + 2] - b[ni * 3 + 2]);
        if (d > 1.1 || cav[i] > 0.012 || cav2[i] > 0.05) continue;   // not in a crease
        let lip = 0;   // nor on the lip of one (a crease next to it)
        for (let a = E.adjPtr[i]; a < E.adjPtr[i + 1]; a++) if (cav[E.adj[a]] > 0.02) { lip = 1; break; }
        if (lip) continue;
        const sc = pt * (nrm[i * 3 + 2] - 1.3 * Math.max(0, nrm[i * 3 + 1]) - 1.5 * Math.max(0, -nrm[i * 3 + 1] - 0.35) - 0.5 * d) - (1 - pt) * 4 * d;
        if (sc > bs) { bs = sc; best = i; }
      }
      U.value.set(fineRest[best * 3], fineRest[best * 3 + 1], fineRest[best * 3 + 2]);
    });
  }
  refreshSkinTexture(); applyHairColors();
}

// underwear as a distance field (dm, on the base body): clean edge computed per pixel
function clothField() {
  const b = E.m.base, F = E.m.fields, nv = E.nv, out = new Float32Array(nv * 3);
  const nipR = [1, -1].map(sd => { let z = -1e9, p = null; for (let i = 0; i < nv; i++) if (E.isBody[i] && F.breast[i] > 0.3 && b[i * 3] * sd > 0 && b[i * 3 + 2] > z) { z = b[i * 3 + 2]; p = [b[i * 3], b[i * 3 + 1], b[i * 3 + 2]]; } return p; });
  const bra = !state.sex;   // covered girls and women always get a top
  for (let i = 0; i < nv; i++) {
    const x = b[i * 3], y = b[i * 3 + 1], z = b[i * 3 + 2], ax = Math.abs(x);
    let d;
    if (F.armL[i] + F.armR[i] + F.hand[i] > 0.2 || F.head[i] > 0.2) d = -1;
    else {
      const wf = smooth(-0.3, 0.5, z);
      const cut = (-1.0 + 0.92 * smooth(0.35, 1.55, ax)) * (1 - wf) + (-0.6 + 1.0 * smooth(0.25, 1.35, ax)) * wf;
      d = Math.min(0.95 - y, y - cut);
      if (bra) {
        for (const p of nipR) d = Math.max(d, 0.6 - Math.hypot(x - p[0], (y - p[1]) * 1.12, (z - p[2]) * 0.8));
        d = Math.max(d, Math.min(3.56 - y, y - 3.28));
      }
    }
    out[i * 3] = d;
  }
  const fo = new Float32Array(SD.n * 3); SD.apply(out, fo);
  const a = new Float32Array(SD.n); for (let i = 0; i < SD.n; i++) a[i] = fo[i * 3];
  const ra = new Float32Array(RD.n); SD.gather(a, ra, 1);
  geo.setAttribute('clothD', new THREE.BufferAttribute(ra, 1));
}

const covered = () => state.under || state.age < 18;   // under 18: always in underwear
let lastCovered = null;
function rebuildIndex() {
  lastCovered = covered();
  geo.setIndex(Array.from(RD.idx[0]));   // the MakeHuman genital helper is replaced by anatomy.js
  ghostGeo.setIndex(Array.from(SD.idx[0]));
  uUnder.value = covered() ? 1 : 0;
  uVulva.value = !state.sex && state.age >= 18 && !covered() ? 1 : 0;
}

let ghostKey = '';
function updateGhost() {
  ghost.visible = state.ghost;
  if (!state.ghost) return;
  const h = state.cm / 100;
  const healthyKg = (state.age >= 18 ? 22 : (iotf('OW', state.age, state.sex) - 3)) * h * h;
  const k = [state.sex, state.age, state.cm].join('|');
  if (k === ghostKey) return;
  ghostKey = k;
  const P = new Float32Array(E.nv * 3);
  const s = shape(state, healthyKg, P);
  const W = new Float32Array(E.nv * 3); toWorld(P, W, s);
  const pos = ghostGeo.attributes.position.array; SD.apply(W, pos);
  ghostGeo.attributes.position.needsUpdate = true; ghostGeo.computeVertexNormals();
}

function frame(force) {
  const box = new THREE.Box3().setFromBufferAttribute(geo.attributes.position);
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const aspect = camera.aspect, vf = THREE.MathUtils.degToRad(camera.fov) / 2;
  const hf = Math.atan(Math.tan(vf) * aspect);
  const need = Math.max(size.y * 0.56 / Math.tan(vf), Math.max(size.x, size.z) * 0.62 / Math.tan(hf)) + size.z * 0.5;
  const target = new THREE.Vector3(0, c.y * 0.98, 0);
  if (force || !userZoomed) {
    const dir = camera.position.clone().sub(controls.target).normalize();
    camAnim = { from: camera.position.clone(), to: target.clone().add(dir.multiplyScalar(need)), tf: controls.target.clone(), tt: target, t: 0 };
  }
  // shadow follows the body size
  const r = Math.max(size.x, size.y, size.z) * 0.75;
  const sc = key.shadow.camera; sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r; sc.near = 0.1; sc.far = 20; sc.updateProjectionMatrix();
  blob.scale.set(size.x * 0.75 + 0.2, Math.max(size.z, 0.3) * 1.5 + 0.15, 1);
  key.target.position.copy(c);
  key.position.copy(c).add(new THREE.Vector3(2.2, 4.2, 3.2));
}
let camAnim = null;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

function updateProxies(s) {
  const hairK = state.sex ? 'hairM' : 'hairF';
  for (const [k, o] of Object.entries(proxies)) {
    const vis = k === 'hairM' || k === 'hairF' ? k === hairK && state.age >= 2 : true;
    o.mesh.visible = vis;
    if (!vis) continue;
    fitProxy(coarse, o.p, o.tmp);
    const pos = o.geo.attributes.position.array, map = o.p.map, t = o.tmp;
    for (let i = 0; i < map.length; i++) {
      const a = map[i] * 3, b = i * 3;
      pos[b] = t[a] * s.k; pos[b + 1] = (t[a + 1] - s.lo) * s.k; pos[b + 2] = (t[a + 2] - 0.25) * s.k;
    }
    o.geo.attributes.position.needsUpdate = true;
    o.geo.computeVertexNormals();
    o.geo.computeBoundingSphere();
  }
}

function updateAnatomy(s, W) {
  const nude = state.age >= 18 && !covered();
  genitals.visible = nude && state.sex === 1;
  if (nude && state.sex === 1) lastAnatomy = genitals.update(E, W, s, state.age, lin(TONES[state.tone][1]));
  pubic.mesh.visible = nude;
  if (nude) {
    if (pubic.sex !== state.sex) pubic.build(fineRest, SD.idx[0], state.sex);
    // body hair greys later and less than scalp hair: a growing share of white strands among pigmented ones
    pubic.update(fine, fineN, lin(state.tone >= 2 ? '#120c09' : '#2a1b12'), lin('#bdb8b0'), 0.7 * smooth(45, 88, state.age), s.k);
  }
}
let lastAnatomy = null;

// nipples, areolae and navel at their real size (areola ≈ 2.8 cm across in men, 3.8 cm in women; Hussain et al. 2003)
function setLandmarks(s) {
  const adult = smooth(10, 17, state.age), fem = state.sex ? 0 : adult;
  uKReal.value = s.k * 10;
  // areola radius, nipple radius (dm); nipple projection and areolar mound (m). Men's nipples flatten as the chest
  // fills; children's are small and flat
  const flat = state.sex ? 1 - 0.45 * smooth(1.0, 3.5, s.T) : 1;
  const kid = 1 - adult, puffy = kid * smooth(0.05, 0.8, s.T);   // obese children's chest fat widens and lifts the areola a little
  uAre.value.set(0.11 + 0.03 * adult + 0.05 * fem + 0.04 * puffy, 0.02 + 0.015 * adult + 0.02 * fem, (0.0004 + 0.0016 * adult + 0.0035 * fem) * flat, 0.00015 + 0.00035 * adult + 0.0009 * fem + 0.0004 * puffy);
  uNipK.value.set(adult * (state.sex ? 0.45 : 1), 0.45 + 0.55 * adult - 0.15 * adult * state.sex, kid, adult);
  const dark = state.tone / (TONES.length - 1);
  const c = new THREE.Color(0.84, 0.64, 0.6).lerp(new THREE.Color(0.58, 0.5, 0.5), dark);   // more melanin in the areola on darker skin
  c.lerp(new THREE.Color(0.78, 0.58, 0.55), 0.5 * fem * (1 - dark));
  uAreC.value.copy(c.lerp(new THREE.Color(0.9, 0.76, 0.74).lerp(c, 0.6), 1 - adult));   // children: paler, small
  uNavP.value.set(s.navDeep ?? 0, s.navOut ?? 0, 0, 0);
  uXtr.value.set(smooth(1.2, 4.0, s.T), 0, 0, 0);
}

let pending = false, prevBox = 0;
function update() { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; apply(); }); } }
function apply() {
  if (!E) { renderUI(null); return; }
  const s = shape(state, state.kg, coarse);
  lastSolve = s;
  const W = new Float32Array(E.nv * 3); toWorld(coarse, W, s); lastW = W;
  SD.apply(W, fine);
  SD.normals(fine, fineN, [0, 1]);
  SD.gather(fine, rPos, 3); SD.gather(fineN, rNor, 3);
  geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true;
  geo.computeBoundingSphere();
  updateProxies(s);
  updateAnatomy(s, W);
  uCell.value = (state.sex ? 0.25 : 1) * smooth(26, 45, s.bf) * smooth(12, 20, state.age) * (1 - 0.5 * smooth(2.0, 4.0, s.T));
  setLandmarks(s);
  if (colorF === null || Math.abs(colorF - s.f) > 0.06) { clearTimeout(colorTimer); colorTimer = setTimeout(() => buildColors(coarse, lastSolve.T), 90); }
  updateGhost();
  if (covered() !== lastCovered) { clothField(); rebuildIndex(); }
  const bw = Math.round(geo.boundingSphere.radius * 20);
  if (bw !== prevBox) { prevBox = bw; frame(false); }
  renderUI(s);
  if (card.key) fillCard();
}

// ---------------- body-part cards (click a part; works at every age) ----------------
let lastW = null, restN = null, neckRing = null, kneeY = 0;
const card = { key: null, obj: null, vi: -1, ci: -1, down: null };
const raycaster = new THREE.Raycaster();
const cardEl = $('card'), pinEl = $('pin');
function healthyKg() {
  const h = state.cm / 100;
  return (state.age >= 18 ? 22 : (iotf('OW', state.age, state.sex) - 3)) * h * h;
}
function nearestCoarse(p) {
  let best = -1, bd = Infinity;
  for (let i = 0; i < E.nv; i++) {
    if (!E.isBody[i]) continue;
    const dx = lastW[i * 3] - p.x, dy = lastW[i * 3 + 1] - p.y, dz = lastW[i * 3 + 2] - p.z, d = dx * dx + dy * dy + dz * dz;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
function pickAt(cx, cy) {
  if (!E || !lastW) return;
  const r = renderer.domElement.getBoundingClientRect();
  raycaster.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera);
  const objs = [mesh, genitals.shaft, genitals.scrotum, pubic.mesh, ...Object.values(proxies).map(o => o.mesh)].filter(o => o.visible);
  const hit = raycaster.intersectObjects(objs, false)[0];
  if (!hit) { closeCard(); return; }
  const o = hit.object, f = hit.face;
  const near = [f.a, f.b, f.c].map(i => [i, new THREE.Vector3().fromBufferAttribute(o.geometry.attributes.position, i).distanceToSquared(hit.point)]).sort((a, b) => a[1] - b[1])[0][0];
  const ci = nearestCoarse(hit.point);
  let key;
  if (o === genitals.shaft) key = 'penis';
  else if (o === genitals.scrotum) key = 'scrotum';
  else if (o === pubic.mesh) key = 'pubicHair';
  else if (o === proxies.hairM?.mesh || o === proxies.hairF?.mesh) key = 'hair';
  else if (o === proxies.eyes?.mesh || o === proxies.lashes?.mesh) key = 'eyes';
  else if (o === proxies.brows?.mesh) key = 'face';
  else key = classifyPart(E, ci, restN, { covered: covered(), adult: state.age >= 18, sex: state.sex, kneeY });
  Object.assign(card, { key, obj: o, vi: near, ci });
  fillCard();
  cardEl.hidden = false; pinEl.hidden = false;
  placeCard();
}
function fillCard() {
  const P = PARTS[card.key], s = lastSolve; if (!P || !s) return;
  // adult-equivalent BMI: children are scaled to the IOTF lines that join BMI 25 at age 18
  const bmiEq = state.age >= 18 ? s.bmi : s.bmi * 25 / iotf('OW', Math.max(2, state.age), state.sex);
  const lvl = weightLevel(bmiEq), hk = healthyKg();
  const ctx = {
    sex: state.sex, age: state.age, kid: state.age < 18, kg: state.kg, cm: state.cm, bf: s.bf, bmi: s.bmi, bmiEq, lvl, kgOver: Math.max(0, state.kg - hk),
    fatCm: fatAt(E, card.ci, s, state.sex),
    waist: E.girth(coarse, E.waistRing) * s.k * 100, hip: E.girth(coarse, E.hipRing) * s.k * 100,
    neck: E.girth(coarse, neckRing) * s.k * 100, healthyKg: hk, penis: lastAnatomy,
  };
  $('cardT').textContent = P.name;
  $('cardL').textContent = `${fmt(state.kg, state.kg < 100 ? 1 : 0)} kg · ${LEVEL_NAMES[lvl]}`;
  $('cardD').textContent = P.base(ctx) + ' ' + P.lv(ctx)[lvl];
  const facts = P.facts(ctx);
  if (ctx.kgOver >= 0.5) facts.push({ label: 'Above a healthy weight', value: `${fmt(ctx.kgOver, 0)} kg` });
  $('cardF').innerHTML = facts.map(f => `<dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd>`).join('');
  $('cardF').hidden = !facts.length;
}
function closeCard() { card.key = null; cardEl.hidden = true; pinEl.hidden = true; }
const _v = new THREE.Vector3();
function placeCard() {
  if (!card.key) return;
  const o = card.obj;
  if (!o.visible) { closeCard(); return; }
  _v.fromBufferAttribute(o.geometry.attributes.position, card.vi).applyMatrix4(o.matrixWorld).project(camera);
  const W = stage.clientWidth, cv = renderer.domElement, top = cv.offsetTop;
  const x = (_v.x * 0.5 + 0.5) * cv.clientWidth, y = top + (-_v.y * 0.5 + 0.5) * cv.clientHeight;
  pinEl.style.left = x + 'px'; pinEl.style.top = y + 'px';
  const cw = cardEl.offsetWidth, ch = cardEl.offsetHeight, gap = 18;
  let left, tt;
  if (W < 560) {   // narrow screens: card in the half of the canvas away from the point, so it never hides it
    left = (W - cw) / 2;
    tt = y > top + cv.clientHeight / 2 ? top + 10 : top + cv.clientHeight - ch - 10;
  } else {
    left = x + gap; if (left + cw > W - 12) left = x - gap - cw; left = clamp(left, 12, Math.max(12, W - cw - 12));
    tt = clamp(y - ch / 2, 12, Math.max(12, stage.clientHeight - ch - 12));
  }
  cardEl.style.left = left + 'px'; cardEl.style.top = tt + 'px';
}
renderer.domElement.addEventListener('pointerdown', (e) => { card.down = e.button === 0 ? [e.clientX, e.clientY, performance.now()] : null; });
renderer.domElement.addEventListener('pointerup', (e) => {
  const d = card.down; card.down = null;
  if (!d || Math.hypot(e.clientX - d[0], e.clientY - d[1]) > 6 || performance.now() - d[2] > 650) return;   // a drag rotates; a click picks
  pickAt(e.clientX, e.clientY);
});
$('cardX').addEventListener('click', closeCard);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && card.key) closeCard(); });

// ---------------- UI ----------------
function classify(bmi, age, male) {
  if (age < 2) return { name: 'No BMI cut-off under age 2', c: '#6b7075', kid: true };
  if (age < 18) {
    const ow = iotf('OW', age, male), ob = iotf('OB', age, male);
    if (bmi >= ob) return { name: 'Obesity (IOTF)', c: '#d44a2a', kid: true, ow, ob };
    if (bmi >= ow) return { name: 'Overweight (IOTF)', c: '#c99a12', kid: true, ow, ob };
    return { name: 'Not overweight (IOTF)', c: '#2e9e6a', kid: true, ow, ob };
  }
  return CLASSES.find(k => bmi < k.max);
}
function risk(bmi, waist, male, age) {
  if (age < 18) return '—';
  const high = male ? waist > 102 : waist > 88;
  if (bmi < 18.5) return 'Increased (malnutrition)';
  if (bmi < 25) return high ? 'Increased' : 'Low';
  if (bmi < 30) return high ? 'High' : 'Increased';
  if (bmi < 35) return high ? 'Very high' : 'High';
  if (bmi < 40) return 'Very high';
  return 'Extremely high';
}

function renderUI(s) {
  const h = state.cm / 100, bmi = state.kg / (h * h);
  const male = state.sex, cl = classify(bmi, state.age, male);
  document.documentElement.style.setProperty('--cls', cl.c);
  $('kgBig').textContent = fmt(state.kg, state.kg < 100 ? 1 : 0);
  $('bmiBig').textContent = fmt(bmi, 1);
  $('clsBig').textContent = cl.name + (state.age >= 18 && bmi >= 50 ? ' · super obesity' : '');
  // healthy range
  const lo = (state.age >= 18 ? 18.5 : state.age >= 2 ? iotf('OW', state.age, male) - 5.5 : 0) * h * h;
  const hi = (state.age >= 18 ? 24.9 : state.age >= 2 ? iotf('OW', state.age, male) - 0.01 : 0) * h * h;
  const over = state.kg - hi, under = lo - state.kg;
  let head;
  if (state.age < 2) head = 'Under age 2, BMI does not classify: the reference is the WHO weight-for-length curve';
  else if (over > 0.5) head = `${cl.name}: ${fmt(over, 0)} kg above a healthy weight`;
  else if (under > 0.5) head = `${cl.name}: ${fmt(under, 0)} kg below a healthy weight`;
  else head = `${cl.name}: within the range for ${fmt(state.cm, 0)} cm`;
  $('headline').textContent = head;
  const flags = [];
  if (state.age >= 18 && bmi < 13) flags.push('A BMI below 13 is usually incompatible with life without treatment.');
  if (state.kg > 635) flags.push('Above the heaviest human ever recorded (~635 kg): extrapolated shape.');
  if (s && s.clampLo) flags.push(`The skeleton and organs cannot shrink further: the model shows the anatomical minimum (${fmt(s.modelKg, 0)} kg).`);
  if (s && s.clampHi) flags.push(`Model limit for this height: the shape corresponds to ~${fmt(s.modelKg, 0)} kg.`);
  $('flag').textContent = flags.join(' ');
  if (!s) return;
  const waist = E.girth(coarse, E.waistRing) * s.k * 100, hip = E.girth(coarse, E.hipRing) * s.k * 100;
  const fatKg = state.kg * s.bf / 100;
  const whtr = waist / state.cm, whr = waist / hip;
  const wLim = male ? [94, 102] : [80, 88];
  const figs = [
    ['BMI', fmt(bmi, 1), 'kg/m²', cl.kid && cl.ow ? `IOTF cut-offs at this age: ${fmt(cl.ow, 1)} and ${fmt(cl.ob, 1)}` : 'Weight ÷ height²'],
    ['Body fat', fmt(s.bf, 0), '%', `${fmt(fatKg, 1)} kg fat · ${fmt(state.kg - fatKg, 1)} kg lean`],
    ['Waist on the model', fmt(waist, 0), 'cm', state.age >= 18 ? (waist >= wLim[1] ? 'Substantially increased risk' : waist >= wLim[0] ? 'Increased risk' : 'Below the risk cut-off') + ` (${wLim[0]}/${wLim[1]} cm)` : 'At navel height'],
    ['Waist ÷ height', fmt(whtr, 2), '', whtr >= 0.6 ? 'Well above 0.5' : whtr >= 0.5 ? 'Above 0.5: at risk' : 'Below 0.5'],
    ['Hip on the model', fmt(hip, 0), 'cm', `Waist ÷ hip ${fmt(whr, 2)} (cut-off ${male ? '0.90' : '0.85'})`],
    ['Healthy weight', state.age < 2 ? '—' : `${fmt(lo, 0)}–${fmt(hi, 0)}`, state.age < 2 ? '' : 'kg', state.age < 18 ? 'Below the IOTF overweight cut-off' : `BMI 18.5 to 24.9 at ${fmt(state.cm, 0)} cm`],
    ['Comorbidity risk', risk(bmi, waist, male, state.age), '', 'WHO/NIH table (BMI × waist)'],
    ['Body volume', fmt(s.VL, 0), 'L', `Density ${fmt(s.rho, 3)} kg/L (Siri)`],
  ];
  $('figs').innerHTML = figs.map(([k, v, u, n]) => `<div class="fig"><div class="k">${k}</div><div class="v">${v}<small>${u}</small></div><div class="n">${n}</div></div>`).join('');
  $('lead').textContent = `${male ? 'Male' : 'Female'}, ${state.age} ${state.age === 1 ? 'year' : 'years'} old, ${fmt(state.cm, 0)} cm and ${fmt(state.kg, 1)} kg. Values are estimated with population formulas; the 3D shape is fitted so that the body volume, at the estimated density, adds up to this weight.`;
  const pos = clamp((bmi - 15) / 45, 0, 1) * 100;
  $('mk').style.left = pos + '%';
}

function renderScale() {
  const segs = [[15, 18.5, '#3b8fd0', 'Under'], [18.5, 25, '#2e9e6a', 'Healthy'], [25, 30, '#c99a12', 'Overweight'], [30, 35, '#e07a24', 'Ob. I'], [35, 40, '#d44a2a', 'Ob. II'], [40, 60, '#a3192b', 'Obesity III']];
  $('scaleBar').insertAdjacentHTML('afterbegin', segs.map(([a, b, c, n]) => `<div style="width:${(b - a) / 45 * 100}%;background:${c}" title="${n}">${(b - a) >= 5 ? n : ''}</div>`).join(''));
}

function renderTrack() {
  const h = state.cm / 100, stops = [];
  const zones = [[18.5, '#3b8fd0'], [25, '#2e9e6a'], [30, '#c99a12'], [35, '#e07a24'], [40, '#d44a2a'], [Infinity, '#a3192b']];
  let prev = 0;
  for (const [b, c] of zones) {
    const kg = Math.min(1000, b * h * h);
    const u = clamp(uFromKg(Math.max(20, kg)) / 10, 0, 100);
    stops.push(`${c} ${prev}%`, `${c} ${u}%`); prev = u;
    if (u >= 100) break;
  }
  $('weight').style.setProperty('--trk', `linear-gradient(90deg,${stops.join(',')})`);
}
function renderTicks() {
  $('ticks').innerHTML = [20, 50, 100, 200, 500, 1000].map(k => `<span style="left:${uFromKg(k) / 10}%">${k}</span>`).join('');
}

function syncInputs() {
  $('weight').value = Math.round(uFromKg(state.kg));
  if (document.activeElement !== $('weightNum')) $('weightNum').value = String(Math.round(state.kg * 10) / 10);
  $('age').value = state.age; $('ageOut').textContent = state.age + (state.age === 1 ? ' year' : ' years');
  $('height').value = state.cm; $('heightOut').textContent = state.cm + ' cm';
  $('autoH').checked = state.autoH;
  $('sexF').setAttribute('aria-pressed', String(!state.sex)); $('sexM').setAttribute('aria-pressed', String(!!state.sex));
  $('ghost').checked = state.ghost; $('under').checked = covered(); $('under').disabled = state.age < 18; $('spin').checked = state.spin;
  $('underNote').hidden = state.age >= 18;
  [...$('tones').children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === state.tone)));
  renderTrack();
}

$('tones').innerHTML = TONES.map(([n, c], i) => `<button style="background:${c}" aria-label="${n} skin" aria-pressed="false" data-i="${i}"></button>`).join('');
renderScale(); renderTicks();

const setKg = (kg) => { state.kg = clamp(Math.round(kg * 10) / 10, 20, 1000); syncInputs(); update(); snap(); };
$('weight').addEventListener('input', (e) => setKg(kgFromU(+e.target.value)));
$('weightNum').addEventListener('change', (e) => { const v = parseFloat(String(e.target.value).replace(',', '.')); if (isFinite(v)) setKg(v); else syncInputs(); });
$('minus').addEventListener('click', () => setKg(state.kg - 0.5));
$('plus').addEventListener('click', () => setKg(state.kg + 0.5));
function bodyChanged(full) {
  if (state.autoH) state.cm = typicalHeight(state.age, state.sex);
  syncInputs();
  if (E && full) { clothField(); rebuildIndex(); }
  clearTimeout(colorTimer);
  if (E) colorTimer = setTimeout(() => buildColors(coarse, lastSolve ? lastSolve.T : 0), full ? 0 : 120);
  update(); snap();
}
$('age').addEventListener('input', (e) => { state.age = +e.target.value; bodyChanged(false); });
$('height').addEventListener('input', (e) => { state.cm = +e.target.value; state.autoH = false; syncInputs(); update(); snap(); });
$('autoH').addEventListener('change', (e) => { state.autoH = e.target.checked; bodyChanged(false); });
$('sexF').addEventListener('click', () => { state.sex = 0; bodyChanged(true); });
$('sexM').addEventListener('click', () => { state.sex = 1; bodyChanged(true); });
$('faceNew').addEventListener('click', () => { state.face = (1 + Math.random() * 2147483646) | 0; bodyChanged(true); });
$('tones').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; state.tone = +b.dataset.i; syncInputs(); if (E) buildColors(coarse, lastSolve ? lastSolve.T : 0); snap(); });
$('ghost').addEventListener('change', (e) => { state.ghost = e.target.checked; ghostKey = ''; update(); snap(); });
$('under').addEventListener('change', (e) => { state.under = e.target.checked; if (E) rebuildIndex(); snap(); });
$('spin').addEventListener('change', (e) => { state.spin = e.target.checked; snap(); });

const VIEWS = { vFront: 0, vThree: Math.PI / 4.5, vSide: Math.PI / 2, vBack: Math.PI };
for (const [id, az] of Object.entries(VIEWS)) {
  $(id).addEventListener('click', () => {
    stage.querySelectorAll('#views button').forEach(b => b.setAttribute('aria-pressed', String(b.id === id)));
    userZoomed = false; state.spin = false; $('spin').checked = false;
    const t = controls.target, d = camera.position.distanceTo(t);
    camera.position.set(t.x + Math.sin(az) * d, t.y + d * 0.08, t.z + Math.cos(az) * d);
    frame(true);
  });
}

// ---------------- history ----------------
let rows = [], dbCol = null;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const esc = (v) => String(v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
function loadLocal() { try { rows = JSON.parse(localStorage.getItem('fatio.measurements') || '[]'); } catch { rows = []; } }
function saveLocal() { try { localStorage.setItem('fatio.measurements', JSON.stringify(rows)); } catch {} }
function renderLog() {
  const sorted = [...rows].filter(r => r && isFinite(+r.kg)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  $('log').innerHTML = sorted.length ? sorted.map(r => {
    const h = (+r.cm) / 100, bmi = (+r.kg) / (h * h);
    const [y, mo, d] = String(r.date).split('-');
    return `<li><button class="row" data-id="${esc(r.id)}"><span class="w">${esc(fmt(+r.kg, 1))} kg</span> · BMI ${esc(fmt(bmi, 1))}<div class="d">${esc(`${y}-${mo}-${d}`)} · ${esc(r.age)} years · ${esc(r.cm)} cm</div></button><span></span><button class="del" aria-label="Delete measurement" data-del="${esc(r.id)}">×</button></li>`;
  }).join('') : '<li class="empty">No measurements yet. Set the weight and press “Log today\'s measurement”.</li>';
  drawChart(sorted.slice().reverse());
}
function drawChart(list) {
  const svg = $('chart'), W = svg.clientWidth || 600, H = 240, pad = [40, 16, 28, 12];
  const ink = getComputedStyle(document.body).color;
  if (list.length < 2) { svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="${ink}" opacity=".6" font-size="14">The chart appears once there are two measurements.</text>`; return; }
  const ks = list.map(r => +r.kg), h = state.cm / 100;
  const healthy = 24.9 * h * h, ob = 30 * h * h;
  const lo = Math.min(...ks, healthy) * 0.95, hi = Math.max(...ks, ob) * 1.03;
  const t0 = Date.parse(list[0].date), t1 = Date.parse(list[list.length - 1].date) || t0 + 1;
  const X = (r) => pad[0] + (Date.parse(r.date) - t0) / Math.max(1, t1 - t0) * (W - pad[0] - pad[1]);
  const Y = (kg) => pad[3] + (1 - (kg - lo) / (hi - lo)) * (H - pad[2] - pad[3]);
  const line = list.map((r, i) => `${i ? 'L' : 'M'}${X(r).toFixed(1)},${Y(+r.kg).toFixed(1)}`).join('');
  svg.innerHTML = `
    <rect x="${pad[0]}" y="${Y(healthy)}" width="${W - pad[0] - pad[1]}" height="${Math.max(0, Y(lo) - Y(healthy))}" fill="#2e9e6a" opacity=".12"/>
    <line x1="${pad[0]}" x2="${W - pad[1]}" y1="${Y(ob)}" y2="${Y(ob)}" stroke="#d44a2a" stroke-dasharray="4 4"/>
    <text x="${W - pad[1]}" y="${Y(ob) - 5}" text-anchor="end" font-size="13" fill="#d44a2a">BMI 30 · ${fmt(ob, 0)} kg</text>
    <text x="${W - pad[1]}" y="${Y(healthy) + 16}" text-anchor="end" font-size="13" fill="#2e9e6a">Healthy up to ${fmt(healthy, 0)} kg</text>
    <path d="${line}" fill="none" stroke="${ink}" stroke-width="2.5"/>
    ${list.map(r => `<circle cx="${X(r)}" cy="${Y(+r.kg)}" r="4.5" fill="${ink}"/>`).join('')}
    <text x="${pad[0] - 6}" y="${Y(ks[0]) + 4}" text-anchor="end" font-size="13" fill="${ink}">${esc(fmt(ks[0], 0))}</text>
    <text x="${pad[0]}" y="${H - 8}" font-size="13" fill="${ink}" opacity=".7">${esc(list[0].date)}</text>
    <text x="${W - pad[1]}" y="${H - 8}" text-anchor="end" font-size="13" fill="${ink}" opacity=".7">${esc(list[list.length - 1].date)}</text>`;
}
const chartRO = new ResizeObserver(() => renderLog()); chartRO.observe($('chart'));
$('save').addEventListener('click', async () => {
  const r = { id: today(), date: today(), kg: state.kg, age: state.age, cm: state.cm, sex: state.sex, at: Date.now() };
  rows = rows.filter(x => x.id !== r.id).concat(r); renderLog();
  if (dbCol) { try { await dbCol.doc(r.id).set(r); } catch (e) { $('store').textContent = 'Could not save to the cloud right now; kept in this browser only.'; saveLocal(); } }
  else saveLocal();
});
$('log').addEventListener('click', async (e) => {
  const del = e.target.closest('[data-del]'), row = e.target.closest('[data-id]');
  if (del) {
    const id = del.dataset.del; rows = rows.filter(x => x.id !== id); renderLog();
    if (dbCol) { try { await dbCol.doc(id).delete(); } catch {} } else saveLocal();
  } else if (row) {
    const r = rows.find(x => x.id === row.dataset.id); if (!r) return;
    Object.assign(state, { kg: +r.kg, age: +r.age, cm: +r.cm, sex: +r.sex ? 1 : 0, autoH: false });
    bodyChanged(true); stage.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
  }
});
loadLocal(); renderLog();
$('store').textContent = 'Measurements are saved in this browser only.';
// When hosted as a Claude artifact, measurements sync to the signed-in user's account.
(async () => {
  try {
    const [db, user] = await Promise.all([window.claude?.use?.('db'), window.claude?.use?.('user')]);
    const id = db && user ? await user.id() : null;
    if (!id) return;
    dbCol = db.collection('data/users/' + id);
    const timer = setTimeout(() => { $('store').textContent = 'Your account has not answered yet; showing what is in this browser.'; }, 10000);
    dbCol.onSnapshot((snap) => {
      if (!snap.metadata.fromCache) clearTimeout(timer);
      rows = snap.docs.map(d => ({ ...d.data(), id: d.id }));
      $('store').textContent = 'Measurements are saved to your account, visible only to you.';
      renderLog();
    }, () => { clearTimeout(timer); dbCol = null; $('store').textContent = 'Measurements are saved in this browser only.'; });
  } catch {}
})();

// ---------------- state kept across reloads ----------------
let snapTimer = 0;
function snap() { clearTimeout(snapTimer); snapTimer = setTimeout(() => { try { localStorage.setItem('fatio.state', JSON.stringify(state)); } catch {} }, 300); }
window.claude?.hot?.snapshot?.(() => ({ ...state }));
function restore(d) {
  if (!d || typeof d !== 'object') return;
  for (const k of Object.keys(state)) if (k in d && typeof d[k] === typeof state[k]) state[k] = d[k];
  state.kg = clamp(state.kg, 20, 1000); state.age = clamp(Math.round(state.age), 1, 90); state.cm = clamp(Math.round(state.cm), 60, 220);
  state.tone = clamp(state.tone | 0, 0, TONES.length - 1); state.sex = state.sex ? 1 : 0;
}
try { restore(JSON.parse(localStorage.getItem('fatio.state') || 'null')); } catch {}
if (window.claude?.hot?.ready) window.claude.hot.ready((d) => { restore(d); syncInputs(); bodyChanged(true); });
syncInputs(); renderUI(null);

// ---------------- render loop ----------------
function resize() {
  const cv = renderer.domElement, w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  if (geo) frame(false);
}
const stageRO = new ResizeObserver(resize); stageRO.observe(renderer.domElement);
camera.position.set(0, 1.0, 6); controls.target.set(0, 0.9, 0);
renderer.setAnimationLoop(() => {
  if (camAnim) {
    camAnim.t = Math.min(1, camAnim.t + (reduce ? 1 : 0.08));
    const e = 1 - (1 - camAnim.t) ** 3;
    camera.position.lerpVectors(camAnim.from, camAnim.to, e);
    controls.target.lerpVectors(camAnim.tf, camAnim.tt, e);
    if (camAnim.t >= 1) camAnim = null;
  }
  if (state.spin && !reduce) {
    const t = controls.target, v = camera.position.clone().sub(t);
    v.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.006); camera.position.copy(t).add(v);
  }
  controls.update();
  renderer.render(scene, camera);
  if (card.key) placeCard();
});

// ---------------- loading ----------------
loadModel('assets/model.json', (got, total) => {
  $('loadBar').style.width = (total ? got / total * 100 : Math.min(97, got / 27230)) + '%';
  $('loadTxt').textContent = `Loading the 3D body… ${(got / 1048576).toFixed(1)} MB`;
}).then((m) => {
  $('loadTxt').textContent = 'Building the mesh…';
  return new Promise(r => setTimeout(() => r(m), 30));
}).then((m) => {
  E = new BodyEngine(m);
  restN = new Float32Array(m.nv * 3); E.vertexNormals(m.base, restN);
  neckRing = E.ring(6.05, 0.09).filter(i => m.fields.neck[i] > 0.4 && m.fields.head[i] < 0.3);   // mid-neck, ~40 cm on an average man
  kneeY = E.jointCenter(m.base, 'l-knee')[1];
  SD = buildSubdivision(m.nv, [m.quads.body, m.quads.genital], [m.uv.body, m.uv.genital]);
  RD = SD.render;
  coarse = new Float32Array(m.nv * 3);
  fine = new Float32Array(SD.n * 3); fineN = new Float32Array(SD.n * 3);
  rPos = new Float32Array(RD.n * 3); rNor = new Float32Array(RD.n * 3);
  fineRest = new Float32Array(SD.n * 3); SD.apply(m.base, fineRest);
  const rRest = new Float32Array(RD.n * 3); SD.gather(fineRest, rRest, 3);
  {
    // landmarks for the procedural nipples and navel: rest position (subdivided) and texture coordinates
    const uvOf = (vid) => { const q = m.quads.body, u = m.uv.body; for (let f = 0; f < q.length; f++) if (q[f] === vid) return [u[f * 2], u[f * 2 + 1]]; return [0, 0]; };
    const restOf = (vid) => new THREE.Vector3(fineRest[vid * 3], fineRest[vid * 3 + 1], fineRest[vid * 3 + 2]);
    uNipL.value.copy(restOf(E.nipIdx[0])); uNipR.value.copy(restOf(E.nipIdx[1])); uNav.value.copy(restOf(E.navIdx));
    const a = uvOf(E.nipIdx[0]), b = uvOf(E.nipIdx[1]), c = uvOf(E.navIdx);
    uLmUV.value.set(a[0], a[1], b[0], b[1]); uNavUV.value.set(c[0], c[1]);
  }
  const cellC = new Float32Array(m.nv); for (let i = 0; i < m.nv; i++) cellC[i] = E.cellW[i];
  const cellF = new Float32Array(SD.n); SD.apply1(cellC, cellF);
  const cell = new Float32Array(RD.n); SD.gather(cellF, cell, 1);
  geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(rPos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('normal', new THREE.BufferAttribute(rNor, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(RD.uv, 2));
  geo.setAttribute('rest', new THREE.BufferAttribute(rRest, 3));
  geo.setAttribute('cell', new THREE.BufferAttribute(cell, 1));
  geo.setAttribute('fx', new THREE.BufferAttribute(new Float32Array(RD.n * 4).map((v, i) => (i % 4 === 2 ? 1 : 0)), 4));
  {
    // rest-frame normals: the skin relief is projected along the axes of the rest body, so it stays in the skin
    const fn = new Float32Array(SD.n * 3), rn = new Float32Array(RD.n * 3);
    SD.apply(restN, fn); SD.gather(fn, rn, 3);
    geo.setAttribute('rnor', new THREE.BufferAttribute(rn, 3));
    geo.setAttribute('skx', new THREE.BufferAttribute(new Float32Array(RD.n * 2), 2));
  }
  mesh = new THREE.Mesh(geo, skin);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  // hair, eyebrows, eyelashes and eyes (MakeHuman CC0 proxies), refitted to the shape on every update
  const pmat = { hairM: hairMats.short02, hairF: hairMats.ponytail01, brows: hairMats.brows, lashes: hairMats.lashes, eyes: eyeMat };
  for (const [k, p] of Object.entries(m.proxies)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p.nr * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2));
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(p.idx), 1));
    const me = new THREE.Mesh(g, pmat[k]);
    me.castShadow = k !== 'lashes'; me.receiveShadow = true; me.frustumCulled = false;
    proxies[k] = { p, geo: g, mesh: me, tmp: new Float32Array(p.n * 3) };
    scene.add(me);
  }
  ghostGeo = new THREE.BufferGeometry();
  ghostGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SD.n * 3), 3));
  ghost = new THREE.Mesh(ghostGeo, ghostMat); ghost.renderOrder = 10; ghost.frustumCulled = false; ghost.visible = false;
  scene.add(mesh, ghost);
  clothField(); rebuildIndex();
  apply(); buildColors(coarse, lastSolve.T); frame(true);
  loadTex('assets/textures/skin-detail.webp', false).then((t) => {
    t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; uDet.value = t;
  }).catch(() => {});
  fetch('assets/textures/textures.json').then(r => r.json()).then((j) => {
    manifest = j; refreshSkinTexture(); applyHairColors();
    loadTex(j.hair.short02.file).then(t => { readAlpha('hairM', t); hairMats.short02.map = t; hairMats.short02.visible = true; hairMats.short02.needsUpdate = true; });
    loadTex('assets/textures/hair-short-normal.webp', false).then(t => { hairMats.short02.normalMap = t; hairMats.short02.needsUpdate = true; });
    loadTex(j.hair.ponytail01.file).then(t => { readAlpha('hairF', t); hairMats.ponytail01.map = t; hairMats.ponytail01.visible = true; hairMats.ponytail01.needsUpdate = true; });
    loadTex(j.hair.brows.file).then(t => { hairMats.brows.map = t; hairMats.brows.visible = true; hairMats.brows.needsUpdate = true; });
    loadTex(j.hair.lashes.file).then(t => { hairMats.lashes.map = t; hairMats.lashes.visible = true; hairMats.lashes.needsUpdate = true; });
    loadTex('assets/textures/eye.webp').then(t => { eyeMat.map = t; eyeMat.needsUpdate = true; });
  }).catch((e) => console.warn('textures', e));
  camera.position.copy(camAnim.to); controls.target.copy(camAnim.tt); camAnim = null;
  $('load').remove();
  window.__fatio = { pickAt, card: () => card.key && { key: card.key, title: $('cardT').textContent, level: $('cardL').textContent, text: $('cardD').textContent, facts: $('cardF').textContent }, state, set(o) { Object.assign(state, o); bodyChanged(true); apply(); frame(true); if (camAnim) { camera.position.copy(camAnim.to); controls.target.copy(camAnim.tt); camAnim = null; } }, E, info: () => lastSolve, camera, controls, mesh };
}).catch((err) => {
  $('loadTxt').textContent = 'Could not load the 3D model: ' + err.message;
  console.error(err);
});
}
