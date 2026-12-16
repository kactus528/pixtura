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
  * **Reload feedback:** three sounds in time with the reload (magazine out at once, magazine in at 55%, slide racked at 88%), each with a haptic click on the controllers. They play at the head, so they are always clear. The world still receives one `reload` event, so zombies nearby can hear you reload.
* **Health:** a red ring flashes when you are hit; death draws a dark-red ring, and the trigger restarts.
* **Ammunition boxes:** a killed zombie drops a box by chance (35% by default). It always drops one when your magazine, spare rounds and the boxes on the ground add up to less than a magazine. If you have no rounds at all and none are lying about, the nearest living zombie sheds a box, so a level can always be finished. Walk over a box to take it (12 rounds by default; a rattle and a haptic tick). A magazine floats about 0.8 m above each box, so you can see it from a distance. The magazine never spins or bobs, and a glint blinks above it.
* **Desktop:** click the view to aim with the mouse (pointer lock), click fires, W A S D move, R reloads, C crouches, Shift sprints, the arrow keys turn.

## Zombies

One type (`src/zombie/zombies.js`).

* **States:** idle, wander, investigate (a sound), pursue (sight, or a sound very close), attack (wind-up, hit, cool-down), hit (flinch), dead (fall; respawn away from the player).
* **Hearing:** through their ears. The position heard has an error that grows with distance, and a louder sound wins over a fainter one.
* **Sight:** a periodic look at the head and chest. Losing the player sends a zombie to the last place it saw them.
* **Movement:** along flow fields, with sliding collision, terrain following and separation from each other.
* **Sounds:** footsteps (the walker's scuffs), groans and attack and death cries, emitted as events (birds react to them).
* **Body:** 11 capsules posed procedurally (walk cycle by distance, reaching arms, lunge, flinch, fall). They are both what is drawn and what bullets hit.
* **Gore** (`src/zombie/gore.js`):
  * Every hit leaves a wound on the struck capsule. It stays at the same place on the body as the zombie moves, up to 10 wounds per zombie.
  * Every hit sprays blood: droplets fly from the exit side, with some coming back toward you. They fall under gravity as short streaks and leave splats where they land.
  * A kill leaves a pool that spreads under the body over 4 s.
  * **One headshot kills** (switchable) and takes the head: a bloody stump is left, with a much larger spray.
  * Shots that miss leave bullet holes in bark and earth.
  * Marks are flat discs with a ragged edge at the art-pixel scale, drawn by the actor pass. They are kept in a ring buffer (300 by default), and the oldest go first.
  * Adjustable: blood on or off, blood amount, marks kept.
* **Levels** (on by default):
  * Kill every zombie to clear a level. Then either go to the next level (trigger, click or Enter) or quit to the Forest Walk (Q; in VR, B/Y or the off-hand A/X).
  * Level *n* has *population + (n − 1) × step* zombies (step 6 by default), placed afresh: the level number is part of the seed.
  * Starting a new level refills your health and keeps your ammunition.
  * Dying restarts the current level.
  * **The last zombies come for you:**
    * This starts when a quarter of the level, and at least 3 zombies, remain. It also starts for every zombie when 45 s pass without a kill.
    * Those zombies know where you are, move at pursuit speed, are never frozen by distance, and groan often, so you can follow the sound.
    * A zombie that has not closed in by 3 m in 20 s is moved to a walkable spot 18 to 32 m from you, out of sight. So is one that is still over 45 m away 8 s after it is called.
    * The HUD shows the nearest one's distance and side, for example "nearest 23 m to your left".
  * **Results screen** after each level:
    * time, kills, headshots (and the share of kills), shots, hits, accuracy, shots per kill, damage taken, ammunition picked up;
    * a rank from S to D, out of 100: 40 for the headshot share, 30 for accuracy, 15 for damage avoided, 15 for speed (seconds per kill);
    * the best score for each level is kept in the browser.
    * On the desktop it is a card; in VR it appears on the overlay, which opens for it.
  * **Dread:**
    * A howl that only the zombies make: two dissonant voices rising into a cry and breaking into a rattle. A random living zombie howls from where it stands, and other zombies hear it.
    * Under it, an 8 s looped drone: beating low tones, a slow heartbeat and a thin whine.
    * Both grow with the level's time, peaking after 3 minutes by default (adjustable). The gap between howls shrinks from about 24 s to about 6 s, and the howl rises from 68 to 86 dB.
    * The drone stops when the level is cleared.
  * Switching levels off gives the endless sandbox, where the dead respawn.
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

* Actors cast no shadows and do not appear in the shadow map.
* Blood marks lie on the bake's terrain, slightly above it. Tall understory plants hide them, and on uneven ground a mark can sink at one edge.
* Bullet holes in bark sit on the collision circle facing the shooter, not on the drawn bark, so a hole may float a few centimetres off a gnarled trunk.
* Droplets do not hit trunks, and zombies do not lose limbs (only the head).
* Navigation is a 2 m grid plus local sliding. Zombies can bunch at a trunk before sliding round it, and they do not plan around logs (they step over low ones).
* Sight ignores leaves in the canopy above 3 m beyond a light term. The understory density is per 2 m cell, not per plant.
* One zombie type, one weapon. No story, inventory, quests or progression, by design.
* The Space Warp motion vectors and the GPU timings on Quest are untested. All figures so far are SwiftShader (correctness only, not Quest performance).
* The Forest Walk's existing walker (an invisible listener used by the atmosphere) stays as it was. It is switched off while the lab runs, because the zombies replace it.

## Verification

`tools/zombie/` holds the harnesses:

* `ident_t.js` (Forest Walk frames): run alone, the code before and after the lab gives identical hashes, four runs out of four. Runs in parallel vary for both versions (timing).
* `ctrl_t.js` (control): a plain scene round trip, with no lab, does not reproduce the frames bit for bit. That is pre-existing renderer behaviour. So after a lab visit the smoke test checks the settings instead, and none differ.
* `gore_t.js`: the staged reload sounds (`mag_out` at 0.00 s, `mag_in` at 0.80 s, `slide` at 1.30 s), a body hit (wound, spray, 34 damage), a headshot (one-shot kill, headless), a ground hole, 37 marks after 2 s, a box that lands and is picked up by walking onto it (+12 rounds and the pickup sound), a level cleared then level 2 with 18 zombies, a box shed when out of ammunition, and Q quitting to the Forest Walk. Waits are in world time, because SwiftShader frames are slow.
* `straggle_t.js`: three zombies left in the far corners all close in. HUD: "the last 3 are coming for you · nearest 14 m ahead". Also a still of the floating magazine.
* `levels_t.js`: the dread (howls, the drone), a far straggler moved closer, and the results screen with its rank, followed by the next level.
* `gore_still_t.js`: stills of a body hit, a headshot in mid-spray and the aftermath.
* `smoke_t.js`: entering, hearing with sound off, sound on (the engine uses the world's bake and ecosystem, and the gunshot bank is built), sight → pursue → attack → damage, two shots to kill, presets, the rebake on a density change, stills, and leaving.
* `dbg_t.js`: actor geometry against known capsules.
