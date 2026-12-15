# Baked surface textures (Tree Lab experiment)

Arch `baked` (material grammar mode only). A conventional forward pass reads art
texels baked once, and reproduces gravity-aligned pixels without the G-buffer.

## How it works
- **Bake** (`renderer.js` `bakeStep`):
  - 288 views around the orbit target: radii 2.5–20 m × 12 azimuths × 2 elevations × in/out.
  - Each view runs `gather` + `shadeSurface` per fragment (`BAKE_FS`), then point-scatters colours into an
    8×8-texel page atlas (2560², RGBA8) keyed by a page table (320², RG32UI, 8 probes).
  - Progressive: `S.bakePerFrame` views per frame (default 4).
  - Restarts when shading inputs, the scene or the sun change. Sky: equirect baked once.
- **Draw** (`BAKED_FS`):
  - Takes the `dirCell` direction from the head and intersects it with the fragment's plane.
  - Lean `artCoord` at that point, then page lookup, atlas texel, then haze.
  - Misses: retry ±1 level, borrow a neighbour texel in the page, else a flat palette colour.
- Probes (`S.bakedProbe`, uniform `uProbe`): 1 projection only, 2 no retry, 3 coords only, 4 coords + one direct atlas read.

## Results (SwiftShader, relative only)
- **Cost** (ms per stereo frame, 810 rows, far / near):
  - conventional 170 / 907
  - deferred gravity 460 / 1173
  - cached gravity 433 / 1175
  - baked 570 / 2577
- **Projection** alone adds +43 / +95 over a plain raster pass (83 / 194).
  - With one direct texture read: 180 / 641, about conventional cost.
  - The hash/page lookup is the dominant cost.
- **Quality:** 8.1 % pixel difference vs deferred gravity, 1.9 % fallback. No outlines or grass blades; view-dependent terms frozen.
- **Stability:** stereo 98.9 % and roll 97.5 %, versus 96.9 % and 93.9 % for deferred gravity.
- **Memory:** ≈ 46 MB.

## Next step
Assign each surface a fixed atlas region at mesh build time, so the lookup is one direct read.

Report: `report/baked.html`.

# Follow-up: direct surface textures (arch `direct`)

Every branch and leaf card has a fixed texture address assigned when the tree is built (`layoutSurfaces` in `botany.js`).
- **Atlas:** one 2048² atlas with 6 mips (mip = art level).
  - Leaf card i: a 16×16 cell from its instance index.
  - Branch: a 32-aligned rectangle; its address is passed per vertex at attribute location 11.
- **Ground:** one 1024² layer per art level, centred on the tree.

## Bake
- `SBAKE_FS` with `DIRECT_VS` (`uBakeTo`) rasterises each surface straight into its texels.
- 12 steps: 6 atlas mips and 6 ground layers. `SDIL_FS` adds a 3-texel border around branch coverage.

## Runtime
- `DIRECT_FS`: gravity cell → plane point → `artCoord` → one `texelFetch`.
- Leaves with silhouettes at internal rows read a second texel for coverage.

## Results (SwiftShader, 810 rows, ms per stereo frame, far / near)
| Mode | Far | Near |
|---|---|---|
| Conventional | 168 | 593 |
| Deferred gravity | 444 | 1143 |
| Cached gravity | 454 | 1196 |
| Direct | 186 | 730 |
| Direct, silhouettes follow cells | 163 | 591 |

- **Projection alone:** +35 / +99 over the raster floor (67 / 106).
- **Quality** (pixels differing vs deferred gravity / pixels missing):
  - far: 5.9 % / 0.06 %
  - near: 2.4 % / 0.002 %
  - paged bake for comparison: 8.1 % / 1.9 % far, 37 % / 34 % near
- **Bake:** 12–14 s (vs 70–110 s for the 288-view bake).
- **Memory:** ≈ 56 MB.

Report: `report/direct.html`.
