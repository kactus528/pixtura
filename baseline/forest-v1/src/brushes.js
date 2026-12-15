// Artistic brushstroke library: deliberately authored pixel clusters ("marks"), stored as SEMANTIC
// SHADING ROLES, never as colours, so each mark inherits the palette, lighting band and environmental
// state of the surface it is drawn on. The grammar (shaders.js) decides which mark, where, which way
// round, how big and how often; this module only holds the marks and packs them for the GPU.
//
// Role codes in an authored stamp:
//   .  transparent (no mark)          4  base (coverage only, keeps the surface tone)
//   1  deep shadow / cavity            5  facet: lit if it faces the light, shadowed if not
//   2  shadow                          6  light
//   3  half-shadow                     7  highlight
// Palette modes: 'self' = the surface's own ramp (roles as above); an overlay row name (moss, foam,
// grass…) = that ramp, with roles as offsets around the current light band; 'abs:<row>' = roles are
// absolute ramp indices (used for flower colours).
// "into" is the direction (y up) the mark grows into from its anchor; the grammar rotates/flips the
// mark to match its structural context (e.g. into the stone from a corner, up from a wall base).

export const KINDS = ['chip', 'fracture', 'erosion', 'mineral', 'moss', 'creeper', 'tuft', 'flower', 'weed', 'knot', 'carving', 'foam'];

export const DEFAULT_BRUSHES = [
  { name: 'Corner chip, small', kind: 'chip', pal: 'self', anchor: [0, 0], into: [1, -1], rows: ['55..', '512.', '.2..'] },
  { name: 'Corner chip, spalled', kind: 'chip', pal: 'self', anchor: [0, 0], into: [1, -1], rows: ['555..', '5112.', '.12..', '.2...'] },
  { name: 'Corner chip, deep', kind: 'chip', pal: 'self', anchor: [0, 0], into: [1, -1], rows: ['5555.', '5111.', '5112.', '.12..', '..3..'] },
  { name: 'Fracture, stepped', kind: 'fracture', pal: 'self', anchor: [5, 2], into: [1, 0], rows: ['11..........', '.111........', '..66111.....', '.....66111..', '........6611'] },
  { name: 'Fracture, branching', kind: 'fracture', pal: 'self', anchor: [4, 3], into: [1, 0], rows: ['1.........', '.11.......', '..611.....', '...6.11...', '...1.6111.', '..1....66.'] },
  { name: 'Erosion pits', kind: 'erosion', pal: 'self', anchor: [2, 2], into: [0, 1], rows: ['1....', '6.12.', '..66.', '1....', '6....'] },
  { name: 'Erosion pit pair', kind: 'erosion', pal: 'self', anchor: [1, 1], into: [0, 1], rows: ['.11.', '1236', '.66.'] },
  { name: 'Lime run-off', kind: 'mineral', pal: 'self', anchor: [1, 0], into: [0, -1], rows: ['.6.', '.6.', '66.', '.6.', '.7.', '.66', '..6', '..6'] },
  { name: 'Rain streak', kind: 'mineral', pal: 'self', anchor: [0, 0], into: [0, -1], rows: ['3.', '3.', '33', '.3', '.3', '.3', '3.', '3.', '3.'] },
  { name: 'Moss cushion', kind: 'moss', pal: 'moss', anchor: [4, 4], into: [0, 1], rows: ['....6....', '..466.4..', '.4646463.', '344644634', '.3433432.'] },
  { name: 'Moss tuft', kind: 'moss', pal: 'moss', anchor: [3, 3], into: [0, 1], rows: ['..66...', '.46463.', '3446443', '.33.3..'] },
  { name: 'Moss creeping up a joint', kind: 'moss', pal: 'moss', anchor: [1, 7], into: [0, 1], rows: ['.6..', '.46.', '64..', '.4..', '463.', '.43.', '343.', '.33.'] },
  { name: 'Ivy at wall base', kind: 'creeper', pal: 'grass', anchor: [3, 4], into: [0, 1], rows: ['.6...6.', '.46.64.', '..444..', '.34.43.', '3334333'] },
  { name: 'Weed at wall base', kind: 'creeper', pal: 'grass', anchor: [2, 6], into: [0, 1], rows: ['..6..', '.6.4.', '.4.4.', '4.44.', '.44.3', '.343.', '3343.'] },
  { name: 'Grass clump', kind: 'tuft', pal: 'grass', anchor: [3, 3], into: [0, 1], rows: ['.6..6.', '4646.4', '34443.', '.333..'] },
  { name: 'Grass clump, low', kind: 'tuft', pal: 'grass', anchor: [2, 2], into: [0, 1], rows: ['.6.6.', '46464', '.343.'] },
  { name: 'Flower, pink', kind: 'flower', pal: 'abs:flowers', anchor: [1, 1], into: [0, 1], rows: ['.3.', '353', '.3.'] },
  { name: 'Flower, white', kind: 'flower', pal: 'abs:flowers', anchor: [1, 1], into: [0, 1], rows: ['.6.', '656', '.6.'] },
  { name: 'Flower pair', kind: 'flower', pal: 'abs:flowers', anchor: [2, 1], into: [0, 1], rows: ['.2..', '252.', '.2.6', '..64'] },
  { name: 'Weed', kind: 'weed', pal: 'grass', anchor: [2, 4], into: [0, 1], rows: ['6...6', '.6.6.', '..4..', '.343.', '33433'] },
  { name: 'Knot', kind: 'knot', pal: 'self', anchor: [3, 2], into: [1, 0], rows: ['..222..', '.21112.', '2116112', '.21112.', '..222..'] },
  { name: 'Knot, small', kind: 'knot', pal: 'self', anchor: [2, 1], into: [1, 0], rows: ['.222.', '21612', '.222.'] },
  { name: 'Rosette', kind: 'carving', pal: 'self', anchor: [3, 3], into: [0, 1], rows: ['..363..', '.36763.', '3672763', '6761676', '3672763', '.31113.', '..111..'] },
  { name: 'Foam curl', kind: 'foam', pal: 'foam', anchor: [3, 1], into: [1, 0], rows: ['.67.6..', '6776776', '.66.66.'] },
  { name: 'Foam fleck', kind: 'foam', pal: 'foam', anchor: [2, 1], into: [1, 0], rows: ['.67..', '67766'] },
];

export const MAXB = 48, CELL = 16, ACOLS = 8;

// pack a brush list into an R8 atlas of role codes + per-brush metadata arrays for the shader
export function packBrushes(list, palRow) {
  const sorted = [...list].filter((b) => KINDS.includes(b.kind)).sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)).slice(0, MAXB);
  const rowsN = Math.ceil(MAXB / ACOLS);
  const W = ACOLS * CELL, H = rowsN * CELL, atlas = new Uint8Array(W * H);
  const meta = new Float32Array(MAXB * 4), info = new Float32Array(MAXB * 4), dir = new Float32Array(MAXB * 4), kinds = new Float32Array(16 * 4);
  sorted.forEach((b, i) => {
    const ax = (i % ACOLS) * CELL, ay = Math.floor(i / ACOLS) * CELL;
    const h = Math.min(b.rows.length, CELL), w = Math.min(Math.max(...b.rows.map((r) => r.length)), CELL);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const ch = b.rows[y][x] || '.';
      atlas[(ay + y) * W + ax + x] = ch >= '1' && ch <= '7' ? +ch : 0;
    }
    meta.set([ax, ay, w, h], i * 4);
    let mode = 0, row = -1;
    if (b.pal && b.pal !== 'self') {
      const abs = b.pal.startsWith('abs:'), nm = abs ? b.pal.slice(4) : b.pal;
      row = palRow(nm); mode = row < 0 ? 0 : (abs ? 2 : 1);
    }
    info.set([b.anchor?.[0] ?? 0, b.anchor?.[1] ?? 0, row, mode], i * 4);
    const d = b.into || [0, 1], l = Math.hypot(d[0], d[1]) || 1;
    dir.set([d[0] / l, d[1] / l, 0, 0], i * 4);
  });
  KINDS.forEach((k, ki) => {
    const first = sorted.findIndex((b) => b.kind === k), count = sorted.filter((b) => b.kind === k).length;
    kinds.set([first < 0 ? 0 : first, count, 0, 0], ki * 4);
  });
  return { atlas, W, H, meta, info, dir, kinds, count: sorted.length };
}

// ---- artist import: a PNG whose grey level encodes the role (alpha 0 or black = transparent;
// grey bands 1..7 = role 1..7, i.e. round(grey / 255 * 7)), plus JSON metadata describing each mark's
// rectangle in the PNG: [{name, kind, x, y, w, h, anchor:[ax,ay], into:[dx,dy], pal:'self'|'moss'|…}]
export async function importBrushPNG(file, metaList) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('Could not read the PNG')); im.src = url; });
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
    const px = cx.getImageData(0, 0, img.width, img.height).data;
    return metaList.map((m) => {
      if (!KINDS.includes(m.kind)) throw new Error(`Unknown kind "${m.kind}" (use one of ${KINDS.join(', ')})`);
      const rows = [];
      for (let y = 0; y < Math.min(m.h, CELL); y++) {
        let r = '';
        for (let x = 0; x < Math.min(m.w, CELL); x++) {
          const k = ((m.y + y) * img.width + m.x + x) * 4;
          const role = px[k + 3] < 128 ? 0 : Math.round((px[k] * 0.299 + px[k + 1] * 0.587 + px[k + 2] * 0.114) / 255 * 7);
          r += role ? String(role) : '.';
        }
        rows.push(r);
      }
      return { name: String(m.name || m.kind).slice(0, 60), kind: m.kind, pal: m.pal || 'self', anchor: m.anchor || [0, 0], into: m.into || [0, 1], rows };
    });
  } finally { URL.revokeObjectURL(url); }
}
