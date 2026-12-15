# Cached artistic shading — proof of concept

The Tree Lab tree, with fixed lighting and no wind. Each art texel's grammar result is computed once, stored on the GPU, and looked up from every view and both eyes. Gravity, ground and volume pixel alignment are preserved.

## How it works
- **Table.** A GPU hash table of 1024² slots:
  - `cache.color` (RGBA8): colour plus palette index.
  - `cache.key` (RGBA32UI): substance slot, level of detail, texel coordinates, and a coarse world cell.
  - Four probes per lookup; about 20 MB.
- **Request pass** (`CREQ_FS`).
  - Visits every `S.cacheStride`-th pixel (default 2, jittered over 4 frames).
  - Finds the pixel's aligned sample and looks up its texel key.
  - Writes the target slot and the sample pixel for each texel that is missing.
- **Fill pass** (`CUPD_VS` / `CUPD_FS`).
  - Draws one `gl.POINT` per request at its slot.
  - Runs the unchanged grammar (`shadeFull`, single call site) and writes the colour and key.
  - This is a GPU-only scatter, since WebGL2 has no compute shaders or atomics. There is no CPU readback.
- **Cached resolve** (`CACHE_FS`).
  - Does the alignment and the lookup.
  - Outline, haze and screen-space grass blades still run every frame.
- **Clearing.** The cache clears only when a shading input changes: time of day, materials, art rows, internal rows, the scene, or a tree rebuild (`S.cacheScene`). Camera and head motion never clear it.

## Controls
- **Render panel checkboxes:** "Cached artistic shading" and "Frame-rate meter".
- **Debug view 15:** cache hit (green) or miss (red).
- **VR:** left stick click toggles the cache; left grip toggles the meter.
- **Settings:** `S.cache`, `S.cacheDim` (1024), `S.cacheStride` (2), `S.meter`.
- **`S.gpassProbe`:** a timing-only probe that skips the material gather in the G-pass. Its output is not a valid image.

## Findings (SwiftShader; relative only)
- **Fidelity.**
  - 0.13 % of pixels differ from per-pixel gravity mode (bark only, from view-dependent terms frozen at the first view).
  - Stereo, roll, yaw, strafe and dolly scores are identical.
- **Grammar evaluations per frame.**
  - Per pixel: 1.46 M at 810 rows.
  - Cached, at rest: 0.
  - On a first walk: about 1–5 k texels per frame.
  - Repeating the same path: about 100 texels per frame.
- **Working set over an orbit, approach and head rotation:** about 280 k texels.
- **Fallback bands while texels fill:** 0.8 % of pixels at stride 2, 0.02 % at stride 1.
- **Frame time, gravity mode at 810 rows:**

  | View | Per pixel | Cached | Change |
  |---|---|---|---|
  | Far | 463 ms | 449 ms | −3 % |
  | Near | 1201 ms | 1215 ms | ≈ 0 |

  Stride 1 is slower than per-pixel shading.
- **Why the gain is small.**
  - The G-pass, at 9× the pixels, dominates.
  - About 60–70 % of the G-pass is the per-fragment material `gather()`, including leaf-card overdraw (probe: 212 → 82 ms far, 936 → 277 ms near).
  - Screen-space grass blades take about half of the cached resolve.
- **Next step the data suggests:** cache `gather()`'s per-texel work as well, and make the G-pass a thin visibility pass.

See `report/cache.html`.
