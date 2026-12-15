# Artistic Study 001 — The Tree

## 1. What the references do

The three references are:
- **R1**: a pixel-sprite forest staged in a lit 3D environment.
- **R2**: a hand-pixelled forest clearing.
- **R3**: a painted-pixel grove of twisted trees.

Each principle below is followed by what Pixtura does today.

1. **Masses first, leaves second.**
   - The references: a canopy reads as 3–6 large masses. Each mass is lit as one volume: a lit crown on the light side, a dark belly underneath. Individual leaves never set the overall value (R2 crowns, R1 overhanging masses).
   - Pixtura: lights each blob by its own normal and adds noise everywhere, so the tree reads as a few evenly lit balls.
2. **A thin lit fringe over a dark core.**
   - The references: only a band a few pixels deep along the lit edge of each mass carries bright leaf pixels. Behind it the canopy drops quickly into a near-black, hue-shifted core: in R2 a warm violet-black, in R3 a deep teal. Most of the canopy area is quiet and dark. The detail budget is spent on the light boundary.
   - Pixtura: spreads detail uniformly, giving "surface noise".
3. **The light boundary is built from leaves.**
   - The references: the terminator between lit and shadow zones is not a smooth arc. It is a jagged edge of leaf-sized steps of 2–4 px: whole leaf clusters are lit or not lit.
   - Pixtura: band edges are smooth contours of the normal field, broken only by per-texel noise.
4. **Leaf-scale serrated silhouettes.**
   - The references: edges are made of small diagonal leaf shapes and occasional stray leaves (R2 top-right). They are neither smooth nor noisy, and every protrusion is a leaf.
   - Pixtura: kills random texels near grazing angles, which reads as fuzz.
5. **Overlap tells depth.**
   - The references: a clump in front throws a dark band onto the clump behind and below it. Value separation between overlapping clumps, not outlines, gives the 3D layering (R2 right side, R3 leaves under branches).
   - Pixtura: blobs interpenetrate, and shading does not separate them.
6. **Hue shifting along the ramp.**
   - The references: shadows go violet (R2 trunk, R2 canopy core) or teal (R3). Mid tones are the most saturated green. Highlights shift toward yellow and pale cream. Bark goes from purple shadow to orange-ochre light.
   - Pixtura: ramps mostly change value at one hue.
7. **Selective outlining.**
   - The references: lit edges have no outline, and the edge is the brightest value. Dark outlines appear only where a shadowed form meets a background of similar value (R2 roots against the dark ground).
   - Pixtura: outlines all silhouettes uniformly.
8. **Bark follows growth.**
   - The references: striations and fissures run along the limb's axis and flow around knots and root flares (R3). Value bands follow the cylinder, in this order:
     - highlight ridge on the lit side;
     - mid tone;
     - core shadow just past the terminator;
     - a lighter, cool reflected light on the far edge.
   - Roots flare and split, and their top ridges catch light (R2).
   - Pixtura: bark is a generic vertical cylinder with grain cells.
9. **Negative space.**
   - The references: holes through the canopy, branches seen in the gaps, and sky or background visible between masses (R2 top centre, R3 between limbs).
   - Pixtura: canopy blobs are closed volumes.
10. **Rest and framing.**
    - The references: large areas are deliberately quiet: R1's dark trunk, R2's black overhangs. Quiet areas make the detailed fringe and lit clearings read.
    - Pixtura: uses detail everywhere.
11. **A clear size hierarchy.** From largest to smallest:
    - masses (~1/3 of the crown);
    - clumps (10–20 px);
    - leaf clusters (3–6 px);
    - single-pixel glints, used very sparingly on the brightest rims.
    Pixtura has only two levels: blob and cell noise.

## 2. Technical proposals

| Principle | Technique |
|---|---|
| Masses first | Shading normal = blend of the *mass* normal (from the mass centre) and the *tuft* normal. The blend weight is the "abstraction" control. |
| Fringe / dark core | Per-tuft occlusion baked at generation (depth into the canopy along the mass normal). Texel-centre shadow map tightened to the tree. Detail is gated by light value: quiet below the terminator. |
| Leaf-built terminator | Light is evaluated per *leaf cell* (a world-anchored lattice in art texels) with a per-cell threshold offset, so whole leaves switch band together. |
| Leaf silhouettes | Real geometry: canopy = hundreds of small tufts, so the outline has true 3D lobes. A leaf-cell serration cut at grazing angles adds the leaf scale. |
| Overlap | The tight shadow map and per-tuft occlusion give each front tuft a dark band on the tuft behind it. |
| Hue shift | Palette generator: base ramp + shadow hue + highlight hue (Tree Lab controls). Shadows keep their hue under the lighting stage. |
| Selective outline | Canopy and bark silhouettes are outlined only on their shadow side. No crease lines inside the canopy. |
| Bark | Generalized-cylinder branches whose UV is (arc length along growth, circumference). Fissure/plate grammar along u. Core shadow and reflected-light bands. Knots and root flares come from the skeleton. |
| Negative space | Masses are grown per primary branch with spacing. Density thins tufts in coherent holes rather than at random. |
| Hierarchy | Masses → clumps (twig ends) → tufts (geometry) → leaf clusters (authored brushes) → glints (sparse, lit rim only). |

## 3. Approaches compared in the Tree Lab (as built)

All four share the scene, light, camera views and harness. A, B and C share one botanical skeleton (`src/botany.js`).

- **Original**: the castle scene's tree recipe: a cylinder trunk plus 3–4 jittered ellipsoid blobs, with the existing `oak` / `bark` materials.
- **A · Existing grammar on botanical geometry**:
  - the new skeleton and generalized-cylinder bark;
  - one jittered blob per foliage clump;
  - the *unchanged* `oak` / `bark` grammar.
  This isolates what better geometry alone buys.
- **B · Leaf cards with authored clusters**:
  - three crossed cards per clump (one along the clump's outward normal);
  - each card is cut by an authored leaf-cluster mask, a staggered 2×2 leaf lattice inside a jagged disc. The same `cardCut()` runs in the G-pass and the shadow pass, so card shadows have leaf-shaped holes;
  - shading uses a sphere-impostor normal blended with the mass normal;
  - edge-on cards dissolve leaf by leaf.
  Materials: `oakCards` + `oakBark`.
- **C · Hybrid: geometry + procedural shading + hand-crafted rules**:
  - geometry: small icosahedral tufts (real lobes, overlap and gaps);
  - lighting: a mass/tuft blended normal ("light the mass first"); per-leaf normal tilts so light bands break along leaf edges;
  - silhouette: leaf-built, with whole Voronoi leaves dropping out toward each tuft's rim;
  - shading grammar: hand-authored "leaf scale" rules:
    - each leaf's lower edge throws a sliver of shadow;
    - lit upper rims;
    - detail only on the lit side;
    - a quiet shadow mass with rare depth gaps;
    - sparse glints and back-light;
  - bark: the growth-following bark grammar (`oakBark`: plates in metres along the limb, pixel-scale grain strokes, half-light, core shadow, reflected light);
  - outlines: selective; the canopy is outlined only on its shadow side.
  Materials: `oakTufts` + `oakBark`.

Note on "authored": the existing brushstroke atlas (Phase 3) is **not** used for leaves. The leaf vocabulary is authored as *rules* over a world-anchored Voronoi leaf lattice. Rules evaluate at every LOD level and need no per-tuft UV layout. Brush-stamped leaves were **not tried** in this study; they remain an open experiment. This is a deliberate deviation from the proposal in §2 ("authored leaf brushes on the lit fringe").

## 4. Iteration 2 — approach D: a leaf canopy, not a sculpted mass

Feedback on C: the branching and composition improved, but the foliage read as *moss-covered rock*: solid, sculpted volumes with texture on them. The answer was not more surface texture. D replaces the representation:

- **Volumes, not surfaces.** C's tufts become **invisible volumes** that only say where leaves grow. The skeleton, masses, clumps and tufts are unchanged, so C and D compare directly on the identical tree.
- **Leaf clusters.** Each volume is populated with overlapping, irregularly oriented leaf-cluster cards:
  - they sit mostly on the outer shell and thin toward the inside, so light and background pass through;
  - each card's stem points back into the volume, so leaves grow outward from their twig;
  - stray volumes favour single leaves and small pairs, which break the silhouette.
- **Authored sprites (`src/leaves.js`).** Eight 16×16 leaf-cluster sprites store *roles*, not colours: lit edge, body, shadowed edge/midrib/stem. Each sprite comes from an explicit arrangement (stem point, angle, length, width, lobes) and is kept as editable text.
- **Artistic LOD.**
  - The 8, 4 and 2 px versions are derived by rule: majority coverage, so stems and gaps survive as long as possible, and the dominant role.
  - The renderer snaps the art texel to the sprite pixel at whichever level keeps one sprite pixel ≥ one screen pixel. Close up you see leaves, further out pixel clusters, far away masses. No noise is involved at any distance.
- **Coherent light.** Each card is shaded with a baked normal: 70 % mass normal, 30 % position in its volume. It is never the card's own normal, so the canopy lights as masses while every leaf keeps its authored edges.
- **Permeable shadows.** The sprite alpha test also runs in the shadow pass, so the tree casts leaf-shaped, dappled shadow onto itself and the ground.
- **Transmission.** Leaves are thin: a leaf that is sunlit but faces away from the sun (lit from behind) transmits light. Its body and lit edge rise in value while the edges stay dark.
- **VR practicality.**
  - One shared quad drawn with `drawArraysInstanced`: 16 floats per leaf cluster.
  - The vertex shader switches path by uniform, so every pass (shadow, sky map, G-buffer, forward, conventional) reuses its existing program.
  - Edge-on cards drop out whole (per card, never as speckle).
  - Cards within about 0.6–1.1 m of the eyes fade, so a VR viewer can step into the crown.
- **Density × cluster size experiment.** 0.22 / 0.34 / 0.5 m clusters were rendered at 0.6 / 1.0 / 1.6 density.
  - Small clusters turn speckly at mid range.
  - 0.5 m clusters read as leaf shapes.
  - High density closes the gaps and drifts back toward a solid mass.
  - Default chosen: **0.40 m at 0.85**.

### A temporal-stability bug found while measuring D

The first full D run shimmered at 0.66–0.89 %, about twice as much as C. Each card carried a UV offset of up to 262,144 sprite pixels, so its texel IDs were unique across the tree. Any float error in the interpolated card size was multiplied by that offset into whole-pixel jumps in the sprite lookup. With offsets unique only within 256 cards (≤ 16,384 px), D at 270 rows measured **0.341 %** shimmer, against C's 0.360 %. Stereo consistency also rose (93.96 → 95.02 % identical).

An attempt to choose the sprite LOD per card instead of per pixel used the same precision-fragile packing and made shimmer worse (2.1 %). It was reverted. The level is still chosen per pixel.
