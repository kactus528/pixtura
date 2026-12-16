# Zombie Lab

A VR zombie survival sandbox on the Forest Walk map, and a test bed for the renderer, the atmospheric sound and comfort. Open it from the **Zombie Lab** scene button or tab, or with `index.html?scene=zombie`. Leaving it (any other scene) puts back every render setting it changed.

## One environment, one event system

Before building the lab I traced the atmosphere's `Ecosystem` (`src/sound/grammar.js`). It was already an event system: every sound is an event `{kind, x, y, z, db, src, …}`. `emit()` propagates the event to each bird, insect patch and the invisible "walker" through the baked acoustics (foliage loss, terrain, air), and schedules each reaction after the travel time. Playback was already separate (a culled voice still emits), but the ecosystem only existed while the audio engine was on, and it ran on the audio clock.

So the lab extends the ecosystem instead of adding a second one:

| Piece | Where | What changed |
|---|---|---|
| Ears | `grammar.js` | `addEar(e)` / `removeEar(e)`. Any listener with its own weights per kind, threshold, range and reaction time receives `onHear(ev, level, distance, t)` through the same propagation and time wheel as the birds. Zombies are ears. New kinds: `shot`, `impact`, `zattack`, `zdeath`, `reload`, `dry`. Birds and insects already react to `shot` (threat 1.6, insects fall silent within 30 m). |
| Gait | `src/sound/gait.js` | The player's steps, brush, breath and snapped sticks, moved unchanged out of the engine so the engine (Forest Walk) and the lab world share one definition of a footstep. |
| Shared world | `src/zombie/world.js` | `EnvWorld` owns the bake, the ecosystem, the gait and a game clock. `world.sound(ev, play)` is the only way the lab makes a sound: the event always reaches the ecosystem; playback is asked of the sound engine only if it is on, and the engine may still cull it. Creatures perceive events the player cannot hear. |
| Engine as a sink | `src/sound/engine.js` | `attach(world)` / `detach()`. While attached, the engine renders the world's events and uses the world's bake, ecosystem and clock; without a world it works exactly as before. Two new buses: weapon and zombie. |

Perception runs with the sound off. In the smoke test, with the audio off, one gunshot reached all 12 zombies (all went to investigate), alarmed all 44 birds and silenced 95 insect patches.

## What the bake serves

One bake per forest (2 m cells, 48 × 48), redone when the density changes (debounced: one bake per change, about 200 ms in SwiftShader for 350 trees):

* **Hearing:** the acoustic grid as it was (foliage, terrain, air).
* **Sight:** a march through the same cells. Rising ground blocks, trunks block (ray against the trunk circles), understory and low foliage thin the view, and dusk and night shorten it. A field of view, crouching and moving also count.
* **Navigation:** a cost per cell (understory, slope; cells mostly filled by trunks are closed), with Dijkstra flow fields toward a goal, cached per goal cell.
* **Collision:** trunk circles and fallen-log capsules taken from each tree's own skeleton (level-0 limb, scale, turn, mirror), in a 2 m hash. Terrain height comes from the map's height field.

**Not used: the baked visibility table** (`assets/vis/`). It holds tree-level visibility per cell, baked offline for 500 trees only. It is not point-to-point line of sight and cannot be rebaked when the density changes, so it suits neither perception nor rebaking. It still drives the eye-level sprites, which therefore work only at 500 trees (the panel says so).

## Player (VR and desktop)

* **Locomotion:** grounded and separate from the inspection controls (whose fly and face-button mappings are off while the lab runs).
  * Left stick walks relative to the head or to the left hand; click it to sprint. Right stick turns, smooth or snap, about the head.
  * Gravity, terrain following, slopes too steep to climb, and collision with trunks and logs. Room-scale walking is collided too: the world is held back, the view is never swung.
  * Physical crouch, judged from the learnt standing height: quieter steps, harder to see.
  * No head bob, no camera shake, nothing turns on its own. Optional comfort vignette, drawn as a dark ring in the pixel grammar.
* **Weapon:** a handgun in the chosen hand, aimed with the hand. Trigger fires, A/X reloads.
  * Recoil animates the gun only; the controller vibrates. Hits on zombies (head ×2.5, body, limbs), trunks or ground.
  * Adjustable magazine, ammunition and damage; unlimited ammunition and invulnerability are optional.
* **Health:** a red ring flashes when you are hit; death draws a dark-red ring, and the trigger restarts.
* **Desktop:** click the view to aim with the mouse (pointer lock), click fires, W A S D move, R reloads, C crouches, Shift sprints, the arrow keys turn.

## Zombies

One type (`src/zombie/zombies.js`).

* **States:** idle, wander, investigate (a sound), pursue (sight, or a sound very close), attack (wind-up, hit, cool-down), hit (flinch), dead (fall; respawn away from the player).
* **Hearing:** through their ears. The position heard has an error that grows with distance, and a louder sound wins over a fainter one.
* **Sight:** a periodic look at the head and chest. Losing the player sends a zombie to the last place it saw them.
* **Movement:** along flow fields, with sliding collision, terrain following and separation from each other.
* **Sounds:** footsteps (the walker's scuffs), groans and attack and death cries, emitted as events (birds react to them).
* **Body:** 11 capsules posed procedurally (walk cycle by distance, reaching arms, lunge, flinch, fall). They are both what is drawn and what bullets hit.
* **Adjustable:** population, speed, aggression, detection, health, damage and respawning. Cost controls: AI rate, animation LOD distance, simulation distance (frozen beyond, unless hunting), drawing distance, and the distance within which their sounds are played (perception is unaffected).

## Rendering of actors

Zombies, gun, hands, muzzle flash and vignette are capsules in a per-frame float table, drawn after the trees by one instanced draw (`actorDraw` in `src/bfrender.js`, `ACTOR_VS`/`ACTOR_FS` in `src/shaders.js`). They get the same pixel grammar as the vector impostors' limbs:

* gravity-cell projection;
* art-texel lattice;
* the sun's shadow map;
* a three-tone score;
* haze.

Ribbons face each eye, not the 2 m LOD origin: facing the LOD origin made near shapes stretch into streaks.

## Panel

**Presets**, all editable. Save over a preset, save new named ones, or restore the defaults (stored in localStorage):

* Original forest renderer;
* Distant vector impostors only;
* Aggressive vector optimisation;
* Maximum visual fidelity;
* Maximum performance;
* Custom.

**Rendering:**

* trees (density, with a rebake);
* full geometry everywhere;
* a geometry LOD distance multiplier;
* clusters;
* texture impostors and their distance;
* eye-level sprites;
* vector impostors: automatic, by distance per level, or forced; a near limit inside which trees stay real; finest and coarsest levels allowed. You can keep them to the background, as asked;
* shading: direct, per art cell, deferred or shading cache;
* pixel alignment;
* art rows;
* internal rows (× art rows);
* manual or automatic resolution;
* shadows;
* haze;
* understory and its detail;
* Space Warp.

**Performance:** zombie population, AI rate, animation and simulation distances, drawing distance, audio source budget, navigation refresh, zombie separation.

**Stats:** fps, frame time, CPU and GPU, internal and art resolution, trees and vector levels drawn, zombie states and costs, bake and path costs, and sound events.

## Unsupported combinations (stated in the panel, never silent)

* **Per-art-cell shading, deferred, shading cache and multiview direct** draw no zombies, gun, hands or vignette: actors are drawn only by the direct program. The panel marks these as unsupported, and it also warns if zombies exist but no actor pass ran.
* **Space Warp:** its motion-vector and depth pass covers the forest only. Actors have no motion vectors, so the compositor may smear them on synthesised frames.
* **Eye-level sprites** need baked visibility, which exists for 500 trees only.
* **Several impostor kinds at once:** a tree that qualifies for more than one is drawn as vector shapes. Full geometry switches the impostor options off.
* **Shadows off** empties the sun's shadow map; the trees' baked self-shading remains.

## Compromises and incomplete parts

* Actors cast no shadows and do not appear in the shadow map. Zombies have no hit decals or gore.
* Navigation is a 2 m grid plus local sliding. Zombies can bunch at a trunk before sliding round it, and they do not plan around logs (they step over low ones).
* Sight ignores leaves in the canopy above 3 m beyond a light term. The understory density is per 2 m cell, not per plant.
* One zombie type, one weapon. No story, inventory, quests or progression, by design.
* The Space Warp motion vectors and the GPU timings on Quest are untested. All figures so far are SwiftShader (correctness only, not Quest performance).
* The Forest Walk's existing walker (an invisible listener used by the atmosphere) stays as it was. It is switched off while the lab runs, because the zombies replace it.

## Verification

`tools/zombie/` holds the harnesses:

* `ident_t.js` (Forest Walk frames): run alone, the code before and after the lab gives identical hashes, four runs out of four. Runs in parallel vary for both versions (timing).
* `ctrl_t.js` (control): a plain scene round trip, with no lab, does not reproduce the frames bit for bit. That is pre-existing renderer behaviour. So after a lab visit the smoke test checks the settings instead, and none differ.
* `smoke_t.js`: entering, hearing with sound off, sound on (the engine uses the world's bake and ecosystem, and the gunshot bank is built), sight → pursue → attack → damage, two shots to kill, presets, the rebake on a density change, stills, and leaving.
* `dbg_t.js`: actor geometry against known capsules.
