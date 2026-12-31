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
  else if (E.navIdx >= 0 && !back && Math.hypot(x - b[E.navIdx * 3], y - b[E.navIdx * 3 + 1], b[i * 3 + 2] - b[E.navIdx * 3 + 2]) < 0.28) key = 'navel';
  else {
    const c = F.chest[i] + F.breast[i], a = F.abdomen[i], p = F.pelvis[i];
    if (F.breast[i] > 0.4 && !back) key = sex === 0 && adult ? 'breast' : 'chest';
    else if (c >= a && c >= p) key = back ? 'upperBack' : side ? 'flank' : 'chest';
    // the front of the abdomen: the belly itself, and below the navel the lower abdomen, the part that hangs as the
    // pannus (apron) in severe obesity
    else if (a >= p) key = back ? 'lowerBack' : side ? 'flank' : (E.navIdx >= 0 && y < b[E.navIdx * 3 + 1] - 0.3 ? 'lowerAbdomen' : 'belly');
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
const cm1 = (x) => `${fmt(x, 1)} cm`;

// Weight level from the adult-equivalent BMI (children: BMI scaled to the IOTF adult cut-offs):
// 0 thin (< 18.5) · 1 healthy · 2 overweight (25) · 3 obesity (30) · 4 severe obesity (40) · 5 super obesity (50)
// · 6 beyond 60, where the body is shaped mostly by folds, lymphoedema and gravity.
export function weightLevel(bmiEq) {
  return bmiEq < 18.5 ? 0 : bmiEq < 25 ? 1 : bmiEq < 30 ? 2 : bmiEq < 40 ? 3 : bmiEq < 50 ? 4 : bmiEq < 60 ? 5 : 6;
}
export const LEVEL_NAMES = ['thin', 'healthy weight', 'overweight', 'obesity', 'severe obesity', 'super obesity', 'extreme obesity'];

// Each part: name, base(c) = what it is, lv(c) = 7 sentences, one per weight level (live numbers inside),
// facts(c) = rows with live values. c: { sex, age, kid, kg, cm, bf, bmi, bmiEq, lvl, kgOver, fatCm, waist, hip, neck, healthyKg, penis }
const fat = (c) => L('Fat under the skin here', `≈ ${cm1(c.fatCm)}`);
export const PARTS = {
  belly: { name: 'Belly',
    base: (c) => c.kid ? 'Belly fat sits under the skin and, deeper, around the organs (visceral fat).' : 'Under the skin lies subcutaneous fat; deeper, around the organs, visceral fat, the kind most tied to type 2 diabetes and heart disease.',
    lv: (c) => [
      'There is little fat here: the abdominal muscles and ribs show through the skin.',
      'The fat layer here is thin and the waist is narrower than the chest.',
      `The belly starts to round out: the waist is ${fmt(c.waist)} cm${c.kid ? '' : `, ${c.sex ? 'men' : 'women'} are at increased risk above ${c.sex ? 94 : 80} cm`}.`,
      `The belly now projects past the chest. Waist-to-height is ${fmt(c.waist / c.cm, 2)}; above 0.5 means risk at any age.`,
      'Visceral fat rises sharply at this level and pushes the diaphragm up: breathing gets shorter, and reflux and fatty liver become common.',
      'The belly is a large, tight dome that carries the body forward; the back arches to balance it and lying flat makes breathing hard.',
      'The belly is wider than the hips and hangs in tiers. Its weight pulls on the lower back and limits how far the person can walk.',
    ],
    facts: (c) => [fat(c), L('Waist on the model', `${fmt(c.waist)} cm`), L('Waist ÷ height', fmt(c.waist / c.cm, 2))] },
  lowerAbdomen: { name: 'Lower abdomen',
    base: (c) => `The part of the abdomen between the navel and the ${c.kid ? 'pelvis' : 'pubis'}. In obesity its fat and skin are the first to sag, forming a hanging fold called the pannus (abdominal apron).`,
    lv: (c) => { const pb = c.kid ? 'pelvis' : 'pubis'; return [
      'The lower abdomen is flat; the hip bones may show at its sides.',
      'A thin layer of fat; the lower abdomen is flat or gently rounded.',
      'Fat gathers below the navel first, as a soft lower belly.',
      `The lower belly rounds out and starts to rest on the ${pb}.`,
      `The lower belly folds over the ${pb} (an early pannus): a deep crease forms underneath that stays warm and damp, where rashes (intertrigo) start.`,
      `The pannus hangs over the ${pb} towards the thighs. It can chafe when walking, and the skin under it needs daily care.`,
      'The pannus hangs down to the thighs or knees and can weigh tens of kilos. It is often removed surgically (panniculectomy) once weight comes down.',
    ]; },
    facts: (c) => [fat(c), L('Waist on the model', `${fmt(c.waist)} cm`)] },
  navel: { name: 'Navel',
    base: (c) => 'The navel (umbilicus) is the scar left by the umbilical cord. Behind it the abdominal wall has a small weak spot, the umbilical ring.'
      + (c.age < 6 ? ' In small children a little umbilical hernia is common and usually closes by itself by age 4–5.' : ''),
    lv: (c) => [
      'The navel is a shallow dimple in a flat abdominal wall.',
      `A small, shallow navel; about ${cm1(c.fatCm)} of fat lies under the skin around it.`,
      'Fat builds up round the navel, which sinks into a deeper hollow.',
      `The navel sits at the bottom of a funnel of fat (about ${cm1(c.fatCm)} deep here) and often turns into a vertical slit as the belly widens.`,
      'A deep navel traps moisture and skin debris, so inflammation and fungal rashes there become more common. Stretch marks often radiate round it.',
      'Pressure inside the abdomen stretches the umbilical ring. Umbilical hernias are common at this level and can push the navel outwards ("outie").',
      'The navel is carried low on the hanging apron. A bulging navel may be a hernia holding fat or bowel; one that turns hard, painful or dark needs urgent care.',
    ],
    facts: (c) => [fat(c)] },
  flank: { name: 'Flank',
    base: () => 'The sides of the waist (love handles), part of the waist circumference the WHO uses to grade risk.',
    lv: (c) => [
      'The waist curves in sharply above the hip bones.',
      'A little fat sits over the hip bones; the waist still curves in.',
      'Love handles appear over the hip bones and above a belt or waistband.',
      `The sides fill out and the waist (${fmt(c.waist)} cm) is no longer narrower than the hips.`,
      'The flanks form rolls that overhang the hips at the side.',
      'Flank rolls hang over the hips and merge with the back rolls.',
      'The flank rolls hang down the sides of the thighs; the trunk is wider than it is deep.',
    ],
    facts: (c) => [fat(c), L('Waist on the model', `${fmt(c.waist)} cm`)] },
  lowerBack: { name: 'Lower back',
    base: () => 'The lumbar spine carries the weight of everything in front of it.',
    lv: (c) => [
      'The spine and back muscles show under the skin.',
      'A thin, even fat layer covers the back muscles.',
      'A soft layer of fat appears above the hips at the back.',
      'Fat gathers above the buttocks and the lumbar curve deepens to balance the belly; low back pain becomes more common.',
      'A roll forms across the lower back above the buttocks.',
      'Two or more rolls cross the lower back; the lumbar spine carries a heavy front load.',
      `With ${fmt(c.kgOver)} kg above a healthy weight, standing and walking load the lumbar discs heavily; most people at this level need support to move.`,
    ],
    facts: (c) => [fat(c)] },
  upperBack: { name: 'Upper back',
    base: () => 'Over the shoulder blades the fat layer stays fairly thin.',
    lv: () => [
      'The shoulder blades and ribs show clearly.',
      'The shoulder blades are visible under a thin layer.',
      'The shoulder blades start to soften under the fat.',
      'A fold forms under each shoulder blade; a bra strap or tight shirt sinks in.',
      'Rolls form below the shoulder blades and at the bra line.',
      'Thick rolls run across the back below the shoulder blades.',
      'The back is covered in deep transverse rolls; lying flat can make breathing harder.',
    ],
    facts: (c) => [fat(c)] },
  chest: { name: 'Chest',
    base: (c) => c.sex === 1 ? 'The pectoral area. In heavy boys and men, fat here can look like breasts (pseudo-gynaecomastia): it is fat, not gland tissue.' : 'The front of the chest, above the breasts.',
    lv: (c) => [
      'Ribs and the sternum show through the skin.',
      'The chest muscles give the shape; little fat covers them.',
      'A soft layer softens the chest muscles.',
      c.sex === 1 ? 'Fat pads form under the nipples and the chest begins to look like small breasts.' : 'Fat fills the upper chest and the area under the arms.',
      c.sex === 1 ? 'The chest fat hangs as breast-like lobes with a crease underneath.' : 'Fat fills the chest wall and forms folds under the arms.',
      'The chest lobes hang onto the upper belly; the skin crease beneath them stays moist.',
      'The chest fat rests on the belly. Its weight on the rib cage makes breathing shallow when lying down (obesity hypoventilation).',
    ],
    facts: (c) => [fat(c)] },
  breast: { name: 'Breast',
    base: () => 'Breasts are mostly fat around the milk glands, so their size follows body weight.',
    lv: (c) => [
      'Breasts are small: little fat surrounds the glands.',
      'Breast size here is mostly the gland and a moderate fat pad.',
      'The breasts grow with the extra fat; bra size usually goes up.',
      'The breasts are larger and heavier and start to hang as the ligaments stretch.',
      'The breasts hang onto the upper belly; neck and shoulder pain from their weight is common.',
      'Very large, heavy breasts; the crease beneath them easily gets irritated.',
      'The breasts rest on the belly and can weigh several kilos each.',
    ],
    facts: (c) => [fat(c)] },
  buttocks: { name: 'Buttocks',
    base: () => 'The gluteal muscles are the largest in the body. Fat here and on the thighs (the “pear” pattern) carries less risk than belly fat.',
    lv: (c) => [
      'The buttocks are flat: the hip bones and tailbone press when sitting.',
      'The shape comes mostly from the gluteal muscles.',
      'The buttocks round out and widen.',
      `The buttocks are fuller and wider; hip ${fmt(c.hip)} cm.`,
      'The buttocks hang slightly and a deep fold forms underneath.',
      'The buttocks hang and spread; sitting on a standard chair becomes difficult.',
      'The buttock fat hangs to the back of the thighs; skin in the folds needs daily care to avoid infection.',
    ],
    facts: (c) => [fat(c), L('Hip on the model', `${fmt(c.hip)} cm`)] },
  hip: { name: 'Hip',
    base: () => 'The widest part of the pelvis. Waist compared with hip shows where fat is stored.',
    lv: (c) => [
      'The hip bones are prominent at the sides.',
      `Hip ${fmt(c.hip)} cm, waist ÷ hip ${fmt(c.waist / c.hip, 2)}.`,
      `The hips widen to ${fmt(c.hip)} cm.`,
      `Hip ${fmt(c.hip)} cm. A waist-to-hip ratio of ${fmt(c.waist / c.hip, 2)} ${c.waist / c.hip > (c.sex ? 0.9 : 0.85) ? 'is above' : 'is below'} the WHO risk cut-off (${c.sex ? '0.90' : '0.85'}).`,
      'Fat at the hips forms a roll that overhangs the thighs at the side.',
      'The hip rolls hang down the sides of the thighs.',
      'The hips are wider than a standard doorway at the extreme; hip joints are loaded far beyond their design.',
    ],
    facts: (c) => [L('Hip on the model', `${fmt(c.hip)} cm`), L('Waist ÷ hip', fmt(c.waist / c.hip, 2))] },
  pelvis: { name: 'Pelvis and hips',
    base: () => 'The pelvis is the ring of bone that carries the trunk and joins it to the legs.',
    lv: (c) => [
      'The hip bones show at the front and sides.',
      `Fat around the pelvis is modest; hip ${fmt(c.hip)} cm.`,
      'Fat around the pelvis rounds the hips and lower belly.',
      `The hips and lower belly fill out (hip ${fmt(c.hip)} cm).`,
      'The lower belly starts to hang over the pelvis.',
      'The lower belly hangs over the pelvis; the skin creases at the top of the thighs stay moist.',
      'Heavy folds hang over the pelvis and the tops of the thighs.',
    ],
    facts: (c) => [L('Hip on the model', `${fmt(c.hip)} cm`), fat(c)] },
  mons: { name: 'Pubic mound',
    base: () => 'The fat pad over the pubic bone (mons pubis).',
    lv: (c) => [
      'The pad is thin and the pubic bone is easy to feel.',
      'A pad of about 1–2 cm cushions the pubic bone.',
      `The pad thickens (≈ ${cm1(c.fatCm)}).`,
      `The pad is about ${cm1(c.fatCm)} thick and starts to hide the genitals from above.`,
      'The pad is thick and the lower belly folds down over it.',
      'The pad and the pannus can cover the genitals completely.',
      'The pad and pannus hang well below the genitals, which become hard to keep clean.',
    ],
    facts: (c) => [L('Fat pad here', `≈ ${cm1(c.fatCm)}`)] },
  groin: { name: 'Groin',
    base: () => 'The crease between thigh and trunk.',
    lv: () => [
      'The groin crease is shallow and the tendons show.',
      'A shallow crease separates thigh from trunk.',
      'The crease deepens as the thighs and lower belly fill out.',
      'The crease is deep; skin rubbing here can chafe in heat.',
      'The skin in the crease stays moist and can get red and sore (intertrigo); dark, velvety skin (acanthosis) is common.',
      'Deep, moist folds; fungal infections are frequent without daily care.',
      'The crease is buried under the pannus and thigh fat.',
    ],
    facts: (c) => [fat(c)] },
  vulva: { name: 'Vulva',
    base: () => 'The external female genitals. The outer lips (labia majora) are folds of skin and fat.',
    lv: () => [
      'The outer lips are flat with little fat.',
      'The outer lips have a moderate fat pad.',
      'The outer lips become fuller with weight.',
      'The outer lips and pubic pad are fuller and partly cover the inner lips.',
      'The pubic pad and lower belly start to cover the vulva from above.',
      'The vulva is largely covered by the pubic pad and pannus.',
      'The vulva lies under heavy folds; hygiene needs help at this level.',
    ],
    facts: () => [] },
  penis: { name: 'Penis',
    base: () => 'Average flaccid length is about 9 cm and girth about 9.3 cm (Veale et al., 2015).',
    lv: (c) => {
      const v = c.penis ? `About ${cm1(c.penis.visibleCm)} shows on the model.` : '';
      return [
        `Length does not change with weight. ${v}`,
        `${v} Length does not change with weight; how much shows depends on the pubic fat pad.`,
        `${v} A thicker pubic pad hides the base of the shaft.`,
        `${v} Each centimetre of pubic fat hides about a centimetre of shaft; it is not shrinking.`,
        `${v} A thick pubic pad buries much of the shaft (buried penis).`,
        `${v} The shaft is mostly buried in the pubic pad; urine can wet the skin around it.`,
        'The penis is buried under the pubic pad and pannus. Surgery or weight loss can release it.',
      ];
    },
    facts: (c) => c.penis ? [L('Visible length on the model', `≈ ${cm1(c.penis.visibleCm)}`), L('Pubic fat pad', `≈ ${cm1(c.penis.padCm)}`)] : [] },
  scrotum: { name: 'Scrotum',
    base: () => 'It holds the testes outside the body, about 2–3 °C cooler, as sperm production needs.',
    lv: () => [
      'Weight does not change the testes; the left one usually hangs a little lower.',
      'Weight does not change the testes; the left one usually hangs a little lower.',
      'The thighs start to touch it as they fill out.',
      'Thigh fat warms the scrotum; in obesity, sperm counts tend to be lower.',
      'The thighs and pubic pad partly engulf the scrotum.',
      'The scrotum is mostly hidden between the thighs and under the pannus.',
      'It lies buried under folds; swelling from lymphoedema can occur.',
    ],
    facts: () => [] },
  pubicHair: { name: 'Pubic hair',
    base: () => 'It grows from puberty under the influence of androgens.',
    lv: (c) => Array(7).fill(c.age >= 45 ? 'It greys later and less than scalp hair: white strands mix with pigmented ones.' : 'Weight does not change it, but the fat pad spreads it over a wider area.'),
    facts: () => [] },
  thigh: { name: 'Thigh',
    base: () => 'Thighs hold a large share of body fat, especially in women; thigh fat carries less metabolic risk than belly fat.',
    lv: (c) => [
      'The thigh muscles show and there is a gap between the thighs.',
      'The thigh shape comes mostly from the quadriceps.',
      'The thighs fill out and start to touch at the top.',
      'The thighs touch along much of their length; cellulite shows on the outside and back.',
      'The thighs press together and push the feet apart; knock knees are common.',
      'Fat on the thighs hangs in lobes, especially on the inside above the knee.',
      'The thighs become columns of fat and lymph fluid; walking needs the legs swung outward.',
    ],
    facts: (c) => [fat(c)] },
  backThigh: { name: 'Back of the thigh',
    base: () => 'Fat here is tethered to the muscle by fibrous bands, which is where cellulite dimples show first.',
    lv: () => [
      'The hamstring muscles show.',
      'A thin layer covers the hamstrings.',
      'Dimples (cellulite) appear, especially in women.',
      'Cellulite is clear and the fold under the buttocks deepens.',
      'The back of the thigh forms lobes below the buttock fold.',
      'Heavy lobes hang to the back of the knee.',
      'Lobes of fat and lymph fluid hang down the back of the leg.',
    ],
    facts: (c) => [fat(c)] },
  innerThigh: { name: 'Inner thigh',
    base: () => 'The inner thighs touch as weight rises, and friction can chafe the skin.',
    lv: () => [
      'There is a gap between the thighs.',
      'The thighs may just touch at the top.',
      'The inner thighs touch at the top and rub when walking.',
      'The inner thighs rub along their length; chafing in heat is common.',
      'A fat pad forms on the inner knee; the knees push together (knock knees).',
      'The inner thighs hang in folds and the inner-knee pad is large.',
      'Massive inner-thigh lobes can hang below the knees (massive localized lymphoedema).',
    ],
    facts: (c) => [fat(c)] },
  knee: { name: 'Knee',
    base: () => 'Walking loads the knee with roughly 2.5–3 times body weight on every step.',
    lv: (c) => {
      const load = `about ${fmt(c.kg * 2.6)} kg per step at ${fmt(c.kg)} kg`;
      return [
        `Load is ${load}; the main risk at this weight is weak muscle, not load.`,
        `Load is ${load}.`,
        `Load is ${load}; each kilo lost takes about 4 kg off it (Messier et al., 2005).`,
        `Load is ${load}, ${fmt(c.kgOver * 2.6)} kg more than at a healthy weight; knee osteoarthritis risk is several times higher.`,
        `Load is ${load}. ${c.kid ? 'In growing children this load can bend the growth plates (knock knees, Blount disease).' : 'Knee replacement is common and harder to perform at this level.'}`,
        `Load is ${load}; a fat pad over the inner knee and knock knees are typical.`,
        'At this weight the knees cannot carry the body for long; most people at this level cannot walk unaided.',
      ];
    },
    facts: (c) => [L('Knee load per step', `≈ ${fmt(c.kg * 2.6)} kg`), L('Extra over healthy weight', c.kgOver > 0 ? `≈ ${fmt(c.kgOver * 2.6)} kg` : 'none')] },
  lowerLeg: { name: 'Lower leg',
    base: () => 'The calf muscles pump blood back to the heart with every step.',
    lv: () => [
      'The shin bone and calf muscle show clearly.',
      'The calf has a clear shape and a slim ankle.',
      'The calf fills out; ankles may swell at the end of the day.',
      'The ankle loses its shape; swelling after standing is common.',
      'Lymph starts to pool: the leg becomes column-shaped and the skin thickens.',
      'Lymphoedema: a cuff of fat and fluid hangs over the ankle and the skin darkens (stasis).',
      'The lower legs become very large and firm with lymphoedema; skin ulcers and infections (cellulitis) are a constant risk.',
    ],
    facts: (c) => [fat(c)] },
  foot: { name: 'Foot and ankle',
    base: () => 'The feet carry the whole body; each step loads them with about 1.2 times body weight.',
    lv: (c) => {
      const t = `About ${fmt(c.kg * 1.2)} kg per step.`;
      return [t, t, `${t} The arches start to flatten under the extra load.`, `${t} Flat feet and heel pain (plantar fasciitis) become common.`,
        `${t} The ankles swell and the feet spread; shoes need to be wider.`, `${t} Fat and fluid cover the ankle; reaching the feet to wash or check them is hard.`,
        `${t} The feet are dwarfed by the legs; standing is possible only briefly.`];
    },
    facts: (c) => [L('Peak load per step', `≈ ${fmt(c.kg * 1.2)} kg`)] },
  upperArm: { name: 'Upper arm',
    base: () => 'The back of the upper arm holds a fat pad that hangs loose in severe obesity.',
    lv: () => [
      'The biceps and triceps show and the arm is narrow.',
      'A thin layer covers the arm muscles.',
      'The back of the arm softens and wobbles when the arm moves.',
      'A fat pad hangs from the back of the arm when it is raised.',
      'The arm pad hangs even with the arm at rest; the arms no longer touch the sides.',
      'The upper arm forms a hanging lobe; the arms rest on the trunk rolls.',
      'The arm lobes are so large that the arms rest far from the body; lymphoedema can affect them too.',
    ],
    facts: (c) => [fat(c)] },
  forearm: { name: 'Forearm',
    base: () => 'Forearms gain less fat than upper arms.',
    lv: () => [
      'The tendons and veins show.',
      'The forearm muscles give the shape.',
      'The forearm rounds out slightly.',
      'The forearm rounds out and the wrist crease deepens.',
      'A deep fold forms at the wrist and elbow.',
      'Deep ring-shaped folds at the wrist and elbow.',
      'The forearm is engulfed in fat and folds; the hand looks small next to it.',
    ],
    facts: (c) => [fat(c)] },
  hand: { name: 'Hand',
    base: () => 'Hands store little fat, so they change much less than the trunk.',
    lv: () => [
      'The knuckles and tendons show.',
      'The knuckles and veins are visible.',
      'The fingers fill out a little; rings get tighter.',
      'The backs of the hands are padded and the knuckles dimple.',
      'The fingers are thick and the knuckles sink in.',
      'The hands are padded but still small next to the arms.',
      'The hands look tiny next to the arms; reaching around the body is very limited.',
    ],
    facts: () => [] },
  neck: { name: 'Neck',
    base: (c) => c.kid ? 'Fat on the neck and under the jaw can narrow the airway during sleep.' : 'Fat on the neck narrows the airway during sleep; a neck over 40 cm is a screening sign for sleep apnoea (STOP-Bang).',
    lv: (c) => [
      `The neck is slim (${fmt(c.neck)} cm) and the windpipe shows.`,
      `The neck measures ${fmt(c.neck)} cm.`,
      `The neck thickens to ${fmt(c.neck)} cm and a soft double chin starts.`,
      `The neck measures ${fmt(c.neck)} cm${c.neck > 40 && !c.kid ? ', above the 40 cm sleep-apnoea screening mark' : ''}; the double chin is clear.`,
      `The neck (${fmt(c.neck)} cm) shortens under fat; snoring and sleep apnoea are likely.${c.kid ? ' Dark, velvety skin on the back of the neck (acanthosis nigricans) signals insulin resistance.' : ''}`,
      'The neck almost disappears under the chins and a roll at the back; sleep apnoea is very likely.',
      'The head appears to sit directly on the shoulders; breathing at night usually needs machine support (CPAP).',
    ],
    facts: (c) => [L('Neck on the model', `${fmt(c.neck)} cm`)] },
  face: { name: 'Face',
    base: (c) => c.age < 12 ? 'Children’s cheek fat pads are relatively large, so their faces look round early.' : 'Cheeks and jaw fill out early as weight rises.',
    lv: () => [
      'The cheekbones and temples look hollow.',
      'The cheekbones and jawline are defined.',
      'The cheeks fill out and the jawline softens.',
      'The face is round and a double chin forms.',
      'Full cheeks make the eyes look smaller; two chins are common.',
      'The face is very round and merges with the neck through several chins.',
      'The face is engulfed in fat; the features look small in the middle of it.',
    ],
    facts: () => [] },
  head: { name: 'Head', base: () => 'The skull does not change with weight, and the scalp has only a thin layer of fat.',
    lv: () => Array(7).fill('The head looks smaller as the body around it grows.'), facts: () => [] },
  hair: { name: 'Hair', base: () => 'Scalp hair does not change with weight.',
    lv: (c) => Array(7).fill(c.age >= 35 ? 'It greys with age, usually from the late thirties.' : 'Severe illness or crash dieting can make it fall out for a few months.'), facts: () => [] },
  eyes: { name: 'Eyes', base: () => 'The eyes do not change with weight.',
    lv: () => ['Thin cheeks can make the eyes look sunken.', 'The eyes are framed by the cheekbones.', 'Fuller cheeks start to frame the eyes.',
      'Fuller cheeks and eyelids make the eyes look smaller.', 'The cheeks push up under the eyes, which look small.', 'The eyes look small in a very round face.', 'The eyes look tiny in the surrounding fat.'], facts: () => [] },
};
