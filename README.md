# Pixtura

A geometry-driven pixel-art renderer in WebGL2 and WebXR, built for Dragon Mystic Tactics and aimed at the Meta Quest 2 (72 Hz target). There is no engine, no build step and no dependencies: plain ES modules.

## Run it

Serve the folder with any static server and open `index.html`:

```bash
python3 -m http.server
```

On a Quest 2, open it over HTTPS in the Quest browser and press **Enter VR**. Press **P** (or the **Pause** button) to stop rendering and sound when you are not using it.

## What is here

| Path | What it holds |
|---|---|
| `index.html` | The app: viewport, mode bar, control panel, Quest test buttons |
| `src/` | Renderer, shaders, scenes (castle, Spire, Tree Lab, Battlefield, Forest Walk), botany, ecology, understory, conifers, visibility bake, adaptive density, Quest checks |
| `src/sumie.js`, `SUMIE.md` | Sumi-e (ink wash) grammar: an optional second artistic mode for the Forest Walk (`?style=sumie`); results in `SUMIE_RESULTS.md` |
| `src/sound/` | Atmospheric sound grammar: synthesis, acoustic bake, creature ecosystem, Web Audio engine (off by default) |
| `src/zombie/` | Zombie Lab: shared environment (perception, navigation, collision, sound events), zombies, grounded player, panel |
| `report/` | One HTML report per experiment, with images and audio clips |
| `baseline/` | Frozen copies of the approved Forest Walk baselines (v1, v2) |
| `tools/` | Headless Playwright harnesses and measurement scripts used for the reports |
| `assets/` | Baked data (Forest Walk visibility) |
| `*.md` | Design notes: `DESIGN.md` (pipeline), `ALIGNMENT.md`, `BAKED.md`, `BATTLEFIELD.md`, `CACHE.md`, `RESOLUTION.md`, `TREELAB.md`, `ZOMBIELAB.md` |

Numbers in the reports come from headless Chromium unless a report says it was measured on the headset.
