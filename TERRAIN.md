# Pixtura terrain: volumetric world generator and map editor

Status: architecture proposal + technical prototype (brief steps 1–6). The full editor and generator UI (step 7) come next.

## 1. What exists today

### Pixtura
- `battlefield.js`: one heightmap (0.5 m grid, ±48 m) sampled by `H(x, z)`; the Forest Walk ground mesh, tree placement, understory,
  EnvWorld (hearing, sight, flow-field navigation, collision), gait, acoustics and ecology all assume **one surface per (x, z)**.
- `bfrender.js` bakes ground shading top-down (`GROUND_N` mip chain plus camera clip layers): also one surface per column.
- The classic mesh path (`renderer.js` `setScene`, `scene.js` `Builder`, 21-float vertices) draws **arbitrary triangles**. The
  `TERRAIN` material slot already shades per pixel by dominant axis (top / side projection, folded strata on walls) and picks
  rock (`CLIFF`) over grass by slope, so ceilings and cave walls come out as rock with no new shader work.
- Sky exposure is a top-down depth render (`renderTop`), and the sun has a shadow map: both are true 3D, so ground under an arch or
  inside a cave already reads as covered and in shadow.

### Dragon Emperor IV terrain builder (README builds 229–255 and `index.html`)
Worth reusing (as ideas and UI, not code):
- Tool set and feel: raise, lower, flatten, smooth, terrace, roughen, dig, tunnel, paint, water, drain; brush size and strength.
- A stroke aims at the surface **as it was when the stroke began**; pointing from inside the land passes through to the first ground beyond.
- Chunked meshes (48×48 tiles), strokes re-send only touched chunks, full rebuild only after the stroke.
- Pass-based seeded generation with per-pass seeds (land, trail, sculpt, river, nav, scenery, validation) and validation checks.
- Worlds made of blocks, autosave plus IndexedDB, VR builder board.

Why caves and arches did not work well (heightmap limits, confirmed in the code):
- `encCaveTunnel` builds a cave as a hard-coded box of quads (floor, two walls, ceiling) behind a "lip" cut into the hill;
  the inside is a separate 80×80 canvas reached through a portal (`encCaveEnter`). Not one continuous world.
- Tunnels store one roof layer per tile, so only two levels can overlap and branches cannot cross.
- `encCrag` push/pull moves heightmap vertices sideways for looks only; collision and placement still see the heightmap.
- Arches are short tunnel spans, with the same two-level limit.
- Undo clones the whole custom state (`encEdUndo`), so undo is bounded by cell count.

Conclusion: keep Dragon Emperor's tools, interaction and pass structure. Replace its storage with a 3D representation.

## 2. Representation: hybrid vs unified sparse volume

| | Hybrid: heightmap mesh + SDF patches | Unified sparse chunked SDF (chosen) |
|---|---|---|
| Caves, arches, overhangs, crossing tunnels | Only inside SDF patches | Everywhere, from the start |
| Seams | Heightmap-to-volume stitching (cracks, T-junctions, two normal sources) | One mesher; chunk seams are exact by construction |
| Sculpt from any direction / from inside a cave | Only in patches; a patch must be grown first | Everywhere |
| Collision, ground queries, AI | Two code paths | One field query |
| Memory | Smallest | Sparse: only chunks that hold surface store samples; solid or empty chunks are one byte |
| Lighting | Two meshes, two normal schemes | One mesh, normals from the field gradient |

The hybrid's only real advantage is memory on flat land. Sparse storage removes most of that. So: **one sparse volume**, with the
**heightmap kept as a generator layer**, not as geometry. Ordinary terrain is still authored and generated as a height field,
then turned into distance (`(y − h) / √(1 + |∇h|²)`) inside the volume. Layers that only make sense in 2D (moisture, drainage, erosion)
stay 2D; anything about shape goes through the volume.

### Field and chunks
- Signed distance `d(x, y, z)`: negative inside rock. Voxel 0.5 m; chunk = 16³ cells = 8 m.
- Stored per chunk as Int8 (`d / voxel × 32`, clamped to ±4 voxels = ±2 m): 4 KB per surface chunk. A chunk whose samples all clamp
  to the same sign is stored as one value. Precision at the surface is 1.6 cm.
- **Meshing: surface nets (dual contouring without QEF)**. One vertex per surface cell (the average of its edge crossings), one quad per
  sign-changing edge. Each edge belongs to the chunk holding its start sample, and both chunks read the **same stored samples** for
  the shared cells, so neighbours make the same vertex there: no cracks, no stitching, no skirts. Normals come from the field gradient.
  Surface nets gives smoother, lower-triangle meshes than marching cubes and has no ambiguous cases. A QEF (sharp edges) can be
  added per material later.
- Vertex ambient occlusion is computed from the field: occupancy sampled along the normal and in a few cone directions. Cave interiors
  and arch undersides darken without any lighting pass.

### Layers: everything is regenerable
The stored samples are a **cache**. Each chunk is rebuilt from these layers, in this order:
1. **Generation**: seed + parameters → height field (fractal, ridged, domain-warped noise, thermal erosion, drainage carving) plus
   3D ruggedness near steep ground.
2. **Features**: parametric volume operations, each with its own bounds and seed: `cave` (a chamber), `tunnel`
   (spline + cross-section), `arch` (rock fin minus a tunnel), `blob` add or subtract. They stay editable after placement.
3. **Sculpt**: a sparse per-chunk Int8 delta from brush strokes (raise, dig, smooth, add, subtract from any direction).
4. **Constraints**: locked regions (boxes) that keep their cached samples through regeneration and refuse edits; painted intents
   (mountain, forest, river, cave, clearing, road) that bias generation.
5. **Environmental data**: derived 2D/3D fields (below), regenerated from 1–3.
6. **Objects**: placed things (id, kind, transform, properties), independent of the game.
7. **Caches / bake**: chunk samples, meshes, AO. They can always be rebuilt and are never the source of truth.

### Dirty tracking
Each operation knows its bounds. An edit marks the chunks it touches (plus the one-voxel apron that meshing reads) **dirty for samples**.
A chunk with new samples marks itself and its 26 neighbours **dirty for meshing**, but only where the shared border actually changed.
Environmental layers depend on chunk columns, and grammars (later) depend on environmental cells, so the dependencies chain:
`params/feature/sculpt → samples → mesh + env → grammar → GPU`. Only dirty items are recomputed.

### Modes
- **Draft**: field, mesh and AO only (fast). This is the mode for sculpting and regenerating.
- **Populate**: environmental layers and grammars (trees, understory, scatter) over the dirty region.
- **Bake**: final meshes, sky/top map, impostor and visibility bakes, acoustics. Run on save or on demand, never during play.

## 3. Map format (game-independent)

```json
{
  "format": "pixtura.map", "version": 1, "units": "m", "up": "+y",
  "bounds": { "min": [-48, -16, -48], "max": [48, 32, 48] },
  "voxel": 0.5, "chunk": 16,
  "generator": { "seed": 7, "params": { "elevation": [0, 22], "mountains": 0.55, "ruggedness": 0.5, "water": 0.12,
                 "erosion": 0.4, "caves": 0.3, "geology": "layered" } },
  "features": [ { "id": "arch1", "op": "arch", "a": [x, y, z], "b": [x, y, z], "span": 7, "thick": 2.4, "seed": 3 },
                { "id": "t1", "op": "tunnel", "path": [[x, y, z], ...], "radius": [1.6, 2.2], "shape": "round", "op2": "sub" } ],
  "sculpt": { "encoding": "int8-delta-b64", "scale": 0.015625, "chunks": { "cx,cy,cz": "..." } },
  "constraints": { "locks": [ { "min": [..], "max": [..] } ], "paint": [ { "kind": "clearing", "points": [...], "r": 6 } ] },
  "objects": [ { "id": "o1", "kind": "tree.oak", "pos": [..], "rotY": 0, "scale": 1, "props": {} } ],
  "materials": { "default": "terrain.auto" }
}
```
Only the source layers are saved, so a map is a few KB plus its sculpt chunks. Caches are rebuilt on load. Draft takes well under a
second for the prototype map. A baked bundle can be stored separately for fast startup.

## 4. Environmental data layers (one interface)
`env.sample(name, x, y, z)` and `env.grid(name)` for: `elevation`, `slope`, `curvature`, `moisture`, `drainage`
(flow accumulation), `sun` (exposure to the key light), `wind` (exposure from the prevailing direction),
`geology` (stratum index plus soil depth), `waterDist`, `enclosure` (overhead cover, from the volume, so it is right
under arches and in caves). Grammars read only this interface. New grammars are out of scope for now.

## 5. Prototype (step 4–6)
`src/terrain/` — `noise.js`, `generate.js` (height field, erosion, drainage), `field.js` (layers, features, sparse chunks, sculpt,
queries), `mesh.js` (surface nets with seam ownership and field AO), `env.js` (data layers), `lab.js` (Terrain Lab scene, chunked GPU
upload, walking and collision, carve/fill edits, panel). Scene `?scene=terrain`.

The prototype map contains ordinary hills and valley, a **natural arch**, a **hillside cave** whose chamber connects to an
**interconnected tunnel** that branches and comes out on the far side of a ridge, and a blob overhang.

Verification and measurements: see the "Results" section below.

## 6. Results (prototype, step 5–6)
All timings below come from SwiftShader (software GL) in the test container. They show relative cost and correctness only.
**They are not Quest 2 numbers**; headset timings still have to be taken with the Quest test button.

**Build and memory** (`tools/terrain/core_t.mjs`, 96 × 48 × 96 m map, 0.5 m voxels)
- Generation 96 ms; evaluate 864 chunks 688 ms; mesh 919 ms (with field AO).
- 358 stored chunks + 506 uniform; 1.4 MB of samples.
- 104,703 shared vertices, 192,360 triangles: 10.6 MB indexed (non-indexed would be 46.2 MB). After a full regenerate and compaction: 17.1 MB.

**Seams and winding**
- 0 open edges inside the world border.
- 2,201 over-shared edges: known surface-nets non-manifold cases. They are invisible and do not leak.
- 0.8% of triangles disagree with the field normal (near-degenerate quads).

**Collision**
- Walk test mouth → chamber → east exit: 241 steps, ground found on every step, largest step 0.28 m, head clearance ≥ 0.73 m. Junction → north exit OK.
- Desktop walk reaches the chamber and the tunnel with 0 frames inside rock.
- VR step: a slope limit stops wall climbing. The wall stops the player at x −14.64; 0 frames inside rock.

**Lighting** (mean luminance, deferred, after the grass fix below): start 125, arch 127, cave mouth 124, cave chamber 53,
tunnel 99, overview 147. The cave is darker because enclosure AO and the 3D shadow map both see the rock overhead. Ground with
no open sky above it (cave and tunnel floors, under the arch) is bare earth and stone, not grass (`scene.roofBare`, terrain only,
because tree canopies would also count as a roof).

**Stereo**: left and right eyes have mean luminance 109 / 108.8 and differ in 8.2% of pixels (parallax only, no eye-only artefacts).

**Localised editing**
- Carve: 12 chunks evaluated, 8–10 re-meshed, about 52–62 ms, 403 KB uploaded, pixels change only inside the edit box. Undo restores the frame exactly (0 pixels differ). Sculpt smoothing: about 19 ms.
- Regenerate 20 m around the aim: 180 chunks evaluated, 72 re-meshed, about 245 ms. Points far away stay untouched.
- Full regenerate with a lock (seed 99, mountains 0.8): 864 evaluated, 442 re-meshed, about 1.3–1.5 s. Locked samples kept 40/40.
- Save 44 KB (103.6 KB with 32 frozen lock chunks). Reload gives 0 chunks that differ.

**Frame time** (SwiftShader, stereo): start 118 ms, chamber 103 ms, overview 138 ms; 214k triangles.

**Regressions**: Forest Walk image hashes are identical before and after; the smoke and Zombie Lab tests pass.

**Fixed: black grass.** The first Quest run showed large near-black areas. Cause: the material library had two entries
named `meadow`. The grass slot's material (`meadow`, a grass variant) was replaced by the understory overlay palette of the same
name, which has no shading parameters. Grass therefore had a light ramp of 0 and always used its darkest colour. This had been
there since the first commit; it also blackened the castle's grass. The Forest Walk never showed it because its ground uses another
path. Fix: the slot material is now `meadowGrass`. Saved material settings that point a slot at an overlay palette fall back to the
default when they load. Forest Walk and Zombie Lab images are unchanged (identity hashes equal).

### Trees
The Terrain Lab uses the Forest Walk's tree system unchanged: the same prototypes (broadleaf plus Douglas fir, spruce and
ponderosa), the same placement (`placeBiome`, with an extra site test), and the same instancing, culling and LOD.
`buildTreeStand` in `battlefield.js` is the entry point for another terrain. It is not a new grammar.
- **Where trees stand** (`treeOk` in `lab.js`): only on the top surface where it is the generated ground. That rules out arch
  tops, carved openings and ledges. The ground must also be gentle (normal y ≥ 0.86) and above water, and off the path, the
  clearings and the viewpoints, with 3 m kept clear around the arch, the cave mouth and blob features. No tree grows in a
  cave or under the arch.
- **Rendering**: the tree pass draws the indexed terrain as its ground. Trees cast shadows but are left out of the sky-exposure
  map, so grass under trees stays grass while cave floors go bare. "Direct" surface textures stay off here (`scene.noDirect`):
  they bake the ground from a heightmap, which cannot represent caves.
- **Edits**: after any edit, trees over the re-meshed chunks are re-seated on the new surface, or hidden if their spot is no
  longer valid (a carve under a tree hides it; undo brings it back). A whole-map regeneration or a loaded map places a new
  stand with the same prototypes, so nothing is rebuilt on the GPU (94 trees in 212 ms here).
- **Walking**: trunks block the player (a circle of 0.3 m + 0.28 m × tree scale).
- **Amount**: the Trees slider in the Terrain panel, or the left thumbstick click in VR, steps through 0, ¼, ½ and all.
- **Measured** (`tools/terrain/trees_t.js`, SwiftShader): 94 trees, 15 prototypes, built in 3.3 s on this machine (longer on the
  Quest); 0 trees off the surface after a regeneration; trunks stop the walker exactly at their radius. At the start view
  the trees add about 120–240k triangles (both eyes) and 60–100 draw calls. Quest frame time with trees is not measured yet.

### Chunk culling
Each frame, every terrain chunk's box is tested against both eyes' view frustums. Only chunks inside either eye are drawn, as
merged index ranges in one `WEBGL_multi_draw` call (a plain loop of draws where the extension is missing). Chunks are laid
out in the shared buffer in 3D Morton order, so neighbouring chunks sit next to each other and merge into few ranges. Shadow
and sky-exposure maps still draw everything. The Terrain Lab panel has a "Draw only chunks in view (culling)" switch, and the HUD shows
"chunks N/M in K ranges". `tools/terrain/cull_t.js` checks every preset with culling off and on:

| preset | triangles off → on | chunks drawn | ranges | stereo frame |
|---|---|---|---|---|
| start | 583k → 340k (−42%) | 114/205 | 101 | pixel-identical |
| arch | 600k → 342k (−43%) | 109/205 | 95 | pixel-identical |
| mouth | 562k → 269k (−52%) | 88/205 | 79 | pixel-identical |
| chamber | 499k → 116k (−77%) | 37/205 | 36 | pixel-identical |
| tunnel | 600k → 258k (−57%) | 62/205 | 52 | pixel-identical |
| overview | 619k → 491k (−21%) | 169/205 | 148 | pixel-identical |

Triangle counts include the trees, which have their own culling. SwiftShader frame time barely moves (for example
644 → 622 ms in the chamber), because SwiftShader is bound by pixel work, not vertices. The Quest's GPU spends a larger
share on vertices, so the gain there should be bigger, but it is not measured yet.

### World edge (backdrop)
The map is 96 m square; beyond it the Quest showed the empty cream sky colour. The Terrain Lab now draws a static backdrop
mesh (`backdropMesh` in `src/terrain/lab.js`) out to 360 m: the generator's own height field on a coarse grid, rising into
ridged hills past 90 m so the horizon has a skyline. It is not voxels, cannot be edited and is never culled; it is rebuilt
on Regenerate and on load.

- Seam: the border row copies the real surface height sampled 5 cm inside the edge every 0.5 m (median difference 0,
  extremes −0.52 / +0.35 m); the row 1 m inside sits 1.5 m below the real ground, so it never pokes through (0 of 1508
  checked points).
- Cost: about 11,400 triangles in one static range (the chunked map is 300k–600k).
- The sky map counts points outside ±48 m as open sky and the shadow map counts them as lit, so the hills are not dark.
  This is gated on the Terrain Lab's sky settings; Forest Walk renders bit-identically (33 identity hashes).
- `buildTerrainScene({ backdrop: false })` turns it off.

### Next steps
1. Measure culling on the Quest (toggle in the Terrain Lab panel).
2. LOD for far chunks (1 m voxels, with skirts or transvoxel-style seams).
3. Bake: refresh AO in neighbouring chunks after edits; QEF vertex placement (dual contouring) for sharp edges.
4. Water shading for wide lakes; the prototype map uses water 0.
5. VR editing (the right trigger is taken by Space Warp, so use another binding).
6. Full editor UI (step 7): top-down view, free-fly camera, brush strength and falloff, raise/lower/flatten/terrace, tunnel-spline
   tool, constraint painting, layer views, Draft/Populate/Bake.
