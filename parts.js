// Body-part cards: which region a clicked point belongs to, and a short plain-language note about it.
// Works at every age. Under 18 (and whenever underwear is on) the pelvic region is described only as
// "Pelvis and hips", without genital anatomy.

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const fmt = (x, d = 0) => Number(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

// region of coarse vertex i (rest coordinates in dm, rest normal n)
export function classifyPart(E, i, restN, { covered, adult, sex, kneeY }) {
  const F = E.m.fields, b = E.m.base;
  const x = b[i * 3], y = b[i * 3 + 1], ax = Math.abs(x);
  const nx = restN[i * 3], nz = restN[i * 3 + 2];
  const back = nz < -0.3, side = Math.abs(nx) > 0.72 && !back;
  let key;
  if (F.hand[i] > 0.5) key = 'hand';
  else if (F.foot[i] > 0.5) key = 'foot';
  else if (F.forearm[i] > 0.5) key = 'forearm';
  else if (F.upperarm[i] > 0.5) key = 'upperArm';
  else if (F.head[i] > 0.5 || (F.head[i] > F.neck[i] && F.head[i] > F.chest[i])) key = nz > 0.25 && y < 6.95 ? 'face' : 'head';
  else if (F.neck[i] > 0.3 && F.neck[i] >= 0.6 * F.chest[i] && y > 5.7) key = 'neck';
  else if (F.shin[i] > 0.5) key = y > kneeY - 0.55 ? 'knee' : 'lowerLeg';
  else if (F.thigh[i] > 0.5) key = y < kneeY + 0.55 ? 'knee' : nx * Math.sign(x || 1) < -0.35 ? 'innerThigh' : back ? 'backThigh' : 'thigh';
  else {
    const c = F.chest[i] + F.breast[i], a = F.abdomen[i], p = F.pelvis[i];
    if (F.breast[i] > 0.4 && !back) key = sex === 0 && adult ? 'breast' : 'chest';
    else if (c >= a && c >= p) key = back ? 'upperBack' : side ? 'flank' : 'chest';
    else if (a >= p) key = back ? 'lowerBack' : side ? 'flank' : 'abdomen';
    else if (back) key = 'buttocks';
    else if (side || ax > 0.95) key = 'hip';
    else if (y > 0.0) key = 'mons';
    else key = sex === 0 && ax < 0.3 ? 'vulva' : 'groin';
  }
  if (covered || !adult) {
    if (key === 'mons' || key === 'groin' || key === 'vulva') key = 'pelvis';
  }
  return key;
}

// Estimated subcutaneous fat at a point (cm): a body-fat-driven baseline scaled by the regional coefficient,
// plus the explicit fat layer the model adds in obesity. Ultrasound puts abdominal subcutaneous fat at about
// 1.5–2.5 cm in normal-weight men and 5–10 cm or more in severe obesity; this estimate is in that range.
export function fatAt(E, i, s, sex) {
  const uC = 1 - (s.grown ?? 1);
  const phi = (sex ? E.phiM[i] : E.phiF[i]) * (1 - uC) + E.phiC[i] * uC;
  const base = Math.max(0.15, phi * (0.12 * s.bf - 0.8)) * (s.sz || 1);   // smaller bodies, thinner layers
  const layer = Math.max(0, s.T) * (s.sz || 1) * phi * s.k * 100;
  return base + layer;
}

const L = (label, value) => ({ label, value });

// ctx: { sex, age, kg, cm, bf, bmi, fatCm, waist, hip, neck, healthyKg, penis }
export const PARTS = {
  abdomen: { name: 'Abdomen', text: (c) => c.age < 18
      ? 'Belly fat sits under the skin and, deeper, around the organs (visceral fat). In children, the waist-to-height ratio is the simplest sign of excess belly fat: above 0.5 means risk.'
      : 'Under the skin lies subcutaneous fat; deeper, around the organs, lies visceral fat. Visceral fat is the kind most closely tied to type 2 diabetes and heart disease.',
    facts: (c) => [L('Fat under the skin here', `≈ ${fmt(c.fatCm, 1)} cm`), L('Waist on the model', `${fmt(c.waist)} cm`), L('Waist ÷ height', fmt(c.waist / c.cm, 2))] },
  flank: { name: 'Flank', text: () => 'The sides of the waist, often called love handles. Fat here is part of the waist circumference, the measure the WHO uses to grade risk.',
    facts: (c) => [L('Fat under the skin here', `≈ ${fmt(c.fatCm, 1)} cm`), L('Waist on the model', `${fmt(c.waist)} cm`)] },
  lowerBack: { name: 'Lower back', text: () => 'At high weights fat on the lower back forms rolls. The lumbar spine carries the extra load in front of it, so low back pain is common.',
    facts: (c) => [L('Fat under the skin here', `≈ ${fmt(c.fatCm, 1)} cm`)] },
  upperBack: { name: 'Upper back', text: () => 'Over the shoulder blades the fat layer stays fairly thin; in severe obesity it gathers into rolls below them.',
    facts: (c) => [L('Fat under the skin here', `≈ ${fmt(c.fatCm, 1)} cm`)] },
  chest: { name: 'Chest', text: (c) => c.sex === 1
      ? 'The pectoral area. In boys and men with excess weight, fat here can look like breasts (pseudo-gynaecomastia): it is fat, not gland tissue.'
      : 'The front of the chest. With excess weight, fat gathers here as on the rest of the trunk.',
    facts: (c) => [L('Fat under the skin here', `≈ ${fmt(c.fatCm, 1)} cm`)] },
  breast: { name: 'Breast', text: () => 'Breasts are mostly fat around the milk glands, so their size follows body weight. With age and weight they hang lower as the supporting ligaments stretch.',
    facts: (c) => [L('Fat under the skin here', `≈ ${fmt(c.fatCm, 1)} cm`)] },
  buttocks: { name: 'Buttocks', text: () => 'The gluteal muscles are the largest in the body. Fat stored here and on the thighs (the “pear” pattern) carries less metabolic risk than belly fat.',
    facts: (c) => [L('Fat under the skin here', `≈ ${fmt(c.fatCm, 1)} cm`), L('Hip on the model', `${fmt(c.hip)} cm`)] },
  hip: { name: 'Hip', text: () => 'The widest part of the pelvis. Comparing waist with hip shows where fat is stored: around the belly or on the hips and thighs.',
    facts: (c) => [L('Hip on the model', `${fmt(c.hip)} cm`), L('Waist ÷ hip', fmt(c.waist / c.hip, 2))] },
  pelvis: { name: 'Pelvis and hips', text: () => 'The pelvis is the ring of bone that carries the trunk and joins it to the legs. Fat around it shapes the hips and the lower belly.',
    facts: (c) => [L('Hip on the model', `${fmt(c.hip)} cm`), L('Fat under the skin here', `≈ ${fmt(c.fatCm, 1)} cm`)] },
  mons: { name: 'Pubic mound', text: () => 'The fat pad over the pubic bone (mons pubis). It thickens with weight, and in severe obesity it can hang down over the genitals.',
    facts: (c) => [L('Fat pad here', `≈ ${fmt(c.fatCm, 1)} cm`)] },
  groin: { name: 'Groin', text: () => 'The crease between thigh and trunk. In heavier bodies the skin here rubs and stays moist, which can irritate it (intertrigo).',
    facts: (c) => [L('Fat under the skin here', `≈ ${fmt(c.fatCm, 1)} cm`)] },
  vulva: { name: 'Vulva', text: () => 'The external female genitals. The outer lips (labia majora) are folds of skin and fat, so they become fuller with weight.',
    facts: () => [] },
  penis: { name: 'Penis', text: () => 'Average flaccid length is about 9 cm and girth about 9.3 cm (Veale et al., 2015). A thick fat pad over the pubic bone can hide part of the shaft, which is called buried penis.',
    facts: (c) => c.penis ? [L('Visible length on the model', `≈ ${fmt(c.penis.visibleCm, 1)} cm`), L('Pubic fat pad', `≈ ${fmt(c.penis.padCm, 1)} cm`)] : [] },
  scrotum: { name: 'Scrotum', text: () => 'It holds the testes outside the body, where they stay about 2–3 °C cooler, as sperm production needs. The left testis usually hangs a little lower.',
    facts: () => [] },
  pubicHair: { name: 'Pubic hair', text: () => 'It grows from puberty under the influence of androgens, and greys later than the hair on the head.',
    facts: () => [] },
  thigh: { name: 'Thigh', text: () => 'Thighs hold a large share of body fat, especially in women. Thigh fat is linked to lower metabolic risk than belly fat.',
    facts: (c) => [L('Fat under the skin here', `≈ ${fmt(c.fatCm, 1)} cm`)] },
  backThigh: { name: 'Back of the thigh', text: () => 'Fat here is tethered to the muscle by fibrous bands, which is where cellulite dimples show first.',
    facts: (c) => [L('Fat under the skin here', `≈ ${fmt(c.fatCm, 1)} cm`)] },
  innerThigh: { name: 'Inner thigh', text: () => 'The inner thighs start to touch as weight rises, and friction can chafe the skin. In severe obesity a fat pad hangs over the inner knee.',
    facts: (c) => [L('Fat under the skin here', `≈ ${fmt(c.fatCm, 1)} cm`)] },
  knee: { name: 'Knee', text: () => 'Each extra kilo of body weight puts about 4 kg more on the knee with every step (Messier et al., 2005), which is why excess weight speeds up knee osteoarthritis.',
    facts: (c) => c.kg > c.healthyKg ? [L('Extra knee load per step', `≈ ${fmt((c.kg - c.healthyKg) * 4)} kg`)] : [L('Extra knee load per step', 'none')] },
  lowerLeg: { name: 'Lower leg', text: () => 'The calf muscles pump blood back to the heart. In severe obesity lymph can pool here (lymphoedema), making the leg column-shaped and the skin thick.',
    facts: (c) => [L('Fat under the skin here', `≈ ${fmt(c.fatCm, 1)} cm`)] },
  foot: { name: 'Foot and ankle', text: () => 'The feet carry the whole body. When walking, each step loads them with about 1.2 times body weight; flat feet and heel pain become common with obesity.',
    facts: (c) => [L('Peak load per step', `≈ ${fmt(c.kg * 1.2)} kg`)] },
  upperArm: { name: 'Upper arm', text: () => 'The back of the upper arm holds a fat pad that hangs loose in severe obesity. Thick arm and trunk fat push the arms away from the body.',
    facts: (c) => [L('Fat under the skin here', `≈ ${fmt(c.fatCm, 1)} cm`)] },
  forearm: { name: 'Forearm', text: () => 'Forearms gain less fat than upper arms. In severe obesity a deep fold forms at the wrist.',
    facts: (c) => [L('Fat under the skin here', `≈ ${fmt(c.fatCm, 1)} cm`)] },
  hand: { name: 'Hand', text: () => 'Hands store little fat, so they change much less than the trunk as weight goes up or down.',
    facts: () => [] },
  neck: { name: 'Neck', text: (c) => c.age < 18
      ? 'Fat on the neck and under the jaw can narrow the airway during sleep. Dark, velvety skin on the back of the neck (acanthosis nigricans) is a sign of insulin resistance in heavy children.'
      : 'Fat on the neck and under the jaw narrows the airway during sleep. A neck over 40 cm is one of the screening signs for sleep apnoea (STOP-Bang).',
    facts: (c) => [L('Neck on the model', `${fmt(c.neck)} cm`)] },
  face: { name: 'Face', text: (c) => c.age < 12
      ? 'Children’s faces look round early: the cheek fat pads are relatively large in childhood, and the double chin forms where fat gathers under the jaw.'
      : 'Cheeks and jaw fill out early as weight rises; the double chin forms where fat gathers under the jaw.',
    facts: () => [] },
  head: { name: 'Head', text: () => 'The skull does not change with weight, and the scalp has only a thin layer of fat.',
    facts: () => [] },
  hair: { name: 'Hair', text: () => 'Scalp hair does not change with weight. It greys with age, starting from about the late thirties.',
    facts: () => [] },
  eyes: { name: 'Eyes', text: () => 'The eyes themselves do not change with weight, but fuller cheeks and eyelids can make them look smaller.',
    facts: () => [] },
};
