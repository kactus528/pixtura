# Battlefield Lab (Phase 1: environmental scalability)

Scene `battlefield` (`?scene=battlefield`). Every other scene and mode is unchanged.
Report: `report/battlefield.html`.

## Files
- `src/battlefield.js`: terrain, paths and clearings, placement, the six prototypes, atlas layout, presets.
- `src/bfrender.js`: installed into `Renderer`. Culling, tiers, instanced draws, atlas and ground bake.
- `src/bflab.js`: the Battlefield panel.
- Shaders (`src/shaders.js`):
  - `BF_VS`: instancing; the mirror and turn transform.
  - `BF_DIRECT_FS`: the direct shader with per-instance scale and tint, and the ground layers.
  - `BFG_FS`: the analytic ground bake from the heightmap.

## Design
- **Terrain:**
  - ±48 m, heightmap on a 0.5 m grid, 96×96 ground mesh.
  - Paths dip 0.12 m and clearings are flattened.
  - Wear comes from path distance and clearings (`site.wear`).
- **Placement:**
  - Seeded, so each smaller population is the first n trees of the 500.
  - Trees keep at least 2.8 m apart and stay off paths, clearings, slopes and edges.
- **Prototypes:**
  - 6 prototypes: 3 shapes × 2 seeds, grown with the Tree Lab grower (approach D).
  - Cards are shuffled so any prefix is an even thinning.
  - Tiers come from `thinRings` and `barkMesh(sidesK)`.
- **Atlas:** 4096×1536 with 6 mips.
  - Leaf cells first: 256 columns, cell = global card index.
  - Then the bark rectangles, shelf-packed and 32-aligned.
- **Instance variation** (same texels for every instance):
  - scale 0.82–1.22;
  - mirror across the vertical sun plane, so baked light stays valid;
  - turn ±0.5 rad;
  - foliage tint.
- **Tiers** (distance ÷ scale, from the head, so both eyes agree):
  - under 16 m: everything;
  - 16–42 m: levels ≤ 2, 60 % sides, 34 % cards;
  - beyond 42 m: levels ≤ 1, 45 % sides, 12 % cards, no roots.
  - Card size is scaled by 1/√fraction to keep crown coverage.
- **Culling:** CPU per tree, against both eyes' frustums, once per frame.
  - Draws are grouped by (tier, prototype), nearest tree first.
  - Bark: one `drawArraysInstanced` per group.
  - Leaves: one per group, with instances = trees × cards; card data comes from an RGBA32F texture.
- **Bake (direct mode):**
  - 36 atlas steps: each prototype alone at the bake origin, with its own shadow map, into a scratch chain, then dilated into the atlas.
  - Then 6 ground steps: 4 static levels and 2 fine layers that follow the head and are refreshed in strips.
  - The ground steps use the whole population's shadow map.
  - A population change re-bakes the ground only.
- **Toggles:** `S.bfOpt` — ground, bark, leaves, sky, cull, lod, inst, vary, sort.
- **Stats:** `R.dc` (draw calls), `R.tris`, `R.bfStats`, `R.texBytesEstimate()`, `R.bfTexBytes()`, `R.gpuMs` (only where a timer is available).

## Results (SwiftShader, relative only; see the report)
- Direct ≈ conventional (+5–9 %); deferred gravity costs 1.3–3.8× as much.
- 500 trees, elevated view: 1057 ms per stereo frame, 62 draws, 1.0 M triangles.
- Leaf cards are ~75 % of the frame. Tiers save 3.4×, and culling up to 2×.
- Instancing gives no gain in SwiftShader, but cuts draws from 1,622 to 62.
- Baked art: 53 MB for any population.

## Limits
- No tree-to-tree shadows on trees.
- Fixed sun.
- Tier pops.
- No wind, outlines or strokes in direct mode.
- The map ends at 48 m.
- No paged bake in this scene.
