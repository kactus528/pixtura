# Sumi-e vs pixel art: first measurements (prototype)

**All timings are SwiftShader (software GL in a headless browser) and are relative only. They are not Quest 2 numbers.** On SwiftShader,
fragment arithmetic and overdraw dominate. The Quest 2 is also fragment-bound, but its balance between arithmetic, texture reads and
bandwidth is different. Treat the ratios as a hint and confirm them in the headset.

Setup: Forest Walk, 500 trees, poses `trail`, `dense`, `glade`. Two eyes of 1440 x 1584 output, internal rows 540 and 810
(identical for both grammars), same geometry, frozen clock. Pixel art uses its Forest defaults (gravity-aligned cells,
270 art rows). Sumi-e uses the defaults in `SUMIE.md`. Raw data: `tools/sumie/results_prototype.json`.

## Images (left eye, 540 internal rows)

![trail](docs/sumie/trail_pixel_vs_sumie.jpg)
![glade](docs/sumie/glade_pixel_vs_sumie.jpg)
![dense](docs/sumie/dense_pixel_vs_sumie.jpg)

Aggressive LOD (left to right: pixel art, sumi-e at normal LOD, sumi-e with trees chosen as if at 135 art rows):

![lod](docs/sumie/trail_lod.jpg)

## Results

| pose | config | rows | ms | leaves ms | present ms | dc | tris | tex MB | stereo % | change % | flicker % | vs normal LOD (% px) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| trail | pixel | 540 | 525.7 | 381.3 | 35 | 108 | 936,960 | 125.1 | 96.3 | 20.59 | 3.35 |  |
| trail | sumie | 540 | 642.2 | 459.2 | 48 | 108 | 936,960 | 125.1 | 97.1 | 23.56 | 5.15 |  |
| trail | sumie_lod135 | 540 | 457.1 | 317 | 48.7 | 96 | 442,100 | 125.1 |  |  |  | 4.86 |
| trail | sumie_lod90 | 540 | 420.1 | 280 | 47.6 | 70 | 261,384 | 125.1 |  |  |  | 12.87 |
| trail | pixel_lod135 | 540 | 344.4 | 232.3 | 35.2 | 96 | 442,100 | 125.1 |  |  |  | 2.65 |
| trail | pixel | 810 | 706.8 | 504.6 | 33.7 | 108 | 936,960 | 142.8 | 97.4 | 20.59 | 3.36 |  |
| trail | sumie | 810 | 840.9 | 609.1 | 48.8 | 108 | 936,960 | 142.8 | 97.4 | 25.24 | 6.07 |  |
| dense | pixel | 540 | 608.8 | 438.1 | 35.7 | 100 | 1,052,420 | 125.1 | 94.8 | 28.2 | 5.1 |  |
| dense | sumie | 540 | 728.7 | 524.8 | 47.7 | 100 | 1,052,420 | 125.1 | 94.6 | 34.19 | 6.97 |  |
| dense | sumie_lod135 | 540 | 556.8 | 386.9 | 49.3 | 84 | 587,128 | 125.1 |  |  |  | 4.53 |
| dense | sumie_lod90 | 540 | 503 | 341.6 | 50.1 | 82 | 391,332 | 125.1 |  |  |  | 11.39 |
| dense | pixel_lod135 | 540 | 444 | 303.8 | 34.5 | 84 | 587,128 | 125.1 |  |  |  | 3.46 |
| dense | pixel | 810 | 832.5 | 579.3 | 33.8 | 100 | 1,052,420 | 142.8 | 96.7 | 28.17 | 5.07 |  |
| dense | sumie | 810 | 988.9 | 698.5 | 47 | 100 | 1,052,420 | 142.8 | 96.3 | 35.22 | 7.35 |  |
| glade | pixel | 540 | 621.7 | 444.8 | 35 | 104 | 1,122,076 | 125.1 | 95.8 | 22.32 | 3.42 |  |
| glade | sumie | 540 | 737.3 | 540 | 46.7 | 104 | 1,122,076 | 125.1 | 96.5 | 22.94 | 5.36 |  |
| glade | sumie_lod135 | 540 | 504.3 | 348.7 | 45.1 | 76 | 498,152 | 125.1 |  |  |  | 4.63 |
| glade | sumie_lod90 | 540 | 458.9 | 330.4 | 48.4 | 54 | 371,792 | 125.1 |  |  |  | 14.03 |
| glade | pixel_lod135 | 540 | 405.3 | 285 | 33.9 | 76 | 498,152 | 125.1 |  |  |  | 3.67 |
| glade | pixel | 810 | 805.5 | 552.5 | 32.4 | 104 | 1,122,076 | 142.8 | 97.2 | 22.3 | 3.43 |  |
| glade | sumie | 810 | 1030.7 | 703.3 | 48.7 | 104 | 1,122,076 | 142.8 | 97.2 | 24.09 | 5.88 |  |

`ms` = whole frame (median of 5, synced). `leaves` and `present` are per-pass segments. `vs normal LOD` = % of pixels whose
luminance changes by more than 24/255 against the same grammar at its normal LOD.

## What this says

1. **The hypothesis does not hold for this prototype: sumi-e is 19–28% slower, not faster.** Draw calls, triangles and memory are
   identical by design, because it reuses the same geometry. The difference is all in fragments: the leaf pass (+20%) and the
   bilinear present (+13 ms).
2. **The marks were not the cost.** The first version computed all its noise per fragment. Baking it into a 256 x 256 texture
   (one read gives four noises) changed the frame time by less than 3% (within noise). The cost is in the work both grammars share: leaf-card
   overdraw is about 70% of the frame in both, and sumi-e still does the same texel reads per fragment plus its own.
   The blot carving discards fragments only *after* that work, so carving away paper saves nothing.
3. **Stereo consistency is the same** (94.6–97.4% matching pixels in both). The paper texture defined on view directions shows
   no disparity problem in this metric.
4. **Temporal stability is somewhat worse.** About 1.5–2.5 points more flicker (5.2–7.4% vs 3.4–5.1%) and more change between frames. The
   likely sources are the blot carving and the brush-edge wobble on small, distant cards, where the noise is finer than a pixel.
   Next step: fade both out by projected size, not only by distance.
5. **More aggressive LOD: a qualified yes.** With trees chosen as if at 135 art rows, sumi-e drops 44–56% of its triangles and
   24–32% of its frame time. By the pixel metric it changes *more* than pixel art does at the same LOD (4.5–4.9% vs 2.7–3.7% of pixels).
   By eye the two sumi-e images are hard to tell apart (image above): the trees that change are in the mist, at low ink contrast.
   That frame is 8–19% faster than **pixel art at its normal LOD**. At 90 rows the change is visible (11–14% of pixels).
   Pixel art at 135 rows is cheaper still. Whether its change is as easy to accept in pixel art is the question for the headset.

## Where the savings would have to come from

Sumi-e only saves cost if it draws **less**, not if it draws the same things differently:

- **Fewer, larger foliage pieces.** Draw ink-blot clusters (the existing cluster and vector-impostor levels) at every distance
  instead of individual leaf cards near the viewer. Leaf cards are about 70% of the frame, and the style wants clumps, not leaves.
- **Carve before the texel read.** Move the blot test ahead of `surfTexel` (as `earlyCut` does for pixel art), so paper costs nothing.
- **Mist as a cut-off.** Beyond the distance where ink has faded to under 3%, draw nothing and leave paper. This is a shorter far
  plane for trees that the style itself justifies.
- **Lower internal rows.** Soft ink edges and bilinear upscaling may tolerate fewer rows than pixel art, which shows every pixel. This is
  the most likely real saving on the Quest, and it can only be judged in the headset.

## Limits of this test

- SwiftShader timings, not the Quest. The Quest's tiled GPU may weigh the bilinear present and texture reads differently.
- Pixel-difference metrics are crude stand-ins for "noticeable"; the images are the better guide.
- Water is not covered (the Forest Walk has none). Stone is the steep terrain only; the forest has no separate rock meshes.
