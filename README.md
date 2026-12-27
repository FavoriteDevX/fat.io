# fat.io

A scientific simulator that lets you see, and change, the weight of a realistic 3D human body.

Drag a slider from **20 kg to 1000 kg** and the body gains or loses fat region by region, with the shape solved so that its volume, at an estimated body density, weighs exactly what the slider says. Age, height, sex and skin tone are adjustable, and the model can be rotated and zoomed with the mouse.

![fat.io showing a 190 kg man with the abdomen card open](docs/screenshot.jpg)

## Features

- **Real anatomical mesh.** The MakeHuman base mesh (14.1k vertices, Catmull–Clark subdivided to about 55k) with its sculpted age, sex and weight morph targets.
- **Photographic skin.** CC0 MakeHuman skin textures for young, middle-aged and older bodies, light and dark, tinted to four tones. Where the fat stretches the skin, the photograph is blurred in proportion to the stretch (measured per vertex, in the direction that stretched most), so its pores and blotches are not magnified into streaks; the lost detail is drawn procedurally at its true size. Each fine relief is drawn only once its features span several pixels, so it never turns into pixelated grain. Taut, stretched skin is glossier, so broad highlights show the form of a large body. Procedural detail on top: pores, skin lines and pigment and capillary mottling kept at their true size in millimetres (they are not magnified when the skin grows with the fat), oilier T-zone, stretch marks that are violaceous when recent and silvery when old (irregular spindle-shaped bands, unevenly spaced and of uneven length, that fan out on the belly, radiate round the breasts and navel and follow the curves of the hips; smoother and shinier than the skin around them, with their slight depression drawn only in close-ups), cellulite and lymphedema relief (cobblestones and the pits of peau d'orange) at their real size, and body hair (limbs from puberty; chest and abdominal trail in adult men; greying with age), which thins out on stretched skin because follicles do not multiply.
- **Nipples and areolae drawn at their real size** (areola about 2.8 cm across in men and 3.8 cm in women; nipple about 7 mm across and 2 mm high in men, 11 mm across and 5–6 mm high in women; smaller and flat in children): the nipple is real geometry, a short round-topped cylinder that shows in profile, darker than the areola and shaded where it meets it. The areola is pigmented by skin tone, deepest near the nipple, with an uneven, soft and slightly granular margin, a low mound, a dozen Montgomery tubercles and fine concentric wrinkles in close-ups. They widen with the breast, far less than the skin around them; men's nipples flatten as the chest fills, and on a heavy breast they sit lower. The texture's own nipple and navel marks are painted out with the surrounding skin, so they are no longer stretched into blotches at high weights.
- **Skin at extreme weights:** blotchy redness on very stretched skin, dusky dependent redness on skin that faces the floor under the apron and rolls, and deeper colour and shading in the folds.
- **Hair, eyebrows, eyelashes and eyes** that are refitted to the head on every change, and grey with age.
- **Varied faces.** Each body gets a face from a seed ("New face" button): moderate weights on about 50 of MakeHuman's face targets (nose, mouth, eyes, chin, jaw, cheekbones, ears, brows, forehead), one of seven head shapes and a blend of MakeHuman's three ancestry references for the facial structure. Only the shape of the head and face changes. The ancestry targets' stature difference is taken out, so the head does not move.
- **Weight is volume.** BMI → body-fat % (Deurenberg) → body density (Siri, two-compartment) → required volume. A per-sex, per-age table of volume against a fat parameter is built on the fly and inverted, so the model's mass stays within about 1% of the requested weight.
- **Click any body part** for a short card: what that part is, what happens to it at the current weight level (thin, healthy, overweight, obesity, severe, super and extreme obesity), and live numbers that change with every kilo (estimated fat under the skin at that point, waist, hip, neck, knee load per step, kilos above a healthy weight). Cards work at every age.
- **Sex- and age-specific fat distribution.** Android (abdomen, flanks, chest) and gynoid (hips, thighs, buttocks, breasts) patterns in adults. Children follow a paediatric pattern: excess fat spreads more evenly under the skin (thighs, buttocks, upper arms, chest, cheeks) instead of the adult male belly-first shape, and young children's tissue sags less. Adolescents with severe obesity get an abdominal apron like adults, as reported in bariatric cohorts. The extreme child presets were checked against publicly reported cases (for example a 14-year-old at 237 kg and BMI 92, and a 10-year-old at about 190 kg).
- **Natural posture.** Arms hang at the sides, with the forearms and hands close to the hips and thighs; the forearms are turned so the palms face the body (thumbs forward) and the fingers curl slightly, as a relaxed hand hangs. The arms move out only as far as the fat of the arm can be pressed against the trunk. At extreme weights the forearms are brought forward and down onto the sides of the belly, so they do not stick out sideways in back view. Severe obesity brings knock knees (genu valgum), more marked in children.
- **Belly shape.** Visceral fat pushes the whole front of the abdomen out, from the sternum to the pubis (rounder and higher in men), instead of a ball under the navel. The navel sinks into a funnel of fat and turns into a vertical slit as the belly widens; at the highest grades it is pushed out into a tight, shiny dome with a puckered centre, as an umbilical hernia does. It has its own card.
- **Adult anatomy.** Procedural external genitalia anchored to the body (average dimensions from Veale et al., 2015): a flaccid, uncircumcised penis that hangs in front of the scrotum and rests on it, with a faint corona under the foreskin, a puckered preputial opening, a flatter underside with the raphe and the superficial dorsal vein; one pear-shaped scrotal sac, wider than the penis and visible on both sides of it, with the left testis lower, squeezed between the thighs as they thicken and hanging lower with age. Genital skin is darker than the trunk, with circumferential wrinkles on the shaft and irregular rugae on the scrotum drawn at their real size. Pubic hair as individual strands that grey as a salt-and-pepper mix with age, genital pigmentation, and the "buried penis" effect of a thick suprapubic fat pad in severe obesity.
- **Extreme obesity, as described in clinical literature.** Abdominal apron (pannus) down to the knees at the highest grades, hanging as a broad, rounded bag (the fat displacement of its lower part is blended sideways, so its hem does not run to a point), "double belly", back and flank rolls, double chin and nape roll, a neck that merges with the shoulders and upper back into one mass (no collar-like ring), column-shaped legs with an ankle cuff (lymphedema), medial thigh and knee fat pads, stretch marks, acanthosis nigricans, intertrigo in deep folds and stasis darkening on the lower legs.
- **Thinness too.** Below average weight the body follows MakeHuman's minimum-weight targets, down to an anatomical minimum where the skeleton and organs cannot shrink further.
- **Metrics.** BMI and WHO class (IOTF cut-offs under 18), body-fat %, fat and lean mass, waist and hip measured on the mesh, waist-to-height and waist-to-hip ratios, healthy-weight range, WHO/NIH comorbidity risk and body volume.
- **Skin shading** with an approximation of subsurface scattering (light wraps into the shadow side, red furthest) and natural redness on knees, elbows, cheeks, nose, ears, hands and feet.
- **Healthy-weight silhouette** overlay, front, ¾, side and back views, light and dark themes that follow the system setting, mobile layout.
- **Measurement history** with a chart, kept in the browser's `localStorage`.

## Running it

It is a static site with no build step. Serve the folder with any static web server and open it in a browser with WebGL 2:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>. Opening `index.html` straight from the file system will not work, because browsers block `fetch` on `file://` URLs.

three.js 0.170 is loaded from the jsDelivr CDN through an import map, and the fonts come from Google Fonts, so the page needs an internet connection.

## Project layout

```
index.html                 page, styles and import map
app.js                     scene, materials, UI, metrics, body-part picking and history
body.js                    body engine: morphs, fat layer, folds, posture, subdivision, proxy fitting, physiology
anatomy.js                 adult external genitalia and pubic hair
parts.js                   body-part regions and the text of the cards
assets/icons/, favicon.ico icons, with site.webmanifest
assets/model.json          packed mesh, morph targets, region fields, UVs and proxies (base64)
assets/textures/           WebP skin, hair, eyebrow, eyelash and eye textures + textures.json
tools/preprocess.py        builds assets/model.json from the MakeHuman data
tools/textures.py          builds assets/textures/ from the MakeHuman system assets
docs/screenshot.jpg        image used in this README
```

## How the body is computed

1. **Physiology.** Body fat comes from BMI, age and sex with the Deurenberg equations (adult and child versions), softly saturating near 72%. Density follows Siri's two-compartment model (fat 0.9007 g/cm³, lean 1.100 g/cm³). Residual lung air is added to get the body volume.
2. **Shape search.** `BodyEngine.buildTable` evaluates the body over a range of a single fat parameter `f` (negative = thinner than MakeHuman's minimum, 0–1 = MakeHuman's range, above 1 = extrapolated excess) and records the mesh volume. The requested volume, scaled to the chosen height, is then inverted from that table.
3. **Deformation.** For a given `f`, `BodyEngine.evaluate` blends the macro targets (sex × age × weight), adds regional measurement targets, lets the forearms hang down by the thighs and turns the hands so the palms face the body, with the fingers slightly curled. It then displaces a fat layer along smoothed normals. The layer's thickness is proportional to body size, weighted per region (android, gynoid or paediatric), sags under gravity, is Laplacian-smoothed (with extra blending over the neck–shoulder junction, so the chest and back do not rise round the neck as a lip), and finally receives the skin folds of severe obesity. Each fold is gated by the skin-weight field of the part below the joint, so a fold cannot appear where that field only begins to ramp up. Beyond the thickness at which the folds stay clean, the remaining volume is added as a horizontal inflation that keeps the head, hands and feet at their size. Last, each arm is posed against the trunk: the shoulder abducts until the arm's axis lies about half an arm's thickness outside the trunk (compressible fat), the elbow turns the forearm in until it rests on the hip rolls (at extreme weights it also swings forward and down onto the belly), and where the arm presses on the trunk it is flattened onto it. Extreme bodies also get lymphoedema legs that stay column-shaped down to the ankle, a sacral fat pad, and natal-cleft walls that meet at the midline instead of crossing.
4. **Rendering.** The coarse mesh is subdivided once with a precomputed sparse Catmull–Clark matrix, split along texture seams, and drawn with a physically based skin material in three.js. Per-vertex ambient occlusion comes from mesh concavity, and hair, eyebrows, eyelashes and eyes are fitted with MakeHuman's proxy method (three reference vertices plus a scaled offset).

## Rebuilding the assets

The committed `assets/` are generated. To rebuild them you need:

- the `makehuman/data` folder from the [MakeHuman repository](https://github.com/makehumancommunity/makehuman) (base mesh, targets, rig weights, high-poly eyes and their material);
- the [MakeHuman system assets](https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/), CC0 edition, unzipped (skins, hair, eyebrows, eyelashes);
- Python 3 with NumPy and Pillow (with WebP support).

```bash
python3 tools/preprocess.py path/to/makehuman/data assets/model.json path/to/system_assets
```

```bash
python3 tools/textures.py path/to/system_assets path/to/makehuman/data assets/textures
```

## Limits

- It is a visual estimate, not a diagnosis.
- No human has been recorded above about 635 kg; the model reaches 1000 kg by extrapolation, and the page says so.
- Waist and hip are measured on the mesh as convex-hull perimeters and may differ from a real tape by a few centimetres.
- Body fat and density come from population formulas; individuals vary.
- All bodies share one base mesh and texture set. Faces vary through morph targets, but body proportions are generic and skin textures are shared.
- It is not a photograph of a real person and cannot be identical to one: the body is a statistical mesh shaped by rules, not a 3D scan. Genitals and pubic hair are procedural approximations.
- "Fat under the skin" on the cards is an estimate from body fat %, region and the model's fat layer, not a measurement.
- Above about 635 kg the shape is an extrapolation: no human has been recorded that heavy. At those weights a soft shading band remains where the swollen lower leg meets the thigh.
- At 600–1000 kg a man's chest is a shelf above the belly rather than separate hanging breasts; the nipples are placed on its forward-facing skin. The hands keep one relaxed pose; at the highest weights they rest on the sides of the belly.
- Body hair is drawn procedurally (no strand geometry); individual hairs only resolve in close-ups. Pubic hair strands thin out on stretched skin (fewer, finer hairs), because follicles do not multiply.
- No photographs of real children were used: the child shapes follow published measurements and clinical descriptions. Bodies that cannot exist (for example a small child at several hundred kilos) are widened to reach the requested mass.
- Tested in Chromium with software WebGL; performance on phones has not been measured.

## Content policy

Adults can be shown without clothes, because body shape is the point of the tool. Anyone under 18 is always shown in underwear (girls with a top), the underwear toggle cannot be switched off for them, and no genital anatomy or pubic hair is ever built for them. Body-part cards work at every age; for minors the pelvic region is described only as "Pelvis and hips".

## References

- WHO. *Obesity: preventing and managing the global epidemic* (BMI classes; waist cut-offs).
- Cole TJ, Bellizzi MC, Flegal KM, Dietz WH. *Establishing a standard definition for child overweight and obesity worldwide.* BMJ 2000 (IOTF cut-offs).
- Deurenberg P, Weststrate JA, Seidell JC. *Body mass index as a measure of body fatness.* Br J Nutr 1991.
- Siri WE. *Body composition from fluid spaces and density.* 1961.
- NIH/NHLBI. *Clinical Guidelines on the Identification, Evaluation, and Treatment of Overweight and Obesity in Adults* (BMI × waist risk table).
- Veale D, Miles S, Bramley S, Muir G, Hodsoll J. *Am I normal? A systematic review and construction of nomograms for flaccid and erect penis length and circumference in up to 15 521 men.* BJU Int 2015.
- Hussain M, Rynn L, Riordan C, Regan PJ. *Nipple-areola reconstruction: outcome assessment.* Eur J Plast Surg 2003 (average areola diameter about 3.8 cm in women and 2.8 cm in men).
- Kutzner I et al. *Loading of the knee joint during activities of daily living measured in vivo in five subjects.* J Biomech 2010 (knee load while walking ≈ 2.6 × body weight).
- Pannus in adolescents at bariatric surgery (198 of 217): <https://pmc.ncbi.nlm.nih.gov/articles/PMC7423629/>.
- Genu valgum and excess weight in schoolchildren (Santos, Brazil): <https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5737256/>.
- Messier SP, Gutekunst DJ, Davis C, DeVita P. *Weight loss reduces knee-joint loads in overweight and obese older adults with knee osteoarthritis.* Arthritis Rheum 2005 (about 4 units of knee load per unit of body weight).
- Chung F et al. *STOP-Bang questionnaire* (neck circumference > 40 cm as a sleep-apnoea screening sign).

## Credits

- Base mesh, morph targets, skeleton weights, skin, hair, eyebrow, eyelash and eye assets: [MakeHuman](http://www.makehumancommunity.org/), released under **CC0 1.0**.
- 3D rendering: [three.js](https://threejs.org/) (MIT), loaded from a CDN.
- Fonts: Inter and Space Grotesk (SIL Open Font License), from Google Fonts.
- Icon: supplied by the project owner.
