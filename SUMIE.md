# Sumi-e grammar (ink wash): an experiment

Pixtura was built around one artistic discipline: pixel art. This experiment adds a second, **sumi-e** (Japanese ink wash
painting), as an optional mode for the Forest Walk. It is written as a separate grammar on the same engine: the same scene,
geometry, culling, tiers and baked surfaces, with a different set of rules for turning a surface into marks.

Turn it on with **Render → Artistic grammar → Sumi-e**, or open the page with `?scene=forest&style=sumie`. Pixel art is
untouched: with the mode off, every frame matches the pixel-art build exactly (Forest identity check, 33 frame hashes).

## The hypothesis

Sumi-e could cost less than pixel art and still feel immersive in VR, because the style itself:

- leaves most of the picture as **unpainted paper** (negative space is part of the composition);
- **dissolves distance** into mist, so far geometry needs only a pale silhouette;
- describes a form with **a few marks**, not a full surface;
- has **no pixel grid** to keep aligned with the world, so it needs no alignment or roll-correction passes.

## Grammar

Each rule reads the information Pixtura already has for a surface: its role (ground, bark, foliage, plant), its baked value
(the luminance of the texel the pixel-art path would have shown), its geometry (normal, growth direction, distance) and
the sun. It writes one quantity, **ink amount** (0 = paper, 1 = black ink). The only other colour is a vermilion accent.

| Role | Sumi-e convention | How it is drawn |
|---|---|---|
| **Bark** | Directional dry-brush marks that follow the growth of trunks and branches | Streaks of noise stretched along the limb's arc length (u) and fine across it (v): where a streak is high, the brush ran dry and paper shows. The lit flank is a lighter, drier stroke. A contour darkens the limb's silhouette (normal at a grazing angle to the view). |
| **Foliage** | Irregular ink-blot clusters, varying density, deliberate gaps | The baked leaf masses become blots in three tones (dark, mid, pale wash). Noise moves the tone boundaries so clusters are uneven. The lightest, sunlit leaves are **left unpainted**: gaps in a crown are negative space. Square texel edges become ragged blot edges (see *brush edge* below). |
| **Stone** | Angular brush marks, diluted washes, selective contours | On steep ground: flat facets (the mesh's own triangle normals) in two or three tones by how they face the sun, darkest on the shadow side. Flat ground keeps the pale wash. |
| **Grass and plants** | Sparse, tapered calligraphic strokes | The understory's tufts in ink. About half of them are left out, chosen per plant, so the ground reads as a few strokes, not a carpet. |
| **Flowers** | The one accent colour | Saturated understory colours (flowers) become vermilion. |
| **Terrain** | Broad washes, detail only where it matters | Two scales of slow noise in world space make the wash. Dark baked detail (shade, debris) adds ink only near the viewer. |
| **Water** | Minimal directional strokes and unpainted paper | Not in this prototype: the Forest Walk has no water. The rule would be: paper, plus a few horizontal strokes from the reflected value. |
| **Atmosphere** | Ink dilutes with distance; distant forms dissolve into the paper | Ink amount falls off with distance (scale `mist`), faster near the ground, so far trees lose their bases in low mist first. Mark detail (dry-brush gaps, blot variation) fades out before the tone does (scale `lod`). |
| **Sky** | Paper, distant mountains, the sun | Paper with two ranges of far mountains as graded washes, darkest at the ridge and fading downward into mist, and a vermilion sun. |
| **Paper** | Subtle, stable texture | A faint mottle plus fibres, defined on the **view direction** (a sphere around the head). It is the same in both eyes and fixed to world directions, so it does not swim when you turn and has no stereo disparity. |

### Brush edge

Pixel art shows texel squares on purpose. Ink should not. The ink program moves each surface's texture coordinate by a smooth
noise about one sprite texel wide **before** the texel lookup. That bends square coverage edges into ragged blot edges.
The noise is fixed to the surface (it moves with it, the same in both eyes), so it does not flicker or swim. It costs two
value-noise lookups per fragment.

### What the grammar does *not* do

It renders the **appearance** of ink, not ink. There is no fluid, diffusion, wet edges or paper absorption. There is no blending
or transparency: every mark is opaque ink or paper, written in one pass with the depth test.

## How it maps onto the engine

```
geometry, culling, tiers, clusters, impostors, understory   (shared, unchanged)
baked surface atlas, ground layers                           (shared, unchanged)
fragment program:   pixel art: palette + gravity cells + leaf brush        sumi-e: ink grammar (sumie.js)
sky:                baked sky                                              paper, mountains, sun
present:            nearest neighbour                                      sharp upscale (or bilinear)
alignment / roll:   gravity cells, optional roll correction                none (no pixel grid)
```

The ink program is built from the pixel-art direct program's source with four hook replacements (in `src/sumie.js`).
Coverage, cut-outs, tiers and draw calls therefore stay the same, so a comparison measures only the grammar. Other
disciplines (woodcut, watercolour, line drawing) could be added the same way: a role-by-role function from the shared
surface information to marks, plus a sky and a present filter.

## Controls (uniforms, `S.ink`)

| Key | Meaning | Default |
|---|---|---|
| `density` | overall ink amount | 1 |
| `mist` | distance at which ink dissolves (larger = clearer far trees) | 1 |
| `lod` | distance at which mark detail drops out | 1 |
| `grain` | paper texture strength | 1 |
| `S.inkUpscale` | `sharp` (flat pixels, one blended display pixel at each border), `soft` (bilinear), `nearest` | `sharp` |

## Testing

`tools/sumie/compare_t.js` renders pixel art and sumi-e on the same camera poses, with the same geometry and the same internal
rows (540 and 810). It measures frame time, draw calls, triangles and memory. Stereo consistency is measured by reprojecting the left
eye into the right with the distance buffer and counting matching pixels. Temporal stability is measured on a slow walk (3 cm per frame):
the share of pixels that change, and flicker (pixels that differ from both neighbouring frames while those agree). It also renders
sumi-e and pixel art at a more aggressive tree LOD and reports how much the image changes. `tools/sumie/shot_t.js` writes quick
side-by-side images. Results and their limits are in [SUMIE_RESULTS.md](SUMIE_RESULTS.md).
