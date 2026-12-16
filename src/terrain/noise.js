// Seeded gradient noise for the terrain generator: 2D/3D Perlin-style, fractal, ridged and domain-warped.
// Pure functions of (seed, coordinates): the same seed gives the same world on every machine.

export function hash32(a) {
  a |= 0; a = (a + 0x7ed55d16 + (a << 12)) | 0; a = (a ^ 0xc761c23c ^ (a >>> 19)) | 0; a = (a + 0x165667b1 + (a << 5)) | 0;
  a = ((a + 0xd3a2646c) ^ (a << 9)) | 0; a = (a + 0xfd7046c5 + (a << 3)) | 0; a = (a ^ 0xb55a4f09 ^ (a >>> 16)) | 0; return a >>> 0;
}
export function rng(seed) { let s = hash32(seed) || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const G2 = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071]];
const G3 = [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]];

export function noise2(seed) {
  const h = (i, j) => hash32(i * 374761393 + j * 668265263 + seed * 2147483647);
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fade(fx), v = fade(fy);
    const g = (a, b, dx, dy) => { const q = G2[h(a, b) & 7]; return q[0] * dx + q[1] * dy; };
    const n00 = g(i, j, fx, fy), n10 = g(i + 1, j, fx - 1, fy), n01 = g(i, j + 1, fx, fy - 1), n11 = g(i + 1, j + 1, fx - 1, fy - 1);
    return (n00 + (n10 - n00) * u + (n01 - n00) * v + (n00 - n10 - n01 + n11) * u * v) * 1.4; // ≈ [-1, 1]
  };
}
export function noise3(seed) {
  const h = (i, j, k) => hash32(i * 374761393 + j * 668265263 + k * 1274126177 + seed * 2147483647);
  return (x, y, z) => {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), fx = x - i, fy = y - j, fz = z - k, u = fade(fx), v = fade(fy), w = fade(fz);
    const g = (a, b, c, dx, dy, dz) => { const q = G3[h(a, b, c) % 12]; return q[0] * dx + q[1] * dy + q[2] * dz; };
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(g(i, j, k, fx, fy, fz), g(i + 1, j, k, fx - 1, fy, fz), u), l(g(i, j + 1, k, fx, fy - 1, fz), g(i + 1, j + 1, k, fx - 1, fy - 1, fz), u), v),
      l(l(g(i, j, k + 1, fx, fy, fz - 1), g(i + 1, j, k + 1, fx - 1, fy, fz - 1), u), l(g(i, j + 1, k + 1, fx, fy - 1, fz - 1), g(i + 1, j + 1, k + 1, fx - 1, fy - 1, fz - 1), u), v), w);
  };
}
// fractal sum, ≈ [-1, 1]
export function fbm2(n, oct = 5, lac = 2, gain = 0.5) {
  return (x, y) => { let s = 0, a = 1, f = 1, t = 0; for (let o = 0; o < oct; o++) { s += a * n(x * f + o * 17.3, y * f - o * 9.1); t += a; a *= gain; f *= lac; } return s / t; };
}
// ridged multifractal, [0, 1]: sharp crests where the noise crosses zero
export function ridged2(n, oct = 5, lac = 2.1, gain = 0.5) {
  return (x, y) => { let s = 0, a = 0.5, f = 1, w = 1, t = 0; for (let o = 0; o < oct; o++) { let r = 1 - Math.abs(n(x * f + o * 31.7, y * f + o * 7.7)); r *= r; r *= w; w = Math.min(1, r * 2); s += a * r; t += a; a *= gain; f *= lac; } return s / t; };
}
// domain warp: offset the input of f by another noise field
export function warp2(f, wx, wy, amt) { return (x, y) => f(x + amt * wx(x, y), y + amt * wy(x + 5.2, y + 1.3)); }
