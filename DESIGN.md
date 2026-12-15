# Pixtura: geometry-driven pixel art, prototype notes

This is a standalone WebGL2 and WebXR prototype: no engine, no build step, no dependencies. To run it, serve the folder with any static server (`python3 -m http.server`) and open `index.html`. On a Quest 2, open it over HTTPS in the Quest browser and press **Enter VR**.

| File | Purpose |
|---|---|
| `src/scene.js` | Procedural castle (tower, curtain walls, plinths, string-course friezes, gatehouse arch, stairs, bridge, gate, portcullis, well, bell, brazier, trees, rocks, stream), the world-anchored environment maps (moisture, path wear, shore distance, soot, terrain height, contact AO) and the authored importance masks, baked to a 3D field. |
| `src/materials.js` | Artistic material library: families, parameter schema, inheritance, interaction palettes, time-of-day palette transform, GPU packing. |
| `src/shaders.js` | GATHER (G-buffer construction + compositional emphasis), DECODE, ART (structural grammar → material illustration, hierarchical detail, illustrative lighting, aerial perspective), RESOLVE (strokes, reflections, outlines), conventional and present passes. |
| `src/renderer.js` | Pipeline orchestration for all modes, stereo eye layout, shadow and top-down maps, GPU timers. |
| `src/tiles.js` | "Authored" palette-index tiles with hand-simplified LOD variants (mode 3). |
| `src/editor.js` | Material editor: palettes, grammar parameters, derive/inherit, slot binding, JSON import/export. |
| `src/bench.js` | Frame cost, shimmer and palette metrics for every mode and for each artistic stage. |
| `report/` | Stage-by-stage visual comparisons (`report.html`). |
| `src/main.js` | UI, desktop and touch navigation, WebXR session and locomotion. |

## Pipeline

1. **Geometry pass at low resolution** (default 200 rows per eye). For every pixel the shader finds the *art-texel* it lands on: the surface UV is stored in metres, multiplied by an art density (64 down to 2 px/m) and floored. Everything that decides colour is then evaluated at that texel's **centre**, reconstructed in world space from the surface frame (N, T, B). That includes sun shadow, sky exposure, environment lookups, edge distances and terrain substance. Packed into 4 × RGBA8 + depth (20 bytes/pixel):

   | Target | R | G | B | A |
   |---|---|---|---|---|
   | 0 | material slot | LOD (3 bits), canonical-root bit, root-cell level (2), fire light (2) | normal (oct) | normal (oct) |
   | 1 | texel u lo | texel u hi | texel v lo | texel v hi |
   | 2 | shadow bit, light-varies bit, AO (6) | px to top edge | px to side edge | px to bottom edge |
   | 3 | damp | path wear / shore distance | sky-exposed bit, soot (3), emphasis (4) | height above ground |

2. **Artistic construction.** Each material family's grammar turns the record into a ramp offset or a palette swap. The lighting is illustrative: a banded ramp position with hue-shifted palettes, rim light only near silhouettes against the light, and fewer, harder bands for metal. Dithering is selective: it runs only where the light really varies across a curved surface, and the Bayer pattern is in *texel* space.
3. **Strokes** (deferred only). Grass blades and water glints are rooted on world texels but drawn upward or sideways in screen space, the way an artist draws them. Water reflections are a short screen-space march whose result is re-expressed in the water's own ramp.
4. **Selective outlines**: drawn only on the occluding side, with the colour taken from that surface's own ramp (sel-out). Darkest step for heavy materials, two steps darker for light ones.
5. **Nearest-neighbour present** to the full-resolution eye buffer. This is the only full-resolution work.

The same GATHER → DECODE → ART code is compiled into both a **deferred** resolve and a **forward** texel-space shader. This shows the material system doesn't depend on the architecture. Only neighbourhood effects (strokes, outlines, reflections) need the G-buffer.

## Material system

- **Families** (stone, grass, dirt, wood, metal, water, foliage, fire) are grammar functions.
- **Materials** are data: an 8-colour shadow→highlight ramp plus 32 parameters. The first 24 are material grammar (cluster size, elongation, angularity, detail frequency, edge highlights, crevice darkness, highlight sparsity, tone variation, dithering, rim, outline weight, LOD bias, moss/snow/wet response, animation, structure A/B, variant, weathering, ramp ends, secondary interaction). The last 8 are structure, hierarchy and composition (structural grammar, structure scale, irregularity, bevel, relief, macro variation, micro density, compositional sensitivity); see below.
- **Inheritance**: `stone → castle masonry → tower ashlar / ancient ruins`, `stone → limestone / granite / natural rock`, `wood → timber / polished oak / bark / slate shingles`, `metal → iron / steel / bronze / gold`. A child stores only overrides, and the editor shows inherited values versus values set on the material itself.
- **Slots** bind scene elements (walls, towers, trim, rock, grass, …) to materials, so a new variant can be assigned live.
- **Interactions** are deterministic functions of world-anchored data:
  - moss fills crevices first, then spreads across damp, shaded or north faces
  - grass grows from masonry joints near the ground and encroaches on path edges
  - snow settles on sky-exposed upward faces, with irregular caps on top edges, and water freezes above 0.85
  - water darkens nearby soil, stone and wood
  - rust and patina spread from edges, bottoms and damp areas
  - soot and char surround the brazier
  - path wear turns grass into compacted road with footprints

## Artistic intelligence: structure, hierarchy, composition

Three stages sit on top of the material grammar. Each one is a bit in `uStages`, toggled live under **Render → Artistic intelligence**, so any stage can be A/B compared in every mode and in VR. With all three off, every material falls back to its v1 grammar. The new geometry (plinths, friezes) and the cliff substance remain, drawn with v1 rules.

### 1 · Structural grammar: construction, not substance

A material says what something is *made of*. A structure says how it is *built*. `structure` is a material parameter, inherited like any other, so `castle masonry → polygonal masonry → cyclopean footing` changes construction while keeping substance. Every structure works in metres on the surface, at the art-texel centre. Its features (stones, beds, facets, motifs) therefore have **persistent identities** across LOD bands, frames and both eyes. Each structure returns a *feature record*: a stone id, exact distance to the shared border, distance to the second border (corners), the outward border normal, a vector to the stone centre and the stone radius. The material then **illustrates** that record with its own palette, edge and crevice rules.

| Structure | Construction | Used on |
|---|---|---|
| 1 Ashlar coursing | courses with per-row stagger, as a feature record | towers, gatehouse, trim |
| 2 Polygonal masonry | **power-weighted Voronoi** on a jittered hex lattice: irregular 5–7 sided stones of varied size, straight shared borders, exact border distance (two-pass), never a distorted brick grid | curtain walls; plinths (Cyclopean footing, larger stones, stronger relief) |
| 3 Geological strata | folded beds of varying thickness, each hard or soft; hard beds protrude with lit lips, soft beds recess under undercut shadows; slanted vertical joints split beds into blocks | terrain cliffs (new auto-terrain substance) |
| 4 Natural fractures | large anisotropic facets with strong planar tilt relief; only some fractures are open | boulders and outcrops |
| 5 Carved ornament | a height field (fillets, quirks, motifs) shaded by its own gradient against the light direction projected into the surface | string-course friezes |

Illustration rules: joints are one art pixel. Bevels are lit on the side facing the light, projected into the surface's (u, v) plane and nudged toward the illustrator's top-left convention. **Selective relief** tilts only some stones, chosen per stone. Small stones get **implied joints**, drawn only on each stone's shadow side and thinned per stone where the composition is quiet. Very small stones collapse into masses and course lines.

### 2 · Hierarchical detail: macro → meso → micro

- **Macro** fields (masses, rain-streaking on walls, a weathering field, bed folding) are sampled at the **feature centre**, not at the pixel, so whole stones shift together and the large form stays readable.
- **Meso** is the feature itself: stone identity tone, relief, bevel, contour.
- **Micro** is placed only *relative to meso features*: chips where two borders meet (stone corners, keyed by stone and corner sector), cracks that start at a stone's border and run inward, nicks along hard-bed lips, sparkle only on lit bevels. Micro density is driven by the macro weathering field and by emphasis.

With stage 2 off, the same budget is spent as independent per-texel noise at every scale. The comparison sheets show why that reads as noise.

### 3 · Compositional grammar: where detail accumulates

The geometry pass computes an **emphasis** value at the texel centre (4 bits in the G-buffer). It combines:

- **authored importance masks**: capsules for the gate entrance, staircase, ramparts, gatehouse battlements, tower door and crown, bridge and brazier. They are baked into a 64×16×64 3D field, so it costs one fetch however many masks are authored; a terrain editor can paint into the same volume.
- **architectural edges** and **material boundaries**: face edges, wall/ground contact, rock/soil/grass transitions.
- **exposed rock**: steeper cliffs score higher; boulders get a fixed boost.
- **curvature** and **light** (sunlit beats shadowed).
- **distance**, fading toward 75 m.

Each material scales its response with `emphasis` sensitivity. Emphasis then drives:

- tone variation and micro density
- joint contrast and joint thinning, so big wall areas stay quiet
- grass-blade and flower density
- outline weight
- the **choice of ornament**: rosettes at the gatehouse, plain billets on quiet curtain walls, from the same frieze material

**Atmospheric perspective** is stepped, not continuous: three distance bands (46 / 68 / 90 m) that compress the palette index toward mid-tone, then shift toward a cooling horizon haze. **Palette harmonization** (0–1 slider) pulls every ramp's shadow end toward one shared shadow hue and its light end toward the key-light hue, both derived from the time-of-day keyframe, so stone, wood, grass and metal read as one illustration.

## Artistic LOD

- **Art density** halves in steps so that one art-texel is about 1–2 screen pixels. Density is measured from a 2 m-snapped origin shared by both eyes, so LOD bands don't creep with every head movement and both eyes always agree.
- **Masonry** has three explicit tiers:
  - ≥ 4 px courses: mortar, bevels, chips, cracks and speckle clusters
  - ≥ 1.6 px courses: block tones with a 1 px course line
  - below that: coursing-aligned colour masses
- **Grass and dirt** clusters grow and lose contrast with distance, and blades stop at 4 px/m.
- **Mode 3** uses hand-simplified tile variants (32/16/8 px per 2 m) instead of mipmaps.

## Measured: SwiftShader (software GPU), 960×540 output

Shimmer is the percentage of pixels that flip A→B→A across three frames while the camera drifts slowly by sub-pixel amounts, with animation frozen. Lower is more stable. Frame times come from a CPU rasterizer and are relative only: they need re-measuring on a Quest.

| Mode | Shimmer @200 rows | Shimmer @300 rows | Colours on screen | Frame (SwiftShader) |
|---|---|---|---|---|
| 1 Conventional 3D (full res) | 1.54 % | 1.54 % | 14,863 | 58 ms |
| 2 Conventional + pixelation | 0.44 % | 0.38 % | 116 | 16 ms |
| 3 Authored tiles | 0.51 % | 0.51 % | 173 | 22 ms |
| 4 Grammar, deferred | 0.53 % | 1.07 % | 239 | 33 ms |
| 4 Grammar, forward | **0.33 %** | 0.45 % | 222 | 34 ms |

What moved these numbers during development:

- **Texel-centre evaluation** is the main stability lever. Because shadow, environment, pattern and dither are all decided per art-texel, a surface point keeps its colour under camera motion, and shimmer is confined to silhouettes.
- **Art-texels no smaller than a screen pixel** (ceil instead of round when picking density) lowered shimmer in every geometry-driven mode, by about 30 %.
- **Strokes were the dominant shimmer source** in the deferred path: 1.01 % with them versus 0.44 % without, before fixes. Rooting each stroke on exactly one *canonical* pixel (the pixel holding the projected texel centre), on a root cell coarsened until it spans at least one pixel, brought that to 0.53 %. They still double shimmer at 300 rows. This is the main open problem; see next steps.
- **Outlines and reflections** added no measurable shimmer.

### Artistic stages (same harness, 200 rows, deferred)

| Configuration | Frame (SwiftShader) | Shimmer | Colours |
|---|---|---|---|
| v1 build | 34.2 ms | 0.526 % | 239 |
| Stages off (new build) | 34.7 ms | 0.522 % | 257 |
| + structural grammar | 36.8 ms | 0.533 % | 262 |
| + hierarchical detail | 37.3 ms | 0.534 % | 264 |
| + compositional grammar | 37.7 ms | **0.455 %** | 255 |
| All stages, forward | 42.7 ms (v1 34.0) | 0.321 % (v1 0.327) | 232 |
| All stages, deferred @300 rows | 69.6 ms (stages off 65.1) | **0.883 %** (stages off 1.062 %, v1 1.067 %) | 280 |

- All three stages cost **+9 %** in the deferred path. The forward path pays the art cost per overdrawn fragment: **+26 %**. A depth pre-pass, or the hybrid recommended below, removes most of that.
- Structure adds ~2 % more flipping pixels (more real edges). Composition then *removes* more than that, because quiet areas carry fewer strokes, joints and micro marks. Net: **−13 % shimmer** at 200 rows, −17 % at 300.
- A per-fragment capsule loop for the masks made the gather pass slower in every mode. Baking the masks to a 3D field fixed it: stages-off now matches v1.
- Voronoi cost: 9 nearest + 24 border candidates per texel. The border pass is skipped when stones are under 1.6 px. The per-stage profile is in the Benchmark tab, so it can be repeated on a Quest.

## Recommendations for Quest 2

- **Don't commit to a fat deferred pipeline.** Forward texel-space shading gives the same material output with no G-buffer and was the most stable. The recommended shape is a **hybrid**: forward texel-space shading for colour, plus a thin visibility target (depth + slot + texel id, one RGBA8) only where neighbourhood effects are wanted (strokes, sel-out outlines, reflections). Bandwidth is small either way: the full deferred G-buffer at 2 × ~180×200 is about 2.7 MB/frame written and read, against roughly 28 MB for one write of the two full-resolution eye buffers. What the low internal resolution really buys is ALU headroom for the per-pixel grammar.
- **Stereo consistency comes from texel space.** The colour of a surface point, the dither pattern and the LOD choice are identical for both eyes. Only rasterisation edges (silhouettes, outlines, strokes) differ per eye, so keep outlines moderate in VR and expose the strokes toggle.
- **Head movement.** At 200 rows each art pixel covers about 9 device pixels on a Quest 2 eye, so silhouettes crawl in visible steps. Plan to test 280–360 rows per eye for comfort and depth perception, and watch the stroke shimmer at higher densities.
- **No texture swimming**, because art is anchored to surfaces rather than to the screen. The sky's dither is anchored to view direction.
- **Comfort.** Nothing moves or turns on its own. Smooth locomotion, vertical flight and snap turn each have their own toggle; speed and snap angle are adjustable.

## Next steps

0. **Before the Spire**: let the terrain editor paint into the emphasis volume and choose structures per region. Add structures for vaulting, timber framing and roof-tile coursing. Move strata into true 3D (world-y beds on any surface orientation) so carved rock and cliffs share one bedding plane.

1. Profile on a Quest 2 (GPU timer queries are already wired in), comparing forward, deferred and the hybrid.
2. Stroke stability: temporal hysteresis on root selection, or emit blades as world-space micro-cards snapped to the art grid in the geometry pass, so they're rasterised rather than searched.
3. Object-level LOD. Let distant structures (the whole castle) switch grammar tier as a unit, instead of per-pixel distance bands.
4. Mode 3: PNG tile import, so artists can paint the tiles and their LOD variants.
5. Make the environment maps writable from gameplay (footprints, scorch marks, trampled paths), and integrate the material editor and slot binding into the terrain editor; the library already round-trips as JSON.
6. Cascaded or per-region shadow maps and streamed environment maps for scenes larger than this 96 m test plot.

## Phase 3 — Artistic fidelity

Stage bits (uniform `uStages`, panel → Artistic intelligence): 1 structure · 2 hierarchy · 4 composition · **8 sculpture · 16 brushstrokes · 32 artistic lighting · 64 abstraction**. Default 127. Every stage can be switched off on its own; with bits 8–64 off, the renderer falls back to the round-2 grammar.

- **Sculpture (8)** — `sculpt()` in `shaders.js`: a persistent height field per stone (face form, per-edge bevel, eroded corners, depressions, chisel tooling, spalls, fracture plane), with an analytic gradient. It is evaluated at the art-texel centre, lit in the surface frame and quantised to ramp steps. It applies only when a stone covers 4 px or more on screen. No geometry displacement.
- **Brushstrokes (16)** — `src/brushes.js`: marks are authored as shading roles 1–7 plus a palette source. The data is packed into an R8 atlas with per-mark metadata. Placement rules live in `illustrateStones`, `stoneTail`, `artGrass`, `artWood`, `artWater` and `artOrnament`, and each mark has a structural anchor. Orientation is picked from 8 flips and rotations by the mark's `into` vector and the light. Brush marks apply only when a stone covers 8 px or more on screen. Import: Materials tab → PNG (grey = role) + JSON metadata; persisted in `localStorage['pixtura.brushes.v1']`.
- **Lighting (32)** — `lightValue` / `shadeSurface` / `atmos(col, dist, y)`:
  - sky-hued shadows that keep their luminance;
  - a warm key light;
  - stepped vegetation bounce;
  - contact shadows;
  - a lifted, stepped ambient term, so shadows keep their detail;
  - the top ramp index reserved for emphasised lit edges;
  - a ground-mist layer (`uHaze`: base height, thickness, overcast factor).

  The `TOD_ART` key frames (golden hour, violet dusk, moonlit night) and `applyOvercast` live in `materials.js`.
- **Abstraction (64)** — creases between same-material planes are drawn only where the two planes fall in different light, or where emphasis is high. Intra-plane tone flattens with distance and away from emphasis. Far masses collapse to 3 light bands.
- **Continuity** — structural coordinates are generated with the geometry: `loopU` (rectangles), the `quad({u0})` running perimeter on polylines and prisms (`spire.js` `wallRun` / `prism`), cylindrical rock UVs, and world-space bedding for terrain strata.
- **Scenes** — `buildSiteEnv(site)` builds environment maps for any scene. `Renderer.setScene()` swaps geometry and maps in place. `spire.js` builds the Spire section from shared primitives; its style is the `SPIRE_SLOTS` library bindings and authored emphasis, with no engine code.
- **Harness** — the Benchmark tab adds configurations P3 p0–p4, the cumulative current → all stages, plus a stereo metric: both eyes rendered in one call, matched through a texel-ID debug view (debug 9). Results are in `report/phase3.html`. All timings are SwiftShader (software) and relative only, not Quest measurements.
- **Reference image** — the Spire concept image was not available, so the stand-in principles are listed in the report.
