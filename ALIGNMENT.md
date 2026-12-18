# Pixel alignment experiment (VR)

Exploratory. Nothing here replaces an existing path: head-aligned mode is the
current pipeline, and A/B/C output is pixel-identical to before.

## Question

In a headset the pixel grid is the display's grid, so it rolls, yaws and
translates with the head. Does anchoring the art cells elsewhere make the pixels
feel like a property of the world rather than a filter over the eyes?

## Modes (`S.align`, uniform `uAlign`)

| # | Mode | Cell defined by |
|---|------|-----------------|
| 0 | Head-aligned | the eye's framebuffer grid (current pipeline, A/B/C) |
| 1 | Gravity-aligned | direction from the cyclopean head: equal-elevation rings (`gravWorld`, world-fixed) or a de-rolled tangent plane facing the head |
| 2 | Ground-parallel | ray from the cyclopean head onto a horizontal plane 2 m below or above the head anchor; power-of-two cells, constant solid angle |
| 3 | World-space volumetric | a fixed 3-D lattice, power-of-two cells by distance; the cell centre is projected onto the visible surface's plane (no voxelisation) |
| 4 | Control | head-aligned cells at the same supersampled resolution, with the same silhouette rule |

Modes 1–4 render at `max(internal rows, alignSS × artRows)`, capped at the
display height and 1440 rows. They run the per-pixel resolve (pass 0), where
`alignRep(p)` returns the pixel `q` holding the cell's single sample:

1. Find the representative world point, on the pixel's own surface plane.
2. Project it into the current eye.
3. Keep `q` only if `sameSurface` holds (unless `alignSil`); otherwise `q = p`.

`shadeFull(q)` is still called from **one** call site, so the program size is
unchanged (page load ≈ 15 s in SwiftShader, as before). Both eyes share the
cyclopean head and derive cells from the same world point, so they pick the same
sample.

## Controls

- Panel: alignment menu, supersampling (1–4×), gravity world/de-rolled
  checkbox, "silhouettes follow cells" checkbox. Artistic resolution applies in
  every mode.
- Keyboard: G / Shift+G cycles modes.
- VR controllers:
  - right A / B: next / previous mode, with haptic pulses equal to the mode number
  - left X / Y: art rows −/+30
  - right stick click: silhouettes
- A badge (five squares plus an art-rows bar) is shown for 1.6 s after any switch.

## Debug views

- **11:** cell ids (hash colours; red = no placeable sample, the pixel shades itself).
- **12:** eye distance packed in 24 bits, used by the evaluation's reprojection.

## Evaluation (scratchpad `al_eval.js`)

- **Setup:** stereo pairs through `R.render` with IPD 64 mm, 92° FOV, 720×720 per
  eye, art rows 240, supersampling 3.
- **Metric:** for roll 4°, yaw 1.5°, strafe 3 cm, forward 5 cm and left→right,
  each left-eye pixel is reprojected through its depth (occlusion-tested), and
  the share of pixels whose colour changes by more than 12/255 is reported.
- **Reference ("floor"):** per-pixel shading at 720 rows with no cells.

Mean over castle, Spire and tree (% changed, lower is better):

| | stereo | roll | yaw | strafe | dolly |
|---|---|---|---|---|---|
| floor | 1.6 | 3.8 | 3.7 | 1.9 | 2.7 |
| head (current) | 3.9 | 10.1 | 9.1 | 3.6 | 4.6 |
| control | 3.8 | 9.6 | 8.8 | 3.5 | 4.5 |
| gravity (world) | 2.6 | 6.5 | 6.4 | 4.9 | 5.5 |
| gravity (de-rolled) | 3.8 | 4.6 | 8.8 | 3.6 | 4.6 |
| ground | 2.6 | 7.1 | 6.6 | 5.4 | 6.6 |
| volumetric | 2.3 | 5.8 | 5.6 | 2.6 | 3.5 |

## Findings

- **Volumetric** is the only mode better than the head grid in every motion
  and in stereo.
- **De-rolled gravity** removes roll only.
- **Gravity and ground** swim under translation.
- **Ground** turns walls into horizontal stripes near eye level and has the
  most unplaced samples (~4.6 %).
- **Residual cell flips** come from reading each cell's sample through the
  nearest internal pixel. Sampling the art texel at the world point (a
  texel- or cell-space shading cache shared by both eyes) would remove them,
  and most of the supersampling cost.
- **Level-of-detail anchor:** the 2 m anchor (`uLodOrigin`) re-selects
  art-texel levels over large areas when the head crosses a snap boundary. This
  is a strong, alignment-independent swimming source in VR; hysteresis is
  recommended.

## Open

- Not run in a headset; Quest performance at 810 rows per eye is unknown.
- De-rolled gravity's stereo score equals the head grid's; not yet explained.

## Roll correction (`S.deroll`, on in the Arcade stages)

Gravity cells need about 3 internal pixels per art pixel to be drawn tilted; at the 1–2× the Arcade runs at, they collapse
onto the display grid and tilt with the head (the "binoculars" effect). Roll correction removes the need:

1. `derollViews`: each eye gets a copy of its camera turned about its own axis by the head roll (cyclopean, the same for
   both eyes), so its rows are level with the horizon, and a frustum that is the bounding box of the rolled display. The
   rows scale with the box so an art pixel keeps its angular size.
2. `rollMask`: after each depth clear, the box corners the display never shows get depth 0, so no geometry is shaded there.
3. Present: each display pixel goes through the roll into the level image (nearest texel), so every art pixel reaches the
   display as a square tilted with the world.

Under 0.01° of roll the plain path runs (pixel-identical). Cost in SwiftShader at 440 rows: village +9 % at 15° roll (1.49× the
box), Ravine +14 % at 20° (the deferred resolve is not masked). Yaw and pitch still slide the grid a little: this fixes roll only.
Panel: "Pixels stay level when the head rolls". The stage log notes it and the current roll.
