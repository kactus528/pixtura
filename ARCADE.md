# Arcade Campaign

A continuous VR arcade shooter through composed environments, built on Pixtura's existing systems: the Battlefield's
terrain, ground bake, tree stand and understory; the castle's architectural parts; the Zombie Lab's world (sound events,
sight, navigation, collision), horde, player, gore and pickups. Each stage is a score of beats (`src/zombie/campaign.js`).

Play: Zombie Lab panel → **Arcade Campaign**, or the scene list → *Arcade Campaign: the Abandoned Village*
(`index.html?scene=village`). Controls are the Zombie Lab's (VR: left stick walks, right stick turns, trigger fires,
A/X reloads). No panel in the headset during play: health, ammunition and the stage's messages show only with the
overlay (off-hand grip), or always if the panel's *Arcade Campaign: always show…* option is ticked (off by default). The
results card still appears when a stage ends.

## Stage 1 — The Abandoned Village

Map: `src/village.js` (laid out on the Battlefield grammar as layout `village`). A dirt road comes down from a rise in
the south past a pistol on a crate, runs north through a street of six cottages, opens into a courtyard of five buildings
round a well, and leaves north through a quiet passage into the forest. Warm late-afternoon light (hour 16.4);
materials: cottage stone, timber frames, old planks, mossy wood shingles, rubble footings.

| Beat | Cue | What happens |
|---|---|---|
| 1 Arrival | start | Pistol and 24 rounds on crates by the road. No zombies. A hint if the pistol is left behind. |
| 2 First contact | armed, near the first cottage | One comes round the far side of the first cottage. |
| 3 The street | entering the street (checkpoint) | Two come out between cottages, 3.5 s apart; a third stands at the far end facing away and turns at the shots. 12 rounds on a street crate. |
| 4 Something behind you | past the sixth cottage | 2 s later one comes up the street behind, groaning every ~2 s. |
| 5 The courtyard | entering the courtyard (checkpoint) | Five from west, east, north, north-west and behind, in three waves. 36 rounds on a crate by the well. |
| 6 Departure | courtyard cleared | Quiet; the road north into the forest. The stage ends at its edge with a rank card. |

Ten zombies in all. Every spawn point is hidden by a building from where its beat releases it (except the one meant to
be seen at the end of the street). Dying restarts at the last checkpoint with a full magazine. Cottages, crates, the cart,
barrels, fences and the well block movement, sight and bullets (bullet holes stay on the struck face).

### Measured (SwiftShader, `tools/arcade/village_t.js`; not Quest timings)

- Scene: 23,694 static triangles (ground and village), 350 trees, 11 buildings, 30 props.
- Spawns: hidden from their triggers (sight 0) except the far-street one (0.82, intended); all reachable.
- Scripted bot run (walks the road without stopping, shoots what it sees with aim error): all six beats in order,
  no deaths, 97 s, rank B. A player in the headset will take longer.
- Forest Walk renders bit-identically (33 identity hashes); Zombie Lab levels and gore tests pass.

Not yet measured: frame rate on the Quest.
