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


# Ink blots from the branch hierarchy vs leaf cards (benchmark)

Same SwiftShader caveat as above: relative numbers, not Quest numbers. 500 trees, 540 internal rows, same poses, geometry and
camera. `sumie_blots_lod135` chooses tree detail as if at 135 art rows. Raw data: `tools/sumie/results_blots.json`.

![glade](docs/sumie/glade_blots_abc.jpg)
![dense](docs/sumie/dense_blots_abc.jpg)
![trail](docs/sumie/trail_blots_abc.jpg)

Left to right: pixel art, sumi-e with leaf cards, sumi-e with blots from the hierarchy.

| pose | config | frame ms | foliage ms | bark ms | draw calls | triangles | marks drawn | stereo % | change % | flicker % |
|---|---|---|---|---|---|---|---|---|---|---|
| trail | pixel | 498 | 370.6 | 91.4 | 108 | 936,960 |  | 96.3 | 20.59 | 3.33 |
| trail | sumie_cards | 631.9 | 450.3 | 95.6 | 108 | 936,960 |  | 97.1 | 23.54 | 5.17 |
| trail | sumie_blots | 235.1 | 58.4 | 93.8 | 108 | 397,336 | 3209 | 98 | 16.47 | 3.56 |
| trail | sumie_blots_lod135 | 183.2 | 47.4 | 56.2 | 96 | 199,968 | 2163 |  |  |  |
| dense | pixel | 587.4 | 422.2 | 96.4 | 100 | 1,052,420 |  | 94.8 | 28.15 | 5.1 |
| dense | sumie_cards | 721 | 509.8 | 107.9 | 100 | 1,052,420 |  | 94.6 | 34.19 | 6.97 |
| dense | sumie_blots | 276.2 | 74.2 | 109 | 100 | 429,608 | 3203 | 95.6 | 25.32 | 4.49 |
| dense | sumie_blots_lod135 | 237.8 | 69.3 | 73.7 | 84 | 234,916 | 2538 |  |  |  |
| glade | pixel | 623 | 429.3 | 99.1 | 104 | 1,122,076 |  | 95.8 | 22.32 | 3.42 |
| glade | sumie_cards | 752.8 | 523.9 | 103.5 | 104 | 1,122,076 |  | 96.5 | 22.94 | 5.36 |
| glade | sumie_blots | 263.2 | 53.5 | 104.9 | 104 | 479,680 | 4430 | 97.4 | 19.2 | 4.46 |
| glade | sumie_blots_lod135 | 223.5 | 51 | 67.6 | 76 | 225,752 | 3535 |  |  |  |

`foliage ms` is the leaf-card pass for pixel art and ink cards, and the blot pass for blots (the card pass then costs under 1 ms).

## What this says

1. **This is the saving the hypothesis was looking for.** The frame drops 53–58% against pixel art and 62–65% against
   sumi-e with leaf cards. Foliage goes from 450–524 ms to 54–74 ms, 7–10 times cheaper. Triangles drop 57–59%.
   Draw calls stay the same (one blot draw replaces each leaf draw).
2. **The cost moved to the bark.** At 94–109 ms the bark pass is now the largest. It draws every limb down to twigs that
   the leaves used to hide and that a painter would leave out. The next step is the same idea for the skeleton: strokes for limbs
   from level 2 up, and bark geometry only for the trunk and primaries.
3. **Stereo is better** (95.6–98.0% matching, against 94.6–97.1% for ink cards and 94.8–96.3% for pixel art).
4. **More temporally stable than ink cards** (flicker 3.6–4.5% vs 5.2–7.0%). This is close to pixel art (3.3–5.1%): fewer, larger marks
   leave less to shimmer.
5. **Coarser LOD costs little more.** At 135 rows the frame drops another 14–22%, mostly in bark, while the image changes by 1.3–4.4%
   of pixels against blots at normal LOD.

## Known weaknesses (visual)

- The graded wash inside a blot reads a little like soft 3D clouds; real ink has harder wet edges and more dry-brush breaks.
- A clump very close to the eye becomes one large, pale, smooth shape. It needs to split into its tufts' dabs at close range.
- All broadleaf species share one blot vocabulary. Species character (long horizontal tiers for pine, drooping for willow) would
  come from the dab layout per species.
