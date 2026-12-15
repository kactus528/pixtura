# Rendering resolution vs artistic resolution

The question: can pixel art remain Pixtura's artistic language without imposing one coarse pixel grid on the
whole image? Before this study, a single number (`pixelHeight`, the internal rows) controlled six things at once:

| Thing | How it depended on the rows before |
|---|---|
| Framebuffer / G-buffer size | directly |
| Art-texel density (world texels per metre, LOD level L) | chosen so one art texel ≈ one framebuffer pixel |
| Leaf-sprite LOD level | same rule |
| Stroke-root cell (where world-rooted marks such as grass may root) | ≥ 1 framebuffer pixel |
| Screen-space marks (grass blades, water glints, outline width, sky dither) | 1 framebuffer pixel each |
| Silhouette resolution | framebuffer pixel |

So raising the rows did not only sharpen the image. It **changed the artwork**: finer art texels, a deeper level
of the hierarchical masonry grammar, thinner outlines and smaller blades. A720 is a different painting from A270,
not a sharper copy of it.

## The independent parameters (Render tab → "Resolution approach" and the sliders below it)

| Parameter | Uniform / setting | What it controls |
|---|---|---|
| Internal rendering rows | `S.pixelHeight` | G-buffer: geometry, visibility, depth, silhouettes (B, C) |
| Artistic resolution | `S.artRows` → `uArtPix` | World-space art-texel density and leaf-sprite LOD (via the *artistic* pixel angle, not the framebuffer's) and the size of the art cell |
| Art cell | `uCellK` (= rows ÷ art rows) | Size of screen-space marks: outline width, grass blades, water glints, stroke-root cells, sky dither and cloud pixels |
| Brushstroke size | `S.strokeScale` → `uStrokeScale` | Physical size of authored marks (chips, moss, ivy, flowers…) in art texels (1×, 2×, 3×) |
| Silhouette resolution | `S.geomRows` → `uGeomK` (C only) | Grid on which visibility is decided, from art rows up to render rows |
| Material detail density | per-material `lodBias` (Materials tab) and global *Texture detail* | Unchanged: per-material shift of the art-texel level |

Because brushstrokes were already evaluated in art-texel space relative to world-anchored anchors, fixing the
art-texel density also fixes their resolution: a chip or a moss patch has the same number of art pixels at any
framebuffer size.

## The three approaches

**A · Current pipeline (baseline).** Art rows = render rows. Everything shares the framebuffer grid. Unchanged
behaviour, bit for bit (`uCellK = 1`, `uArtPix = uPixAngle`).

**B · Independent artistic resolution.** The G-buffer and resolve run at the internal rows. Art texels, strokes and
art cells stay at the artistic resolution (default 270). Each framebuffer pixel is shaded, but what it shows is the
art texel it lands on, so an art texel covers k × k pixels (k = rows ÷ art rows) with crisp, perspective-correct
edges. Screen-space marks are drawn on the art-cell grid. The sky is shaded per direction cell at the art resolution.

**C · Hybrid.** Geometry, depth, silhouettes and visibility come from the internal rows. Shading runs once per art
cell, and the cell's colour is distributed to framebuffer pixels by surface, with no interpolation:

1. *G-pass* at the internal rows (as in B).
2. *Coarse pass*: one full artistic shading sample per art cell, taken at the cell's representative pixel, into a
   small colour target plus palette row, ramp index and flags (blade, sky).
3. *Compose pass*, per framebuffer pixel: take the colour of the art cell whose representative lies on the **same
   surface** (same slot, same plane within a tolerance, normals within 60°), checking the pixel's own cell first and
   then its 8 neighbours by distance. That value is copied unchanged: never blended, never filtered.
   Outlines are evaluated here at full silhouette resolution with a width of one art cell, using the palette row and
   index carried from the coarse pass. Pixels that no cell landed on (twigs, leaf tips, very thin far edges) are shaded
   individually as a fallback. *Debug view → Hybrid (C)* shows own-cell matches (green), neighbour matches (yellow)
   and fallbacks (red).

The result keeps square, screen-aligned pixel clusters inside surfaces and moves every geometric edge to the internal
resolution. Shading cost scales with the art rows, not with the render rows.

## What the study measures

See `report/resolution.html`: 3 scenes × 6 internal row counts (200, 270, 360, 480, 540, 720) × 3 approaches, all at a
1280×720 output, with identical cameras, light, palettes and grammar. Per configuration it records:

- frame time;
- shimmer under slow sub-pixel drift;
- crawl during a continuous walk;
- stereo consistency;
- an estimate of G-buffer traffic;
- shading samples per frame;
- for C, the fallback rate.

All timings come from SwiftShader (CPU) in headless Chromium. **None are Quest measurements.**
