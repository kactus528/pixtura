# Arcade Campaign

A continuous VR arcade shooter through composed environments, built on Pixtura's existing systems: the Battlefield's
terrain, ground bake, tree stand and understory; the castle's architectural parts; the Zombie Lab's world (sound events,
sight, navigation, collision), horde, player, gore and pickups. Each stage is a score of beats (`src/zombie/campaign.js`).

Play: Zombie Lab panel → **Arcade Campaign**, or the scene list → *Arcade Campaign: the Abandoned Village*
(`index.html?scene=village`). Finishing a stage and pressing *continue* (trigger / click / Enter on the results card)
loads the next one with the pistol, its ammunition and the sound carried over; a stage can also be opened on its own
(`index.html?scene=woods` starts stage 2 armed, `index.html?scene=ravine` stage 3). Controls are the Zombie Lab's (VR: left stick walks, right stick turns, trigger fires,
A/X reloads). No panel in the headset during play: health, ammunition and the stage's messages show only with the
overlay (off-hand grip), or always if the panel's *Arcade Campaign: always show…* option is ticked (off by default). The
results card still appears when a stage ends.

## Stage 1 — The Abandoned Village

Map: `src/village.js` (laid out on the Battlefield grammar as layout `village`). A dirt road comes down from a rise in
the south past a pistol on a crate, runs north through a street of six cottages, opens into a courtyard of five buildings
round a well, and leaves north through a quiet passage into the forest. Warm late-afternoon light (hour 16.4).

| Beat | Cue | What happens |
|---|---|---|
| 1 Arrival | start | Pistol and 24 rounds on crates by the road. No zombies. A hint if the pistol is left behind. |
| 2 First contact | armed, near the first cottage | One comes round the far side of the first cottage. |
| 3 The street | entering the street (checkpoint) | One steps out of a cottage's open door ahead; 3.5 s later another comes from between the cottages; a third stands at the far end facing away and turns at the shots. 18 rounds on a street crate. |
| 4 Something behind you | past the sixth cottage | One comes out of that cottage's door behind you, once the doorway is out of your view; it groans every ~2 s. |
| 5 The courtyard | entering the courtyard (checkpoint) | Five in three waves, out of the buildings round it: two doorways (1.4 s apart), then the barn and a third house, then one from behind. 36 rounds on a crate by the well. |
| 6 Departure | courtyard cleared | Quiet; the road north into the forest. The stage ends at its edge with a rank card. |

Ten zombies in all. Seven of them come out of buildings: a zombie that leaves a house starts just inside its wall and
walks straight out through the dark doorway for a second before it starts hunting. The rest start hidden behind
buildings (sight 0 from their cue), except the one meant to be seen at the end of the street. Dying restarts at the last
checkpoint with a full magazine. Cottages, crates, carts, barrels, woodpiles, hay, fences and the well block movement,
sight and bullets.

### The buildings: character from geometry

The Battlefield's renderer paints trees and ground into a baked atlas; anything else it draws (the cottages) has no
baked texels and takes one colour from its slot's palette per lighting band, so a stone material shows as a flat tone.
Rather than change the renderer, the cottages are now built from many parts, each its own face with its own palette:

- ground storey: coursed stones (three stones' palettes: `cottageStone`, `cyclopean`, `limestone`), each a little proud
  of a dark `mortar` wall so every joint shows; dressed quoins alternating long and short at the corners; a stone lintel
  and step at the door, stone sills under the windows; rubble heaped along the foot of the walls;
- upper storey: half-timbering over `limewash` plaster (studs beside the windows, braces across the free panels), corner
  posts, a mid rail and top plate; gables with a king post, collar and braces;
- roofs: shingle courses, each with a lifted lower edge so every course draws a line; a sagging ridge; a few shingles
  missing (more on the broken roofs); fascia and barge boards; moss; chimneys with coursed joints, a cap and a pot;
- doors and windows: dark openings (`darkness`); open doors thrown back on their hinges where something waits inside;
  shutters, some hanging loose; window boxes gone wild; ivy up a corner of four buildings;
- around them: three kitchen gardens gone to seed (fenced, raised beds of loose soil, wild cabbages, leaning canes),
  woodpiles against the gables, two haystacks by the barn, a barrow tipped over, a bench by a door, a cart on its side
  with a wheel off, the well's bucket and rope, more fencing (much of it fallen), worn footpaths to the doors that
  disappear under the grass in places, and the understory now growing right up to the walls.

New materials (appended to the library, so saved libraries pick them up): `mortar`, `limewash`, `darkness`. New slot
bindings for the village only, on slots the terrain does not use: FRIEZE mortar, TOWER plaster, STAIRS dressed stone,
BRONZE garden soil, GOLD hay, STEEL darkness.

### The zombies

Each zombie has its own build and gait, from its id: a limp on one side (the stiff leg swings out and drags, the body
dips and lists onto it), a hunch, one of four arm habits (both reaching, one hanging, both hanging, one reaching high),
a cocked head, its width and bulk; its pace surges with each step and at a run it sometimes stumbles. A hit throws the
upper body along the bullet, twisted by the side it struck, and shoves the zombie back; a shot leg buckles, a shot arm
is flung back, and a forearm can be shot away (a stump). Deaths are one of three falls: thrown along the bullet, a
spinning fall, or (a headshot) a snap back, the knees folding and a crumple; the body slides a little, and twitches
once it lies still.

### Kills and runs

Kills have their own sounds: a wet crunch, and a sharp pop and spray for a headshot, with a kick in the controllers.
Kills less than 4 s apart make a run: each kill in a run rings a struck-metal note that climbs with the run, and every
third kill drops a box of 8 rounds. All of it is heard and felt in the world; nothing is drawn over the view. The results
card shows the best run, and a run adds up to 10 points to the score.

### No zombie left to search for

The first stage log from the headset showed that all ten zombies were down; the stage waited for the player to reach the
forest's edge (z < -40), 13 m beyond where the road out still looked like open grass. The stage now ends once the village is clear
and the player steps out of the courtyard onto the north road (z < -24), or 40 s after the village is clear, wherever the
player is.

The stage ends at the forest's edge only once every zombie of the village is dead. If one was walked past, for
example the one standing at the far end of the street with its back turned, nothing would bring it out. Now,
once the courtyard falls quiet, every zombie still standing knows where you are. It comes after you, groaning, so it can be
found by ear without a panel in view. The same happens to a courtyard straggler after 35 s. `tools/arcade/straggler_t.js` leaves one idle 32 m away. It
reaches the player in about 20 s and the stage ends.

### Measured (SwiftShader, `tools/arcade/village_t.js`, `tools/arcade/zpose_t.js`; not Quest timings)

- Scene: 78,708 static triangles (was 23,694: the stones, beams, shingle courses and props), 350 trees, 11 buildings,
  85 props and colliders. The extra triangles are cheap per pixel (flat palette tones), but the Quest frame rate with
  them is not yet measured.
- Spawns: the four open-air ones hidden from their cues except the far-street one (0.82, intended); the six doorways
  open onto reachable ground (nothing pushes a zombie stepping out).
- Scripted bot run (walks the road without stopping, shoots what it sees with aim error): all six beats in order, the
  courtyard's waves at 0, 1.5, 5.6, 7.2 and 13.1 s, no deaths, 91 s, rank A. A player in the headset will take longer.
- Zombie poses: 40 zombies x 80 frames through walking, stumbling, hits and all three deaths: no invalid values;
  renders of the falls in the courtyard (`zpose_t.js`).
- Forest Walk renders bit-identically (33 identity hashes); Zombie Lab levels and gore tests pass; the smoke test's
  forest comparison is as flaky as on main (settings changed by the visit: none).

## Stage 2 — The Deep Woods

Map: `src/woods.js` (layout `woods`, terrain `woods`). Golden evening light (hour 17.3), the oak forest at 500 trees.
The stage starts on a rise in the south-east; a narrow trail (156 m) winds down west into the densest woods on the map,
bends south-west into a clearing, then climbs east and north in tight bends between boulders and fallen trunks to an
overlook on the rim of a rocky ravine that cuts across the north of the map: the next stage. The beats cue on how far
along the trail you are (`s`, metres).

| Beat | Cue | What happens |
|---|---|---|
| 1 Into the forest | start (checkpoint) | The way down under the trees: light, shadow, birds. Nothing else for ~45 m. |
| 2 Between the trees | s > 45 (checkpoint *the valley*) | Two come through the understory from either side of the trail, 1.3 s apart. 18 rounds on a crate by the trail. |
| 3 The pursuit | s > 60 | Three come up the trail behind you, a couple of seconds apart, heard first (*footsteps on the trail behind you*); one more waits farther on, behind a boulder at the bend. Turn and fight or keep going. |
| 4 The clearing | entering it (checkpoint) | An old oak, a hunters' cold fire, a log, a crate of 48 rounds. Nothing comes for 15 s once the clearing is quiet. |
| 5 Encirclement | after the quiet (or on leaving) | Three come out of the tree line on the west side, 2.4 s apart; once two are down (or after 24 s), three more from the east and south, 2.2 s apart. |
| 6 The winding ascent | s > 110 (checkpoint *the climb*) | One round each of four bends, released as you come near it, hidden behind rocks and trunks until it moves. 24 rounds at the foot of the climb, 12 half way up. |
| 7 The overlook | 5 m from the rim | The trees end; the ravine below, sand and boulders between strata cliffs. Nothing comes; the stage ends after the view. |

Sixteen zombies in all; every spawn point is hidden from where its beat releases it (`tools/arcade/woods_spawns_t.js`
searched them out), and the ones meant to arrive unseen wait until their spot is out of view. Restarting at a checkpoint
gives at least 36 rounds. The ravine's rim is guarded along its whole length by boulders and fallen trunks joined by
capsules you cannot pass, so you look down into it but cannot fall in; nothing is placed or moved into it.

### Built on what exists

No renderer change. The ravine is the terrain's own: its walls are steep enough that the ground shader classes them as
strata cliff, its floor low enough to read as sand; boulders, logs, stumps and the fire ring are Builder geometry in the
village's prop code (`buildProps`, now shared). The layout adds three switches to the Battlefield builder (a terrain
name, a steeper slope limit for trees on the climb, a static-props builder); the Forest Walk's terrain and stand are
untouched.

### A navigation fix (all zombie modes)

While placing the climb's last zombie, its spot turned out unreachable although every cell on the way was open: the
flow field (`src/zombie/world.js`) kept distances in 32-bit floats but queued them as 64-bit numbers, so a cell whose
queued key rounded a hair above its stored distance was skipped as stale and never expanded, and the field stopped short
there. Zombies beyond such a cut walked straight at you instead of round obstacles. The queue now holds the stored value.
This changes how zombies path in the Zombie Lab and stage 1 as well (for the better).

### Measured (SwiftShader, `tools/arcade/woods_t.js`, `tools/arcade/chain_t.js`; not Quest timings)

- Scene: 32,273 static triangles (ground, rocks, logs, crates), 500 trees, 109 collision circles, 5 crates, a rim guard
  of 22 capsules. Walking at the ravine from five places along the rim, the guard stops you 1 to 2 m short of the edge
  every time.
- Spawns: all 16 reachable (finite flow-field paths); all hidden from their cues except one of the two flankers (0.88,
  meant to be glimpsed through the understory) and the tree line's north one (0.79, at 18 m, through the trees).
- Scripted bot run (walks the trail without stopping or looking around, shoots what it sees with aim error): all seven
  beats in order; the pursuit's three at 0, 1.8 and 3.8 s behind it and the fourth ahead at 5.5 s; 15 s of quiet in the
  clearing; the encirclement's waves 12 s apart; the four bends' zombies each 10 to 15 m off when released, unseen. One
  death in the encirclement (the bot stands still to shoot), 21 kills, 224 s, rank C. A player who moves and stops to look
  will take about four minutes. (The encirclement's second wave was spaced out a little more after this run: 2.2 and
  4.4 s between its three instead of 1.4 and 2.8.)
- Stage hand-over (`chain_t.js`): ending the village and pressing continue loads the woods at its start, armed, with the
  79 rounds the village ended with.
- After the navigation fix: stage 1's bot run 68 s, rank A, no deaths (its zombies now reach the player sooner); Zombie
  Lab levels and gore tests pass; Forest Walk renders bit-identically (33 identity hashes).
- Not measured: the Quest frame rate here. The woods use the Forest Walk's tree count and a third of the village's static
  triangles, so it should sit near the Zombie Lab's numbers, but that is a guess until it is tried in the headset.


## Stage 3 — The Ravine

Map: `src/ravine.js`, the first stage on a **volume map** (the Terrain Lab's signed-distance terrain, see TERRAIN.md):
the ravine's walls, the stone arch and the cave are real geometry you walk under and between, not a height field. Late
afternoon (hour 17.4), dry: ochre sandstone strata, warm gray rock, sun-dried grass and sandy soil, long shadows down the
walls. The trail (114 m) starts where the woods end, on the rim in the north-east, goes down a widening cut between rock
that grows from 1 to 12 m high, squeezes through a slot about 3 m wide, opens into a basin with a natural arch, and ends in
a cave mouth in the south-west cliff. Beats cue on how far along the trail you are (`s`, metres).

| Beat | Cue | What happens |
|---|---|---|
| 1 Descent | start (checkpoint) | The way down between the rocks; the walls rise as you go. Nothing comes for the first 13 m. |
| 2 Elevated threats | s > 13 | One on the east rim, then one on the west, in plain view up against the sky; they come down the ledge paths cut into the walls (ordinary navigation: no climbing or jumping). A third on the west rim once the first two are thinning. |
| 3 The bottleneck | s > 45 (checkpoint *the slot*) | The ravine narrows to a slot. 18 rounds at its mouth. Past s 50, three come from ahead round the bends, 2.6 s apart, each held back until its spot is out of view. |
| 4 Pressure from behind | engaged ahead (3 shots, or 22 s) | Two come down the ravine behind you, 22 and 26 m back, loud (their groans come every couple of seconds), with a warning a moment later: *something behind you, coming down the ravine*. |
| 5 The basin | s > 80 (checkpoint *the basin*) | The ravine opens. 48 rounds on the floor in front of the stone arch (*ammunition by the stone arch*). Three come down the north-west pass and across the basin floor; once two of them are down (or after 34 s), three more by the south pass and the slot. None appears within 8 m of you (12 m for the last one). |
| 6 The cave mouth | the basin cleared, or you reach the mouth | *The way on is the cave.* As you walk in, the outside (birds, wind, distant creatures) fades and the reverb closes in: the sound engine's new `enclose(k)`, driven by your distance to the mouth. Any left behind follow you in. The stage ends inside. |

Eleven spawn points, fourteen zombies on a clean run (a beat is played again from its start if you restart at its checkpoint). Restarting at
a checkpoint gives at least 36 rounds. *Continue* on stage 2's results card now loads this stage, armed, with the
ammunition carried.

### Built on what exists

- **The map** is a Terrain Lab document: the generator's plateau (elevation 16 to 21 m) with seven `canyon` features cut
  into it (the descent, the slot, the basin, two ledge paths, two passes), an `arch`, a `blob` (a rock by the ammunition),
  a `tunnel` (the mouth) and a `cave` (the chamber). `canyon` is new (`src/terrain/field.js`): a channel cut from the sky
  down to a walkable floor along a smoothed path `[x, floor y, z, half width]`, its walls flaring out or leaning in
  (`flare`), banded with strata ledges (`bands`). Two `under` boxes tell the floor layer to walk under the arch and in the
  cave, not on top of them.
- **The palette** is four new materials (sandstone strata, warm gray rock, sandy soil, and the existing dry grass) given to
  the stage through the scene's material slots; the terrain shaders are unchanged.
- **Zombies, pickups, sound** are the Zombie Lab's, on the floor layer added for the volume maps (TERRAIN.md, *Arcade on a
  volume map*). The campaign's beats gained a `step` hook (the cave's fade) and spawns a `minD` option.

### Fixes made along the way

- **Canyon floors in steps.** The first version took, at each point, the path segment that carved deepest; a lower
  segment within its half width then undercut the floor, so the passes came out in steps of 1 to 2 m that nothing could
  walk. The nearest point of the path now sets the floor: continuous.
- **Navigation on volume maps** (`src/zombie/world.js`; volume maps only): a cell's slope ignores neighbours across a wall
  (a rim beside a slot said the slot's floor was a cliff, and closed it); no step between neighbouring cells more than
  2.5 m apart in height (the rim and the floor below it); a cell stays open with 7 of its 16 floor samples reached (was 9:
  a 3 m slot running diagonally across the 2 m grid closed every cell on the way).
- **The player slides along walls** (`src/zombie/player.js`, all stages): a step that would climb too steeply used to
  stop the stick dead; now, if one axis of the step is walkable, you slide along it. In the slot you used to stall against
  the wall at a bend until you turned.
- **Basin spawns** wait until you are not right beside them (`minD`), and the basin no longer has to be cleared to go on.

### Measured (SwiftShader, `tools/arcade/ravine_t.js`; not Quest timings)

- Scene: 864 volume chunks, 43,975 triangles, 21 trees on the rim; map build about 7 s here; floor layer 60 ms, 36,714
  columns reached; 12 of 2,304 navigation cells closed. Under the arch: floor 4.5 m, rock overhead from 9.1 m.
- Spawns: all eleven reachable (flow-field paths of 6 to 22 cells); hidden from where their beat releases them except
  the west ledge and the west rim (meant to be seen up on the rim) and the basin's west one, on the open floor.
- Scripted bot run (walks the trail without looking around, stands still to shoot, holds at the arch while the basin
  fight is on): all six beats in order; 212 s including three deaths (one in the slot with the pursuers behind it, two
  in the basin, standing under the arch) and their checkpoint restarts; 19 kills, rank C. The pursuers came 21 and 31 m
  behind it. An earlier run with one basin death took 180 s. A player who moves while shooting should come in near three
  minutes; the basin is the hard part for anyone who stands still.
- Not measured here: the cave's fade (no audio device under the harness), and the Quest frame rate. 44k triangles and
  21 trees are fewer than the woods (32k static triangles plus 500 trees), but the volume map's chunks and the deferred
  path are the Terrain Lab's, whose Quest numbers are not yet in.

### Quest stage test (Ravine)

The Forest Walk tests are tied to Forest spots, so the Ravine has its own: **Ravine stage test (3 min)** on the page
(`src/stagetest.js`). The first press loads the Ravine; the second press enters VR. Stand still and look straight ahead. The test
teleports the player (a jump, no motion, no turning) to the start, the descent, the slot, the basin and the cave mouth.
The campaign is paused, the sticks and trigger are ignored, and the player cannot be hurt.

1. At each spot it holds three internal resolutions (the top, middle and floor of the automatic ladder). It measures render work with a one-pixel readback, then the real frame interval without it, then takes one pass profile at the floor tier.
2. At the slot and in the basin, eight zombies stand ahead in view. The top and floor tiers are measured again, with the zombie simulation time.
3. The automatic resolution mode runs across the five spots, 10 s each.

When the test ends, the stage starts again from its beginning, with the ammunition the player carried in. The results
appear in the headset and on the page. They are also saved to the artifact's data (`quest/r…`, kind `stage`), where
Claude can read them. `tools/arcade/stagetest_t.js` checks the sequence on the desktop with a simulated clock. Its timings are made up; real numbers come only from the headset.

### The stage log (for Claude)

When the game runs from the artifact, each Arcade stage saves a short log to the artifact's data (`quest/r…`, kind
`arcade`). It is saved when you leave VR or leave the stage, when you finish a stage, and when the stage has made no progress
for two minutes (no part of the stage starting and no zombie going down). The log records the part of the stage you are in and how long it has
waited, your position, health and ammunition, pending spawns, every zombie of the stage still about (where it is,
its state, whether it is coming for you), and the history of the stage. Nothing is shown in the headset. The GitHub
page has no data store, so nothing is saved there. `tools/arcade/stagelog_t.js` checks the log.

### The end of a stage, in the headset

After the stage-end fix, the next headset log showed Stage 1 finished. Even so, no panel appeared and the player did not know the stage had ended.
The results card was shown only through the performance overlay, and the next stage waited for a trigger pull. Now:

- The results card is the headset panel by itself, without the performance overlay. It shows only between stages.
- Both controllers pulse twice when the stage ends.
- After 12 s, the campaign goes on to the next stage by itself. The card counts down ("Stage 2 · The Deep Woods in 6 s ·
  trigger: now"), and the trigger skips the wait. The last stage built (the Ravine) waits for the trigger to play again.

`tools/arcade/autonext_t.js` checks this.

### Frame rate in the stages

A headset run showed the Ravine below 10 fps: 214 s of game time took about 517 s of real time. The Arcade stages had inherited
the Zombie Lab's default internal resolution: manual, 3 × 270 art rows = 810 rows. That is the setting at which the
Forest Walk measured about 120 ms a frame on the Quest. The stages now run with automatic resolution, which steps the internal
rows down toward the 270 art rows when a view is heavy. The art rows, and so the look, stay the same, and the Zombie Lab
sandbox keeps its own setting. Each stage log now ends with a `frames:` line: fps, frame interval, internal resolution and
the controller's tier and load, and the game-logic time. `tools/arcade/stageres_t.js` checks both.

SwiftShader profile of the Ravine (not Quest times): about 90 % of the terrain pass is per-pixel shading, and the canyon walls
overdraw about 2×. If automatic resolution is not enough, a depth pre-pass for the terrain is the next step. That would be a
renderer change, so it waits for headset numbers.

Headset logs with automatic resolution: in the Ravine, the frame took 28–37 ms (22–42 fps) even at the floor of 270 rows. The 72 fps target was
out of reach in every view, so the controller stayed at the floor. The player prefers resolution to frame rate, so the stages now
aim for **36 fps** (budget 27.8 ms, every other frame of 72 Hz; 30 fps would judder against 72 Hz). The controller holds the highest
internal resolution that meets that target. In the Ravine's heaviest views that is still near 270 rows; more resolution there needs
the terrain to cost less (the depth pre-pass above).

### Terrain depth pre-pass

Volume terrain (the Ravine; any scene with indexed terrain chunks) draws its depth first with the cheap depth program, then
draws its G-buffer pass with `LEQUAL` and depth writes off. Canyon walls stand in front of one another (about 2× overdraw), so
the expensive pass now writes each rock pixel once. Same depth values, so the image is pixel-identical (checked at the five
Ravine spots). The pass binds the bf samplers first (`bfSamplers`): without them the depth draw failed with
INVALID_OPERATION. Switch it off with `S.bfOpt.zPre = false`. On SwiftShader it is about even (ground 70 ms → pre-pass 32 + ground
45 ms; a CPU rasteriser pays for depth-only pixels too). The gain is meant for the Quest's GPU, where the G-buffer writes dominate,
and has not been measured there yet.

### First headset run after the pre-pass (Ravine)

The log showed the Ravine at the floor (220 rows, the art rows then) while frames came every 15.5 ms (≈65 fps), far
inside the 36 fps budget. The controller held back because its probe (frame start to GPU finished: CPU plus GPU) read
21.6 ms. Two changes for targets slower than the display:
- the smoothed frame interval caps the load while it is under the budget (a frame cannot cost more than the time between frames);
- the probe counts the larger of CPU and GPU (GPU ≈ the wait after submission plus half the submission), since at 36 fps the CPU of
  one frame overlaps the GPU of the one before.
72 Hz targets are unchanged (`tools/adaptive/sim.mjs`). The log line now shows the probe, the interval, the last tier change, the VR
CPU time (it showed a stale desktop value before) and the share of 72 Hz frames missed.

The last stage replays on the trigger, which is also the gun: the log had two replays 2.5–3.4 s after the end card. The
replay now waits 5 s (the card counts down), and a replay is logged.

## Settings finder (`src/finder.js`)

**Two results per headset, one per map type.** Forest maps and terrain maps load the headset differently (trees and
foliage against rock and mesh), and a look that suits one need not suit the other. So there are two buttons, each run
in the heaviest map of its type, each kept for its own maps:

- **Find my settings: forest maps** runs in the Woods (Arcade Stage 2: spots start, clearing, climb). Used in the
  Forest Walk, the Zombie Lab sandbox, the Village, the Woods and the other tree scenes.
- **Find my settings: terrain maps** runs in the Ravine (Arcade Stage 3: spots start, slot, basin). Used in the Ravine
  and the Terrain Lab.

Each has its own **Forget** button. A result saved before the split (it came from the Ravine) counts as the terrain one.
On every scene load the result for that scene's map type is set; a map type with no result gets the page's own settings.

Each button (VR only) loads its map and in the headset finds the settings this headset can hold *and* the player likes best. The first press loads the
map; the button then reads **Ready: press to start the finder in VR** (entering VR needs a fresh press). A line of
instructions stands under the buttons on the page. In the headset a card explains each part before it starts, and the
trigger starts it: the speed test card first, then the card with the buttons for the "1 or 2?" part. During the choices
the panel says which version you see and what to press next. The player is held
still and cannot be hurt; the only moves are teleport jumps at a fixed heading (no motion, no turning by the program).

1. **Speed test** (about 30 s). At three spots three internal resolutions (about 25 %, 55 % and
   100 % of the view's rows) are held; the render work is measured with a one-pixel readback after every frame (the GPU
   waited for). Per spot a fit `work = a + b·rows²` (the cost follows the pixel count). From the worst spot: the most
   internal rows that keep the work under 85 % of the frame budget for a 30, a 36 and a 72 fps target, with a
   1.1× rows margin for roll correction (its rolled bounding box at a 5–6° roll). Only settings under that line are ever
   shown: art rows 180–420 plus the finest size each target can hold × internal multiplier 1×/2×/3× (clamped to the limit) ×
   frame-rate target (30, 36 or 72 fps). A 30 fps target asks the display for 60 or 90 Hz (an even cadence: every second
   or third refresh), 36 for 72 Hz.
2. **"1 or 2?"** (about 2 min, 7–14 choices). Two versions of the same view; **A or X** shows 1, **B or Y** shows 2, the
   **trigger** keeps the one on screen (after both were seen, at least 1.2 s in all), the **grip** or a **stick click**
   says they look the same (the lighter one is kept). Every answer is confirmed on the panel ("got it: …"), and a press
   that is not taken says why ("see both versions first", "look a moment longer"). Versions too close to tell apart
   (the same art rows and frame rate, internal rows within 25 %) are never asked about; when only one look holds, there is
   nothing to ask and the finder says so. The log lists every button the headset reported (hand and index), to check the
   controller mapping on a new headset. While the finder holds the player, the left grip does not hide the panel. Blind: the headset shows only "1" and "2". During the choices you walk and turn with the sticks as in play (the
   game stays paused, the gun does not fire, nothing can hurt you); only the speed test holds you still. The questions walk one setting at a time:
   - pixel size: a staircase from the art row count nearest 270, up or down while the neighbour wins;
   - pixel smoothness at that size: smoothest against roughest, then the winner against the middle;
   - frame rate: the chosen look against each other target in turn, the slower (sharper) one first: at 30 fps the same
     pixel size made smoother, or the next size up; at 72 the nearest size it can hold. If another target wins, pixel size
     and smoothness are walked again there;
   - two questions asked again with the sides swapped (the first pixel-size choice and the frame-rate choice):
     "answers held 2/2" when both agree.
   Each question moves to the next spot, so the choices see different views.

The winner (art rows, internal multiplier, frame-rate target) is saved for this headset and map type (`localStorage`
`pixtura.finder.v1`, keyed by the browser's user agent, then `forest` / `terrain`). In every scene of that map type its
art rows, internal multiplier and frame-rate target replace the scene's own, with the automatic resolution on (rows drop
in a heavy view, never under the art rows). It is set at start and on every scene load; a slider moved by hand afterwards
holds until the next scene load. The stage log's frame line says `finder: …` when a result is in use. Each map type's
**Forget** button clears its result and puts the page's own settings back. Because each speed test runs in the heaviest
map of its type, the lighter maps have room to spare (the automatic mode climbs up to art rows × multiplier there).
The whole session (speed table, fits, limits, every choice with the frame rate measured while each version was on screen,
the consistency checks, the winner) is saved for Claude when you leave VR (kind `finder`).

**Quitting.** Hold **B and Y together** for 1.5 s at any point: the finder stops (nothing saved), the stage goes back to
its start and you leave VR. The panel shows the hint while the finder runs, and a countdown while you hold. When the
finder ends, its card says **trigger: play on** (the card closes and the stage plays with the new settings) or **hold B
and Y: leave VR**. The finder's report is saved for Claude the moment it ends or is quit, not only when VR is left (a
headset taken off without leaving VR lost it before).

Desktop check: `tools/arcade/finder_t.js` (a made-up cost model and a simulated player with known tastes, `TASTE` env):
the fit and limits, no unaffordable setting offered, the walk, the saved profile, the reset after, and that the stage
uses the profile and goes back to its own settings once it is forgotten; `STAGE=woods` runs it as the forest-map finder;
`tools/arcade/finder_all_t.js`: the forest result in the Forest Walk, the Zombie Lab sandbox and the Woods, the terrain
result in the Ravine, an older single result read as the terrain one, and the page's own settings back once forgotten. SwiftShader timings say nothing about a headset;
the headset's own numbers come from the speed test itself.
