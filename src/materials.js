// Artistic material library: data-driven "visual grammar" definitions with inheritance.
// A material describes HOW a pixel artist draws a substance: palette ramp, cluster grammar,
// edge treatment, highlight/shadow behaviour, environmental response, animation, LOD.
import { NSLOT, SLOT } from './scene.js';

export const FAMILY = { none: 0, stone: 1, grass: 2, dirt: 3, wood: 4, metal: 5, water: 6, foliage: 7, fire: 8, overlay: 9 };
export const FAMILY_NAMES = Object.fromEntries(Object.entries(FAMILY).map(([k, v]) => [v, k]));

// 32 float slots per material -> 8 texels of RGBA32F (texels 6-7: structural / hierarchical / compositional grammar)
export const PARAMS = [
  ['cluster', 'Cluster size (px)', 1, 8, 0.25],
  ['stretch', 'Cluster elongation', 1, 10, 0.1],
  ['angular', 'Cluster angularity', 0, 1, 0.05],
  ['detail', 'Decorative detail frequency', 0, 1, 0.05],
  ['edgeHi', 'Exposed-edge highlights', 0, 1, 0.05],
  ['crevice', 'Crevice / recess darkness', 0, 1, 0.05],
  ['hiSparse', 'Highlight sparsity', 0, 1, 0.05],
  ['toneVar', 'Cluster tone variation', 0, 1, 0.05],
  ['dither', 'Selective dithering', 0, 1, 0.05],
  ['rim', 'Rim light', 0, 1, 0.05],
  ['outline', 'Edge treatment (outline weight)', 0, 1, 0.05],
  ['lodBias', 'Distance simplification bias', 0.25, 4, 0.05],
  ['moss', 'Moss / growth affinity', 0, 1, 0.05],
  ['snow', 'Snow accumulation', 0, 1, 0.05],
  ['wet', 'Wetness response', 0, 1, 0.05],
  ['anim', 'Animation / wind response', 0, 2, 0.05],
  ['structA', 'Structure A', 0, 4, 0.01],
  ['structB', 'Structure B', 0, 4, 0.01],
  ['variant', 'Variant', 0, 3, 1],
  ['weather', 'Weathering', 0, 1, 0.05],
  ['family', 'Family', 0, 9, 1],
  ['rampLo', 'Shadow end of ramp', 0, 4, 1],
  ['rampHi', 'Light end of ramp', 3, 7, 1],
  ['extra', 'Secondary interaction', 0, 1, 0.05],
  ['structure', 'Structural grammar (0 legacy, 1 ashlar, 2 polygonal, 3 strata, 4 fractures, 5 ornament, 6 leaf cards, 7 canopy tufts, 8 growth bark, 9 leaf canopy)', 0, 9, 1],
  ['structScale', 'Structure scale (m)', 0.1, 3, 0.02],
  ['irregularity', 'Irregularity', 0, 1, 0.05],
  ['bevel', 'Bevel width (art px)', 0, 3, 0.25],
  ['relief', 'Selective relief', 0, 1, 0.05],
  ['macroAmp', 'Macro variation (masses)', 0, 1, 0.05],
  ['microDensity', 'Micro detail density', 0, 1, 0.05],
  ['emphasis', 'Compositional sensitivity', 0, 1, 0.05],
];
export const STRUCTURES = ['legacy', 'ashlar coursing', 'polygonal masonry', 'geological strata', 'natural fractures', 'carved ornament', 'leaf cards (botanical)', 'canopy tufts (botanical)', 'growth bark (botanical)', 'leaf canopy (botanical)'];
export const PARAM_GROUPS = [['Material grammar', 0, 24], ['Structure · hierarchy · composition', 24, 32]];
// family-specific labels for the generic structure slots
export const FAMILY_LABELS = {
  stone: { structA: 'Block width (m)', structB: 'Course height (m)', variant: 'Variant (0 natural, 1 masonry)', detail: 'Crack frequency', extra: 'Grass in joints' },
  grass: { structA: 'Blade height (px)', structB: 'Tuft density', variant: 'Variant (0 meadow, 1 dry)', detail: 'Flower frequency', extra: 'Sunlight yellowing' },
  dirt: { structA: 'Pebble size (px)', structB: 'Erosion streaking', variant: 'Variant (0 road, 1 loose, 2 sand)', detail: 'Pebble frequency', extra: 'Footprints' },
  wood: { structA: 'Plank width (m)', structB: 'Knot frequency', variant: 'Variant (0 timber, 1 bark, 2 polished, 3 shingle)', detail: 'Splits', extra: 'Grain contrast' },
  metal: { structA: 'Rivet spacing (m)', structB: 'Scratch frequency', variant: 'Variant (0 iron, 1 steel, 2 bronze, 3 gold)', detail: 'Rivets / ornament', extra: 'Rust / patina spread' },
  water: { structA: 'Glint streak length (px)', structB: 'Ripple scale', variant: 'Variant (0 still, 1 flowing)', detail: 'Glint frequency', extra: 'Reflection strength' },
  foliage: { structA: 'Silhouette raggedness', structB: 'Leaf mass size (m)', variant: 'Variant (0 broadleaf, 1 needle)', detail: 'Fruit / blossom', extra: 'Back-light' },
  fire: { structA: 'Flame height', structB: 'Flicker scale', variant: 'Variant', detail: 'Sparks', extra: 'Smoke' },
};

const P = (o) => o;
export const DEFAULT_LIBRARY = {
  stone: { name: 'Stone (base)', palette: ['#191626', '#2b283a', '#423f52', '#5b5969', '#77757f', '#94918d', '#b4ae9f', '#ddd3ba'],
    params: P({ cluster: 3, stretch: 1.3, angular: 0.85, detail: 0.35, edgeHi: 0.7, crevice: 0.8, hiSparse: 0.5, toneVar: 0.6, dither: 0.35, rim: 0.3, outline: 0.7, lodBias: 1, moss: 0.5, snow: 1, wet: 0.8, anim: 0, structA: 1.1, structB: 0.5, variant: 1, weather: 0.4, family: FAMILY.stone, rampLo: 2, rampHi: 6, extra: 0.4, structure: 1, structScale: 0.6, irregularity: 0.5, bevel: 1, relief: 0.5, macroAmp: 0.5, microDensity: 0.5, emphasis: 0.8 }) },
  castleMasonry: { name: 'Castle masonry', parent: 'stone', palette: ['#1b1622', '#2e2633', '#463c47', '#615459', '#7e6f6d', '#9c8b80', '#bdab95', '#e5d4b4'], params: { weather: 0.5 } },
  towerAshlar: { name: 'Tower ashlar', parent: 'castleMasonry', params: { structA: 0.85, structB: 0.42, detail: 0.25 } },
  limestone: { name: 'Limestone', parent: 'stone', palette: ['#2a2430', '#433c47', '#615a5f', '#827b77', '#a39c90', '#c2bba9', '#ddd6c0', '#f6f0dc'], params: { detail: 0.15, toneVar: 0.4, structA: 1.4, structB: 0.6 } },
  granite: { name: 'Granite', parent: 'stone', palette: ['#17141d', '#2a2430', '#433840', '#5f4f53', '#7d6a69', '#9a8781', '#bcaaa0', '#e2d2c4'], params: { cluster: 1.5, toneVar: 0.95, detail: 0.1 } },
  ruins: { name: 'Ancient ruins', parent: 'castleMasonry', params: { detail: 0.85, weather: 0.95, moss: 0.95, edgeHi: 0.45, extra: 0.9 } },
  naturalRock: { name: 'Natural rock', parent: 'stone', palette: ['#15121a', '#25202a', '#3a3239', '#53484b', '#6e6160', '#8c7d77', '#ad9e92', '#d6c8b6'], params: { variant: 0, structA: 0.75, cluster: 4, toneVar: 0.8, detail: 0.5, moss: 0.7, structure: 4, structScale: 1.5, irregularity: 0.85, relief: 0.75 } },
  polygonal: { name: 'Polygonal masonry', parent: 'castleMasonry', params: { structure: 2, structScale: 0.72, irregularity: 0.75, bevel: 1, relief: 0.55, macroAmp: 0.55, microDensity: 0.5 } },
  cyclopean: { name: 'Cyclopean footing', parent: 'polygonal', palette: ['#1a1520', '#2c2430', '#433942', '#5d5053', '#7a6a66', '#97867b', '#b8a690', '#ddcdb0'], params: { structScale: 1.15, irregularity: 0.9, bevel: 1.5, relief: 0.8, moss: 0.75, microDensity: 0.6 } },
  strataCliff: { name: 'Strata cliff', parent: 'naturalRock', palette: ['#16121a', '#272029', '#3d3238', '#574849', '#73625c', '#927f72', '#b39f8b', '#d9c7ad'], params: { structure: 3, structScale: 0.7, irregularity: 0.6, bevel: 1, relief: 0.7, macroAmp: 0.7, microDensity: 0.45, moss: 0.55 } },
  carvedFrieze: { name: 'Carved frieze', parent: 'carvedTrim', params: { structure: 5, structScale: 0.36, relief: 0.9, bevel: 1, microDensity: 0.3, emphasis: 1 } },
  carvedTrim: { name: 'Carved trim', parent: 'castleMasonry', palette: ['#1d1720', '#332a33', '#4d4247', '#6b5d5e', '#8b7b75', '#ab998c', '#cbb9a3', '#efdfc2'], params: { structA: 0.62, structB: 0.5, edgeHi: 0.95, detail: 0.15, moss: 0.3 } },

  grass: { name: 'Grass (base)', palette: ['#10221a', '#183520', '#244c25', '#35652a', '#4f802e', '#729b37', '#a1b948', '#d7d67a'],
    params: P({ cluster: 3.5, stretch: 1, angular: 0.4, detail: 0.25, edgeHi: 0.2, crevice: 0.4, hiSparse: 0.6, toneVar: 0.55, dither: 0.15, rim: 0.4, outline: 0.15, lodBias: 1, moss: 0, snow: 1, wet: 0.6, anim: 1, structA: 3, structB: 0.55, variant: 0, weather: 0, family: FAMILY.grass, rampLo: 1, rampHi: 6, extra: 0.5 }) },
  meadowGrass: { name: 'Meadow grass', parent: 'grass', params: {} }, // was 'meadow', which the understory overlay row of the same name replaced (grass shaded black)
  lawn: { name: 'Quiet lawn (Tree Lab ground)', parent: 'grass', palette: ['#1a2420', '#22302a', '#2d3e30', '#3a4d35', '#4b5e3c', '#5f7046', '#7a8656', '#a3a676'], params: { detail: 0, toneVar: 0.25, structB: 0.35, extra: 0.1, emphasis: 0.2 } },
  dryGrass: { name: 'Dry grass', parent: 'grass', palette: ['#241e14', '#3a3019', '#544620', '#6f5e27', '#8c7a33', '#a99744', '#c8b660', '#e9dc97'], params: { variant: 1, structA: 2, detail: 0.05 } },

  dirt: { name: 'Dirt (base)', palette: ['#1d1411', '#30221a', '#463223', '#5e432e', '#77583c', '#927150', '#b29069', '#d6b88f'],
    params: P({ cluster: 2, stretch: 1, angular: 0.6, detail: 0.35, edgeHi: 0.3, crevice: 0.6, hiSparse: 0.7, toneVar: 0.6, dither: 0.3, rim: 0.1, outline: 0.2, lodBias: 1, moss: 0.2, snow: 1, wet: 1, anim: 0, structA: 1.5, structB: 0.6, variant: 0, weather: 0, family: FAMILY.dirt, rampLo: 1, rampHi: 6, extra: 0.6 }) },
  path: { name: 'Packed road', parent: 'dirt', params: {} },
  looseSoil: { name: 'Loose soil', parent: 'dirt', params: { variant: 1, detail: 0.6, cluster: 2.5 } },
  sand: { name: 'Shore sand', parent: 'dirt', palette: ['#3a2e25', '#56462f', '#71603d', '#8c7a4c', '#a6935e', '#bfac74', '#d6c58f', '#efe2b7'], params: { variant: 2, detail: 0.15, cluster: 1.5, toneVar: 0.35, rampHi: 5 } },

  wood: { name: 'Wood (base)', palette: ['#1a110d', '#2d1c14', '#452c1d', '#5d3e27', '#785232', '#94693f', '#b48654', '#d9ac77'],
    params: P({ cluster: 2, stretch: 7, angular: 0.3, detail: 0.3, edgeHi: 0.6, crevice: 0.8, hiSparse: 0.4, toneVar: 0.5, dither: 0.1, rim: 0.2, outline: 0.6, lodBias: 1, moss: 0.3, snow: 1, wet: 0.7, anim: 0, structA: 0.26, structB: 0.3, variant: 0, weather: 0.4, family: FAMILY.wood, rampLo: 2, rampHi: 6, extra: 0.6 }) },
  timber: { name: 'Rough timber', parent: 'wood', params: {} },
  polished: { name: 'Polished oak', parent: 'wood', palette: ['#1c0e0b', '#321711', '#4c2417', '#68321d', '#844426', '#a05a32', '#c27b48', '#ecb27a'], params: { variant: 2, weather: 0.1, hiSparse: 0.2, structA: 0.32 } },
  bark: { name: 'Oak bark', parent: 'wood', palette: ['#120e0d', '#211a17', '#332823', '#46382f', '#5a4a3d', '#715f4d', '#8d7a63', '#b09d82'], params: { variant: 1, stretch: 4, crevice: 1, edgeHi: 0.3, moss: 0.6, outline: 0.5 } },
  shingles: { name: 'Slate shingles', parent: 'wood', palette: ['#13131c', '#1f202c', '#2e3040', '#3f4356', '#545a6e', '#6c7488', '#8c94a6', '#bcc3cf'], params: { variant: 3, structA: 0.36, structB: 0.32, moss: 0.5, weather: 0.3 } },

  metal: { name: 'Metal (base)', palette: ['#0d0e12', '#191b22', '#272a33', '#383c46', '#4f545f', '#6d737e', '#9ea5ae', '#eef3f5'],
    params: P({ cluster: 2, stretch: 2, angular: 0.9, detail: 0.5, edgeHi: 1, crevice: 0.9, hiSparse: 0.85, toneVar: 0.25, dither: 0, rim: 0.6, outline: 0.9, lodBias: 1, moss: 0, snow: 0.7, wet: 0.3, anim: 0, structA: 0.35, structB: 0.3, variant: 0, weather: 0.5, family: FAMILY.metal, rampLo: 1, rampHi: 5, extra: 0.6 }) },
  iron: { name: 'Wrought iron', parent: 'metal', params: { extra: 0.75 } },
  steel: { name: 'Steel', parent: 'metal', palette: ['#0d1016', '#1a1f28', '#29303c', '#3b4452', '#55606f', '#77828f', '#a9b4bd', '#f6fbff'], params: { variant: 1, extra: 0.2, hiSparse: 0.7 } },
  bronze: { name: 'Bronze', parent: 'metal', palette: ['#1a0f08', '#2f1a0c', '#4a2a12', '#6a3e18', '#8c5622', '#b07431', '#d39b4c', '#fbe2a2'], params: { variant: 2, extra: 0.5 } },
  gold: { name: 'Gold', parent: 'metal', palette: ['#2a1606', '#47260a', '#6b3f0d', '#935e12', '#bb8419', '#dcac2a', '#f2d35a', '#fffbd6'], params: { variant: 3, extra: 0, hiSparse: 0.6 } },

  water: { name: 'Moat water', palette: ['#0a1828', '#0f2438', '#16324d', '#1e4664', '#295d7c', '#3a7894', '#64a2b8', '#d2f0f0'],
    params: P({ cluster: 3, stretch: 4, angular: 0.2, detail: 0.5, edgeHi: 0, crevice: 0, hiSparse: 0.8, toneVar: 0.4, dither: 0.4, rim: 0, outline: 0, lodBias: 1, moss: 0, snow: 0, wet: 0, anim: 1, structA: 3, structB: 1, variant: 1, weather: 0, family: FAMILY.water, rampLo: 1, rampHi: 5, extra: 0.55 }) },

  foliage: { name: 'Foliage (base)', palette: ['#0c1a15', '#132b1c', '#1d3e23', '#2a5428', '#406b2e', '#5c8534', '#83a242', '#b4c35f'],
    params: P({ cluster: 4.5, stretch: 1.2, angular: 0.3, detail: 0.1, edgeHi: 0.3, crevice: 0.7, hiSparse: 0.5, toneVar: 0.4, dither: 0, rim: 0.5, outline: 0.35, lodBias: 1, moss: 0, snow: 0.8, wet: 0, anim: 1, structA: 0.5, structB: 0.9, variant: 0, weather: 0, family: FAMILY.foliage, rampLo: 1, rampHi: 6, extra: 0.4 }) },
  oak: { name: 'Oak canopy', parent: 'foliage', params: {} },
  // botanical grammar (Tree Lab). Hue-shifted ramp: violet-blue shadow -> teal -> green -> warm yellow light.
  // cluster = leaf cell (px) · detail = lit-fringe leaf detail · edgeHi = highlight intensity · crevice = core depth
  // toneVar = leaf/cluster variation · structA = silhouette serration · relief = cluster vs mass lighting · extra = back-light
  oakTufts: { name: 'Oak canopy (tufts)', parent: 'foliage', palette: ['#141022', '#1b2232', '#1f3a36', '#2b5734', '#4a782d', '#7c9f30', '#b6c944', '#efe8a0'],
    params: { structure: 7, cluster: 2, detail: 0.7, edgeHi: 0.6, crevice: 0.8, hiSparse: 0.6, toneVar: 0.7, structA: 0.55, relief: 0.4, extra: 0.4, outline: 0.7, rampLo: 1.7, rampHi: 6.8, anim: 0, emphasis: 0.8 } },
  oakCards: { name: 'Oak canopy (cards)', parent: 'oakTufts', params: { structure: 6, relief: 0.5 } },
  // D: instanced authored leaf-cluster sprites. detail = leaf edge strength · edgeHi = lit-edge brightness · extra = transmission
  oakLeaves: { name: 'Oak leaves (sprites)', parent: 'oakTufts', params: { structure: 9, extra: 0.75, rampLo: 2.0, rampHi: 6.6 } },
  oakBark: { name: 'Oak bark (growth)', parent: 'bark', palette: ['#150d19', '#241529', '#372137', '#4b2f3a', '#654235', '#875c3c', '#ad7f4a', '#d4aa6a'],
    params: { structure: 8, structA: 0.24, crevice: 0.9, edgeHi: 0.6, toneVar: 0.6, moss: 0.3, outline: 0.6, rampLo: 2.2, rampHi: 6.8 } },
  pine: { name: 'Pine needles', parent: 'foliage', palette: ['#0a1416', '#0f2020', '#152d29', '#1c3c31', '#264c38', '#345f40', '#4b764b', '#709360'], params: { variant: 1, cluster: 3, stretch: 2.2 } },

  fire: { name: 'Fire', palette: ['#3b0d0d', '#6e1a10', '#a8300f', '#d9531a', '#f08a24', '#f7b538', '#fbe07a', '#fffbe0'],
    params: P({ cluster: 2, stretch: 2, angular: 0.5, detail: 0.5, edgeHi: 0, crevice: 0, hiSparse: 0, toneVar: 0.5, dither: 0.3, rim: 0, outline: 0, lodBias: 1, moss: 0, snow: 0, wet: 0, anim: 1, structA: 1, structB: 1, variant: 0, weather: 0, family: FAMILY.fire, rampLo: 2, rampHi: 7, extra: 0 }) },

  // interaction / overlay palettes (used by material interaction rules)
  moss: { name: 'Moss (interaction)', overlay: true, palette: ['#0f1a10', '#182b15', '#223d19', '#2f501d', '#416622', '#577c2a', '#759838', '#a3b85a'] },
  snow: { name: 'Snow (interaction)', overlay: true, palette: ['#2d3352', '#454d73', '#646f96', '#8792b7', '#a9b4d3', '#c7d1e8', '#e3eaf6', '#ffffff'] },
  ice: { name: 'Ice (interaction)', overlay: true, palette: ['#1b2f4a', '#25436a', '#33598a', '#4a75a6', '#6995bf', '#90b7d6', '#bfdcec', '#ffffff'] },
  rust: { name: 'Rust (interaction)', overlay: true, palette: ['#1d0d08', '#33150b', '#4f200e', '#6d2e12', '#8c4019', '#a95722', '#c77a3a', '#e3a462'] },
  patina: { name: 'Patina (interaction)', overlay: true, palette: ['#0f1e1c', '#16302b', '#1f4639', '#2b5e49', '#3d7a5c', '#58977a', '#7fb69b', '#b8dcc4'] },
  soot: { name: 'Soot / char (interaction)', overlay: true, palette: ['#0b0a0b', '#141214', '#1e1b1d', '#2a2628', '#373234', '#463f40', '#574e4d', '#6e6361'] },
  foam: { name: 'Foam (interaction)', overlay: true, palette: ['#3c6a86', '#5a8aa2', '#7aa9bc', '#9cc5d2', '#bcdde6', '#d8eef2', '#eef9fa', '#ffffff'] },
  flowers: { name: 'Flowers (detail)', overlay: true, palette: ['#4a1d3a', '#7a2c4f', '#b4436a', '#e06b8a', '#f0c84a', '#f7e27a', '#f4f0e0', '#ffffff'] },
  // understory (Forest Walk): hue-shifted ramps in the same family as the oak canopy (violet-blue shade -> warm light)
  fern: { name: 'Ferns (understory)', overlay: true, palette: ['#111326', '#152536', '#173a35', '#1f5236', '#2e6a33', '#4c8833', '#7dab3c', '#c2d468'] },
  meadow: { name: 'Grasses (understory)', overlay: true, palette: ['#151627', '#1e2c31', '#29442f', '#3b5f2c', '#5b7c2b', '#84992f', '#b6b948', '#e6db8b'] },
  herb: { name: 'Broadleaf ground cover (understory)', overlay: true, palette: ['#121428', '#182b3b', '#1c4541', '#24613f', '#377e3e', '#5c9b44', '#91bc58', '#cfe189'] },
  litter: { name: 'Leaf litter (understory)', overlay: true, palette: ['#16111a', '#231a20', '#30231f', '#422e22', '#563c27', '#6d4d2e', '#8a6538', '#ad844c'] },
  weathered: { name: 'Weathered wood (interaction)', overlay: true, palette: ['#18171a', '#28262a', '#3b383b', '#514c4d', '#696261', '#847b78', '#a39892', '#c8bdb3'] },
  dryLeaf: { name: 'Sunlit dry tips (detail)', overlay: true, palette: ['#2b2412', '#463a17', '#64541d', '#837026', '#a28c33', '#bea847', '#d8c565', '#f0e49a'] },
  // conifers (Battlefield Lab biomes): needle and bark ramps per species, used in place of the foliage / bark slot palette
  // when a conifer prototype is baked (same violet-blue shade -> warm light family as the oak canopy)
  firNeedles: { name: 'Douglas fir needles', overlay: true, palette: ['#0e1222', '#121d2c', '#15302f', '#1a4431', '#245634', '#386b38', '#5a8740', '#93ad5a'] },
  pineNeedles: { name: 'Pine needles (ponderosa, lodgepole)', overlay: true, palette: ['#121424', '#18252c', '#1e3a2e', '#2a5030', '#3f6731', '#5d8033', '#86a03f', '#bcc466'] },
  spruceNeedles: { name: 'Blue spruce needles', overlay: true, palette: ['#10142a', '#162236', '#1c3443', '#26484f', '#365e5e', '#4f7871', '#73978b', '#aec4b4'] },
  pineBark: { name: 'Ponderosa bark (cinnamon plates)', overlay: true, palette: ['#170c10', '#2a1414', '#43201a', '#5f2f1f', '#7e4227', '#a05a33', '#c27a47', '#e0a266'] },
  firBark: { name: 'Fir / spruce bark', overlay: true, palette: ['#121014', '#1d181d', '#2b2428', '#3b3133', '#4d403f', '#62524d', '#7c695f', '#a08a78'] },
  scalyBark: { name: 'Lodgepole bark (thin, scaly)', overlay: true, palette: ['#141013', '#221a1c', '#332623', '#45342b', '#5a4433', '#71573f', '#8e6f50', '#b39270'] },
  juniper: { name: 'Juniper (understory)', overlay: true, palette: ['#0f1326', '#152233', '#193339', '#20463f', '#2d5a47', '#447352', '#6c9468', '#a8bf8e'] },
  kinnick: { name: 'Kinnikinnick (understory)', overlay: true, palette: ['#0f1420', '#142427', '#17382a', '#1d4d2b', '#2a632d', '#427c33', '#6b9a3f', '#a8c162'] },
  berry: { name: 'Berries, paintbrush (detail)', overlay: true, palette: ['#1a0a10', '#300f16', '#4d141a', '#6e1a1c', '#911f1f', '#b52d25', '#d84c35', '#f08a62'] },
  lupine: { name: 'Lupine (detail)', overlay: true, palette: ['#141433', '#1f1f52', '#2d2a72', '#3e3a92', '#5452ae', '#7270c6', '#9897dc', '#c6c4f0'] },
  needleLitter: { name: 'Pine needle carpet (understory)', overlay: true, palette: ['#150f12', '#241817', '#36221a', '#4b2e1d', '#623c21', '#7c4d28', '#9a6534', '#bd8648'] },
  lichen: { name: 'Lichen (understory)', overlay: true, palette: ['#1a1c20', '#2a2f2f', '#3d4440', '#535c52', '#6b7663', '#869174', '#a6ad8a', '#cfd2ad'] },
  mtnGrass: { name: 'Mountain bunchgrass (understory)', overlay: true, palette: ['#16161f', '#222b2c', '#2f3f33', '#425337', '#5c6a3a', '#7c8442', '#a3a356', '#d1c98a'] },
  // the Abandoned Village (Arcade Campaign): earthy cottage stone, grey weathered planks, mossy brown wooden shingles
  cottageStone: { name: 'Cottage stone', parent: 'castleMasonry', palette: ['#1c1714', '#2e251f', '#433629', '#5b4a37', '#756148', '#8f7a5c', '#ad9776', '#d2bd97'], params: { structA: 0.55, structB: 0.3, detail: 0.5, weather: 0.8, moss: 0.65, toneVar: 0.7, extra: 0.6 } },
  oldPlanks: { name: 'Old planks', parent: 'wood', palette: ['#15120f', '#231d18', '#342b22', '#463a2e', '#5a4b3b', '#6f5e4b', '#8a775f', '#ab977c'], params: { structA: 0.18, weather: 0.85, detail: 0.6, moss: 0.3 } },
  woodShingles: { name: 'Mossy wood shingles', parent: 'wood', palette: ['#14100e', '#221a15', '#33261c', '#463424', '#5a432c', '#6f5635', '#8b6e44', '#ad8d5a'], params: { variant: 3, structA: 0.34, structB: 0.3, moss: 0.75, weather: 0.6, toneVar: 0.6 } },
  mortar: { name: 'Lime mortar (cottage joints)', parent: 'stone', palette: ['#110e0d', '#1b1715', '#26201c', '#312923', '#3c332b', '#483d33', '#564a3e', '#66584a'], params: { variant: 0, structure: 4, detail: 0.2, moss: 0.4 } },
  limewash: { name: 'Limewashed plaster', parent: 'stone', palette: ['#2c251f', '#4a3f34', '#6d604f', '#8d7e68', '#a8987e', '#bcad92', '#cdbfa4', '#e0d4bb'], params: { variant: 0, structure: 4, detail: 0.35, weather: 0.9, moss: 0.35, toneVar: 0.5 } },
  darkness: { name: 'Darkness (open doorways, windows)', parent: 'stone', palette: ['#060508', '#09080b', '#0d0b0f', '#110f13', '#151217', '#19161b', '#1e1a20', '#231f25'], params: { variant: 0, structure: 4, detail: 0, moss: 0, weather: 0 } },
  // the Ravine (Arcade Campaign, stage 3): ochre sandstone strata, warm gray boulders, sun-dried grass and sandy soil
  sandstone: { name: 'Ochre sandstone strata', parent: 'strataCliff', palette: ['#1d1218', '#33201f', '#4f3226', '#6e4a2f', '#8f6638', '#b08447', '#cfa660', '#ecd08e'], params: { moss: 0.08, macroAmp: 0.8, microDensity: 0.4 } },
  ravineRock: { name: 'Warm gray rock', parent: 'naturalRock', palette: ['#18141a', '#29222a', '#3e3438', '#574a49', '#72625a', '#8f7d6d', '#b09b85', '#d6c2a4'], params: { moss: 0.1 } },
  ravineSoil: { name: 'Sandy soil', parent: 'dirt', palette: ['#21150f', '#362416', '#4f3720', '#6a4c2b', '#866338', '#a37e4b', '#c19d65', '#e0c48e'], params: { variant: 1, detail: 0.4, cluster: 2.2, moss: 0.05 } },
};

export const OVERLAY_ROWS = { moss: 24, snow: 25, ice: 26, rust: 27, patina: 28, soot: 29, foam: 30, flowers: 31, weathered: 32, sky: 33, dryLeaf: 34, fern: 35, meadow: 36, herb: 37, litter: 38,
  firNeedles: 39, pineNeedles: 40, spruceNeedles: 41, pineBark: 42, firBark: 43, scalyBark: 44, juniper: 45, kinnick: 46, berry: 47, lupine: 48, needleLitter: 49, lichen: 50, mtnGrass: 51 };
export const PAL_ROWS = 56;

export const DEFAULT_SLOTS = {
  [SLOT.WALL]: 'polygonal', [SLOT.PLINTH]: 'cyclopean', [SLOT.FRIEZE]: 'carvedFrieze', [SLOT.CLIFF]: 'strataCliff', [SLOT.TOWER]: 'towerAshlar', [SLOT.STAIRS]: 'carvedTrim', [SLOT.ROCK]: 'naturalRock',
  [SLOT.GRASS]: 'meadowGrass', [SLOT.DIRT]: 'path', [SLOT.SAND]: 'sand', [SLOT.TIMBER]: 'timber', [SLOT.GATE]: 'polished',
  [SLOT.BARK]: 'bark', [SLOT.FOLIAGE]: 'oak', [SLOT.IRON]: 'iron', [SLOT.BRONZE]: 'bronze', [SLOT.GOLD]: 'gold',
  [SLOT.WATER]: 'water', [SLOT.ROOF]: 'shingles', [SLOT.FIRE]: 'fire', [SLOT.STEEL]: 'steel',
};

const KEY = 'gdpa.materials.v1';
export class MaterialLibrary {
  constructor() {
    this.lib = structuredClone(DEFAULT_LIBRARY);
    this.slots = { ...DEFAULT_SLOTS };
    this.load();
  }
  load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s && s.lib) { this.lib = { ...structuredClone(DEFAULT_LIBRARY), ...s.lib }; this.slots = { ...DEFAULT_SLOTS, ...s.slots }; }
      this.fixSlots();
    } catch (e) { /* storage unavailable */ }
  }
  // a slot must hold a surface material, never an overlay palette (overlays carry no shading parameters)
  fixSlots() { for (const k of Object.keys(this.slots)) { const m = this.lib[this.slots[k]]; if (!m || m.overlay) this.slots[k] = DEFAULT_SLOTS[k]; } }
  save() { try { localStorage.setItem(KEY, JSON.stringify({ lib: this.lib, slots: this.slots })); } catch (e) { /* ignore */ } }
  reset() { this.lib = structuredClone(DEFAULT_LIBRARY); this.slots = { ...DEFAULT_SLOTS }; this.save(); }
  exportJSON() { return JSON.stringify({ lib: this.lib, slots: this.slots }, null, 1); }
  importJSON(txt) {
    const s = JSON.parse(txt);
    if (!s || typeof s.lib !== 'object') throw new Error('Expected {"lib":{...},"slots":{...}}');
    this.lib = { ...structuredClone(DEFAULT_LIBRARY), ...s.lib }; this.slots = { ...DEFAULT_SLOTS, ...(s.slots || {}) }; this.fixSlots(); this.save();
  }
  // resolve inheritance chain
  resolve(id, depth = 0) {
    const m = this.lib[id];
    if (!m || depth > 12) return { palette: DEFAULT_LIBRARY.stone.palette, params: { ...DEFAULT_LIBRARY.stone.params } };
    if (!m.parent) return { name: m.name, palette: [...m.palette], params: { ...(m.params || {}) }, overlay: !!m.overlay };
    const p = this.resolve(m.parent, depth + 1);
    return { name: m.name, palette: m.palette ? [...m.palette] : p.palette, params: { ...p.params, ...(m.params || {}) }, overlay: !!m.overlay };
  }
  // is a value set on this material itself (vs inherited)?
  isOwn(id, key) { const m = this.lib[id]; return key === 'palette' ? !!m.palette : !!(m.params && key in m.params); }
  derive(parentId) {
    let n = 1, id; do { id = parentId + '_v' + n++; } while (this.lib[id]);
    this.lib[id] = { name: (this.lib[parentId].name || parentId).replace(/ \(base\)/, '') + ' variant', parent: parentId, params: {} };
    this.save();
    return id;
  }
  remove(id) {
    if (DEFAULT_LIBRARY[id]) return false;
    for (const k of Object.keys(this.lib)) if (this.lib[k].parent === id) this.lib[k].parent = this.lib[id].parent;
    for (const s of Object.keys(this.slots)) if (this.slots[s] === id) this.slots[s] = DEFAULT_SLOTS[s];
    delete this.lib[id]; this.save(); return true;
  }
}

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const lerp3 = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

// time-of-day keyframes: illustrator's palette transformation, not physical light
const TOD = [
  { h: 0, light: [0.55, 0.62, 0.9], shadow: [0.22, 0.26, 0.48], zen: [8, 12, 34], hor: [30, 40, 78], exp: 0.62 },
  { h: 5.5, light: [0.75, 0.7, 0.9], shadow: [0.35, 0.33, 0.6], zen: [40, 48, 100], hor: [210, 140, 140], exp: 0.75 },
  { h: 7.5, light: [1.08, 0.92, 0.78], shadow: [0.55, 0.55, 0.85], zen: [86, 136, 200], hor: [246, 196, 160], exp: 0.95 },
  { h: 12, light: [1.06, 1.03, 0.97], shadow: [0.68, 0.72, 0.95], zen: [70, 140, 214], hor: [188, 222, 240], exp: 1 },
  { h: 16.5, light: [1.1, 0.98, 0.85], shadow: [0.62, 0.62, 0.9], zen: [78, 130, 204], hor: [230, 214, 190], exp: 1 },
  { h: 18.6, light: [1.18, 0.8, 0.6], shadow: [0.5, 0.42, 0.72], zen: [62, 66, 132], hor: [250, 140, 90], exp: 0.88 },
  { h: 20.2, light: [0.62, 0.6, 0.92], shadow: [0.26, 0.26, 0.52], zen: [16, 20, 52], hor: [80, 60, 110], exp: 0.68 },
  { h: 24, light: [0.55, 0.62, 0.9], shadow: [0.22, 0.26, 0.48], zen: [8, 12, 34], hor: [30, 40, 78], exp: 0.62 },
];
// Artistic-lighting keyframes (stage 6): wider warm/cool separation, golden hour, violet dusk shadows,
// and a moonlit night whose shadows stay readable instead of collapsing to black.
const TOD_ART = [
  { h: 0, light: [0.6, 0.72, 1.0], shadow: [0.3, 0.34, 0.62], zen: [10, 16, 44], hor: [36, 52, 96], exp: 0.7 },
  { h: 5.5, light: [0.86, 0.72, 0.86], shadow: [0.4, 0.36, 0.66], zen: [44, 52, 110], hor: [226, 150, 140], exp: 0.78 },
  { h: 7.5, light: [1.12, 0.92, 0.74], shadow: [0.56, 0.58, 0.9], zen: [86, 136, 204], hor: [248, 200, 160], exp: 0.96 },
  { h: 12, light: [1.07, 1.03, 0.94], shadow: [0.64, 0.7, 0.98], zen: [70, 140, 214], hor: [188, 222, 240], exp: 1 },
  { h: 16.5, light: [1.13, 0.98, 0.8], shadow: [0.58, 0.6, 0.94], zen: [76, 128, 206], hor: [234, 214, 186], exp: 1 },
  { h: 17.8, light: [1.24, 0.9, 0.62], shadow: [0.52, 0.5, 0.86], zen: [74, 96, 174], hor: [252, 178, 112], exp: 0.96 },
  { h: 18.6, light: [1.26, 0.76, 0.52], shadow: [0.5, 0.4, 0.78], zen: [60, 58, 132], hor: [252, 132, 84], exp: 0.9 },
  { h: 20.2, light: [0.7, 0.62, 0.96], shadow: [0.32, 0.3, 0.6], zen: [18, 22, 60], hor: [92, 64, 116], exp: 0.72 },
  { h: 24, light: [0.6, 0.72, 1.0], shadow: [0.3, 0.34, 0.62], zen: [10, 16, 44], hor: [36, 52, 96], exp: 0.7 },
];
// overcast: diffuse light, flattened warm/cool contrast, grey-blue sky; applied to any time of day
function applyOvercast(t, o) {
  if (!(o > 0)) return t;
  const grey = (c, k) => { const m = (c[0] + c[1] + c[2]) / 3; return c.map((x) => x + (m - x) * k); };
  const mid = lerp3(t.light, t.shadow, 0.45);
  return { ...t, light: grey(lerp3(t.light, mid, 0.5 * o), 0.6 * o), shadow: grey(lerp3(t.shadow, mid, 0.55 * o), 0.5 * o),
    zen: lerp3(t.zen, grey(t.hor, 0.8).map((x) => x * 0.8), 0.8 * o), hor: lerp3(t.hor, grey(t.hor, 0.85), 0.8 * o),
    lightKey: grey(t.lightKey, 0.7 * o), shadowKey: grey(t.shadowKey, 0.4 * o), sun: t.sun * (1 - 0.82 * o), exp: t.exp * (1 - 0.08 * o), overcast: o };
}
export function timeOfDay(h, opt = {}) {
  const t = timeOfDay0(h, opt.art ? TOD_ART : TOD);
  return applyOvercast(t, opt.overcast || 0);
}
function timeOfDay0(h, TOD) {
  let i = 0; while (i < TOD.length - 2 && h >= TOD[i + 1].h) i++;
  const a = TOD[i], b = TOD[i + 1], t = (h - a.h) / (b.h - a.h);
  const L = (k) => lerp3(a[k], b[k], t);
  const th = ((h - 6) / 12) * Math.PI;
  const day = Math.sin(th);
  let dir, strength;
  if (day > 0.06) { dir = [Math.cos(th) * 0.9, Math.max(day, 0.12), 0.65]; strength = Math.min(1, 0.35 + day * 1.2); }
  else { dir = [-0.35, 0.75, 0.45]; strength = 0.4; } // moonlight
  const l = Math.hypot(...dir);
  const sh = L('shadow'), li = L('light'), zz = L('zen'), hh = L('hor');
  return { shadowKey: [sh[0] * 0.8 + zz[0] / 255 * 0.2, sh[1] * 0.8 + zz[1] / 255 * 0.2, sh[2] * 0.8 + zz[2] / 255 * 0.2].map((x, k) => x * [0.85, 0.9, 1.15][k]), lightKey: [li[0] * 0.85 + hh[0] / 255 * 0.15, li[1] * 0.85 + hh[1] / 255 * 0.15, li[2] * 0.85 + hh[2] / 255 * 0.15].map((x, k) => x * [1.08, 1.0, 0.86][k]), light: L('light'), shadow: L('shadow'), zen: L('zen'), hor: L('hor'), exp: a.exp + (b.exp - a.exp) * t, sunDir: dir.map((x) => x / l), sun: strength, night: day < 0.06 ? 1 : 0, overcast: 0 };
}

// Pack the library into GPU textures: params (RGBA32F, 6 x NSLOT) and palettes (RGBA8, 8 x 32)
// Scene-wide palette harmonization: every ramp's shadow end is pulled toward one shared
// shadow hue and its light end toward the key-light hue, so different materials read as one illustration.
const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
export function packMaterials(ml, tod, harmony = 0) {
  const params = new Float32Array(PARAMS.length * NSLOT);
  const pal = new Uint8Array(8 * 4 * PAL_ROWS);
  const writePal = (row, colors) => {
    colors.forEach((h, i) => {
      const c = hex(h), t = i / 7;
      const tint = lerp3(tod.shadow, tod.light, Math.pow(t, 0.8));
      let o = c.map((x, k) => x * tint[k] * tod.exp);
      if (harmony > 0 && row !== OVERLAY_ROWS.sky) {
        const L = lum(o);
        const key = t < 0.5 ? tod.shadowKey : tod.lightKey; // hue targets with the same luminance
        const kl = lum(key) || 1;
        const tgt = key.map((x) => x * L / kl);
        const w = harmony * (t < 0.5 ? 0.55 * (1 - t * 2) + 0.12 : 0.3 * (t - 0.5) * 2 + 0.08);
        o = lerp3(o, tgt, w);
      }
      for (let k = 0; k < 3; k++) pal[(row * 8 + i) * 4 + k] = Math.max(0, Math.min(255, o[k]));
      pal[(row * 8 + i) * 4 + 3] = 255;
    });
  };
  for (let s = 0; s < NSLOT; s++) {
    const id = ml.slots[s];
    if (!id) continue;
    const m = ml.resolve(id);
    PARAMS.forEach(([k], i) => { params[s * PARAMS.length + i] = m.params[k] ?? 0; });
    writePal(s, m.palette);
  }
  for (const [k, row] of Object.entries(OVERLAY_ROWS)) {
    if (k === 'sky') continue;
    writePal(row, ml.resolve(k).palette);
  }
  // sky: banded gradient horizon -> zenith (8 steps)
  for (let i = 0; i < 8; i++) {
    const c = lerp3(tod.hor, tod.zen, Math.pow(i / 7, 0.9));
    for (let k = 0; k < 3; k++) pal[(OVERLAY_ROWS.sky * 8 + i) * 4 + k] = c[k];
    pal[(OVERLAY_ROWS.sky * 8 + i) * 4 + 3] = 255;
  }
  return { params, pal };
}
