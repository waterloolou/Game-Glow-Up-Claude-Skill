// Small shared helpers: seeded random numbers and smooth noise.
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export function random(seed = 1) {
  // same seed, same world
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(x, y, s) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Value noise, 0..1. Pass `period` to make it tile.
export function noise(x, y, seed = 0, period = 0) {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    fx = x - ix,
    fy = y - iy;
  const w = (v) => (period ? ((v % period) + period) % period : v);
  const u = fx * fx * (3 - 2 * fx),
    v = fy * fy * (3 - 2 * fy);
  return lerp(
    lerp(hash(w(ix), w(iy), seed), hash(w(ix + 1), w(iy), seed), u),
    lerp(hash(w(ix), w(iy + 1), seed), hash(w(ix + 1), w(iy + 1), seed), u),
    v,
  );
}

export function fbm(x, y, octaves = 5, seed = 0, period = 0) {
  let sum = 0,
    amp = 0.5,
    total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x, y, seed + i * 17, period);
    total += amp;
    x *= 2;
    y *= 2;
    period *= 2;
    amp *= 0.5;
  }
  return sum / total;
}

// Distance to the nearest random point (cells, pebbles, cracks). Returns [nearest, second, cell id].
export function cells(x, y, seed = 0, period = 0) {
  const ix = Math.floor(x),
    iy = Math.floor(y);
  let a = 9,
    b = 9,
    id = 0;
  const w = (v) => (period ? ((v % period) + period) % period : v);
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const cx = w(ix + i),
        cy = w(iy + j);
      const d = Math.hypot(ix + i + hash(cx, cy, seed) - x, iy + j + hash(cx, cy, seed + 1) - y);
      if (d < a) {
        b = a;
        a = d;
        id = hash(cx, cy, seed + 2);
      } else if (d < b) b = d;
    }
  return [a, b, id];
}
