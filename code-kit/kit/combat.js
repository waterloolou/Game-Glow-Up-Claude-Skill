// Combat effects built from layers. Every layer is worked out from the time alone, so a move can be scrubbed, slowed, looped or joined late.
//   const combat = createCombat({ scene, world, sound });          world is createMatter: hits then shake, ring and swing the things nearby
//   combat.warm(renderer, camera);                                 once while loading, so the first cast does not freeze
//   const c = combat.cast('crossCut', { at: player.position, yaw: player.rotation.y, palette: 'ember', scale: 1 });
//   each frame: combat.update(dt, camera);      online: send the move, place, yaw and start time, nothing else
// c.time can be set (seconds). c.part('ring').color('#ff0') or .visible = false. cast(..., { phase: 'second cut' }) plays one piece.
// Damage belongs to the game: use MOVES[name].hits for the times, and never read it from the pictures.
import * as THREE from "three";
import { clamp, random } from "./util.js";

export const PALETTES = {
  // main: the color people name. core: small and nearly white. dark: smoke and the far side, which keeps the shape readable on a bright ground
  tide: ["#2f8cff", "#e4f7ff", "#0b2348"],
  ember: ["#ff5a1c", "#fff0c8", "#3a0f08"],
  venom: ["#5be02a", "#f2ffd0", "#0f2a12"],
  dusk: ["#9a4dff", "#f3e4ff", "#1d0d38"],
  gold: ["#ffb52e", "#fffbe4", "#3b2506"],
  frost: ["#8fe6ff", "#ffffff", "#1b3a4a"],
  blood: ["#e0142e", "#ffd9d0", "#2a0408"],
};
// One color in, a whole matching palette out.
export function paletteFrom(hex) {
  const c = new THREE.Color(hex),
    h = {};
  c.getHSL(h);
  const of = (s, l) => "#" + new THREE.Color().setHSL(h.h, s, l).getHexString();
  return [hex, of(Math.min(1, h.s), 0.94), of(Math.min(0.75, h.s), 0.09)];
}

export const pal = (p) => (Array.isArray(p) ? p : PALETTES[p] || paletteFrom(p)); // a list of three, a name, or any one color

const NOISE = /* glsl */ `
  float h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
  float fb(vec2 p){ return n2(p) * .55 + n2(p * 2.1 + 3.7) * .3 + n2(p * 4.3 + 9.1) * .15; }
  float n1(float x){ float i = floor(x), f = fract(x); return mix(h2(vec2(i, 7.)), h2(vec2(i + 1., 7.)), f * f * (3. - 2. * f)); }`;
const HEAD =
  "uniform float p, t, seed, power, k1, k2; uniform vec3 A, B, C; varying vec2 vUv; varying vec3 vN, vE;" +
  NOISE;
const OUT = /* glsl */ `void put(vec3 glow, float a, float cover){ a = clamp(a, 0., 1.); gl_FragColor = vec4(glow * a * power, a * cover); if (a < .003) discard; }`; // glow adds, cover hides what is behind, in one blend mode
const PLAIN = "vec3 q = position;";

// geometry, vertex moves, fragment. p runs 0 to 1 over the layer's life; t is seconds since it began.
const ring = (a, b, seg = 96, rows = 1) => new THREE.RingGeometry(a, b, seg, rows),
  tube = (r0, r1, h, seg = 48, rows = 24) => {
    const g = new THREE.CylinderGeometry(r1, r0, h, seg, rows, true);
    g.translate(0, h / 2, 0);
    return g;
  };
function arc(span = 2.6, seg = 72, rows = 6) {
  const P = [],
    U = [],
    I = [];
  for (let i = 0; i <= seg; i++)
    for (let j = 0; j <= rows; j++) {
      const u = i / seg,
        v = j / rows,
        a = (u - 0.5) * span,
        w = 0.5 * Math.sin(Math.PI * clamp(u * 0.96 + 0.02)) ** 0.7,
        r = 1 - w * (1 - v);
      P.push(Math.sin(a) * r, 0.05 * Math.sin(v * Math.PI), Math.cos(a) * r);
      U.push(u, v);
      if (i < seg && j < rows) {
        const q = i * (rows + 1) + j;
        I.push(q, q + rows + 1, q + 1, q + 1, q + rows + 1, q + rows + 2);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}
function gash(seed = 1, seg = 26) {
  // a real opening: torn lips that stand up, sloping walls and a dark floor, never a flat sticker
  const r = random(seed),
    P = [],
    U = [],
    I = [],
    rows = [
      [-1.55, 0, 0],
      [-1.05, 0.3, 0.12],
      [-0.62, 0.2, 0.3],
      [-0.12, 0.012, 0.9],
      [0.12, 0.012, 0.9],
      [0.62, 0.2, 0.3],
      [1.05, 0.3, 0.12],
      [1.55, 0, 0],
    ];
  for (let i = 0; i <= seg; i++) {
    const u = i / seg,
      w = Math.sin(Math.PI * clamp(u * 0.94 + 0.03)) ** 0.6,
      zig = (r() - 0.5) * 0.5;
    rows.forEach(([x, y, d], j) => {
      const out = Math.abs(x) > 0.5,
        k = out ? 0.7 + r() * 0.7 : 1;
      P.push((x * k + zig) * 0.16 * w, y * k * 0.5 * w + 0.01, u - 0.5 + (out ? (r() - 0.5) * 0.05 : 0));
      U.push(u, d);
      if (i < seg && j < 7) {
        const q = i * 8 + j;
        I.push(q, q + 8, q + 1, q + 1, q + 8, q + 9);
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  const f = g.toNonIndexed();
  f.computeVertexNormals();
  return f;
}
function blade() {
  const s = [
      [0, 0],
      [0.07, 0.35],
      [0.1, 1.15],
      [0.24, 1.22],
      [0.05, 1.27],
      [0.045, 1.6],
      [0, 1.66],
    ],
    P = [],
    I = [];
  for (const [x, y] of s) P.push(-x, y, 0, 0, y, x * 0.28, x, y, 0, 0, y, -x * 0.28);
  for (let i = 0; i < s.length - 1; i++)
    for (let j = 0; j < 4; j++) {
      const a = i * 4 + j,
        b = i * 4 + ((j + 1) % 4);
      I.push(a, b, a + 4, b, b + 4, a + 4);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute(
      P.map((_, i) => i)
        .filter((i) => i % 3 === 0)
        .flatMap((i) => [0.5 + P[i] * 2, P[i + 1] / 1.66]),
      2,
    ),
  );
  g.setIndex(I);
  const f = g.toNonIndexed();
  f.computeVertexNormals();
  return f;
}

const KINDS = {
  slash: {
    geo: () => arc(),
    life: 0.42,
    v: "vec3 q = position; float grow = 1. + .1 * p; q *= grow; q.y += .1 * k1 * (uv.x - .5) * (1. - uv.y);",
    f: `float head = 1.08 * (1. - pow(1. - clamp(p / .34, 0., 1.), 2.2)), age = head - vUv.x, gone = smoothstep(.3, 1., p);
    float s = n2(vec2(vUv.x * 5. + seed - t * 2.5, vUv.y * 26.)) * .6 + fb(vec2(vUv.x * 9. - t * 4. + seed, vUv.y * 7.)) * .5, ends = smoothstep(0., .1, vUv.x) * smoothstep(1., .92, vUv.x), in_ = smoothstep(0., .5, vUv.y);
    float a = smoothstep(0., .02, age) * ends * smoothstep(gone * 1.15 + age * .22 - .1, gone * 1.15 + age * .22 + .24, s * (.45 + in_ * .75)); float edge = pow(vUv.y, 9.), lead = exp(-age * 9.) * in_;
    vec3 c = mix(C * 1.4, A * 1.7, smoothstep(.05, .6, in_ * s * 1.5)); c = mix(c, B * 3.4, clamp(edge * (1. - gone) * 1.1 + lead * .8, 0., 1.)); put(c, a * (.35 + .65 * in_), .5 * (1. - edge));`,
  },
  ring: {
    geo: () => {
      const g = ring(0.02, 1, 96, 12);
      g.rotateX(-Math.PI / 2);
      return g;
    },
    life: 0.6,
    v:
      PLAIN +
      "float r = length(q.xz), grow = 1. - pow(1. - p, 3.); q.xz *= grow; q.y += .02 + k1 * .07 * exp(-pow((r - .86) * 9., 2.)) * (1. - p);",
    f: `float r = length(vUv - .5) * 2., a = atan(vUv.y - .5, vUv.x - .5), n = fb(vec2(a * 5. + seed, r * 5. - t * 3.)) * .6 + n2(vec2(a * 22., r * 2.)) * .4, band = smoothstep(.45 + .4 * p, .93, r) * smoothstep(1., .96, r); float al = band * smoothstep(p * 1.05 - .15, p * 1.05 + .2, n + .12); put(mix(A * (.7 + n * .9), B * 1.5, pow(smoothstep(.84, .97, r), 3.) * (1. - p) * (.4 + n)), al, .25);`,
  },
  shell: {
    geo: () => new THREE.IcosahedronGeometry(1, 5),
    life: 0.35,
    v: PLAIN + "q *= 1. - pow(1. - p, 3.) * .9;",
    f: `float f = pow(1. - abs(dot(normalize(vN), normalize(vE))), 2.2), n = fb(vUv * vec2(14., 9.) + seed + t); put(mix(A * 1.1, B * 1.3, f * (1. - p)), (f * .75 + .02) * smoothstep(p * 1.1 - .2, p * 1.1 + .15, n + .1), .1);`,
  },
  beam: {
    geo: () => tube(1, 1, 1),
    life: 1,
    v: "vec3 q = position; float open = smoothstep(0., .08, p - .12) * (1. - smoothstep(.72, 1., p)), thin = .05 * smoothstep(0., .03, p); float w = mix(thin, 1., open) * (1. + .09 * sin(t * 47. + position.y * 18.) * open); w *= 1. + .55 * open * exp(-position.y * 9.); q.xz *= w;",
    f: `float f = abs(dot(normalize(vec3(vN.x, 0., vN.z)), normalize(vec3(vE.x, 0., vE.z)))), on = smoothstep(.1, .2, p) * (1. - smoothstep(.75, 1., p)), n = fb(vec2(vUv.x * 12. + seed, vUv.y * 7. * k2 + t * 11.)) * .7 + n2(vec2(vUv.x * 40., vUv.y * 2. + t * 16.)) * .3; float c = smoothstep(.45, .95, f); put(mix(mix(A * .9, A * 1.9, n), B * 1.5, pow(c, 3.) * (.3 + .7 * n) * (.45 + .4 * on)), mix(.8, smoothstep(.28, .62, n + f * .45 - .1) * (.3 + f * .7), on) * smoothstep(1., .93, vUv.y * .999) * (1. - smoothstep(.9, 1., p)), .35 * on);`,
  },
  pillar: {
    geo: () => tube(1, 0.72, 1, 40, 20),
    life: 0.9,
    v:
      PLAIN +
      "float rise = 1. - pow(1. - clamp(p / .3, 0., 1.), 3.); q.y *= rise * (.75 + .5 * n1(seed + atan(q.x, q.z) * 1.9 + 5.)); q.xz *= (.55 + .45 * rise) * (1. + .25 * q.y * p) + .07 * sin(q.y * 9. - t * 14.);",
    f: `float n = fb(vec2(vUv.x * 9. + seed, vUv.y * 2.6 - t * 3.4)), cut = smoothstep(.2, 1., p) * .85 + vUv.y * .62; float a = smoothstep(cut - .06, cut + .24, n + .12); put(mix(C * 1.6, mix(A * 1.3, B * 1.3, smoothstep(.3, .0, vUv.y + p * .6) * .7), smoothstep(cut - .05, cut + .4, n)), a, .5);`,
  },
  funnel: {
    geo: () => {
      const g = tube(0.2, 1, 1, 56, 30);
      return g;
    },
    life: 2.4,
    v:
      PLAIN +
      "float open = smoothstep(0., .2, p) * (1. - smoothstep(.8, 1., p)); float w = (.35 + .65 * pow(q.y, 1.3)) * (.3 + .7 * open); q.xz *= w / max(.2 + .8 * q.y, .2); q.x += .14 * sin(q.y * 4. - t * 3.) * q.y; q.z += .14 * cos(q.y * 3.4 - t * 2.6) * q.y; q.y *= .2 + .8 * open;",
    f: `float open = smoothstep(0., .15, p) * (1. - smoothstep(.78, 1., p)), sw = vUv.x * 3. - vUv.y * 1.6 + t * 1.7, n = n2(vec2(fract(sw / 3.) * 9. * k2, vUv.y * 20. + sw * 2. + seed)) * .55 + fb(vec2(fract(sw / 3.) * 12., vUv.y * 5. - t * 1.2)) * .5; float f = 1. - abs(dot(normalize(vN), normalize(vE))); put(mix(mix(C * 2., A * 1.2, n), B * 1.6, smoothstep(.68, .9, n) * .7 + f * .1), smoothstep(.34, .62, n + f * .16) * open * smoothstep(1., .82, vUv.y) * .85, .6);`,
  },
  bolt: {
    geo: () => new THREE.PlaneGeometry(1, 1, 1, 40),
    life: 0.4,
    v: "vec3 q = vec3(0.); float y = uv.y, step_ = floor(t * 24.); q.y = y; float amp = sin(3.1416 * min(1., y * 1.15 + .04)) * .16 * k1, s = seed + step_ * 3.7; vec2 o = vec2(n1(y * 7. + s) - .5 + .5 * (n1(y * 19. + s) - .5), n1(y * 6. + s + 40.) - .5 + .5 * (n1(y * 21. + s) - .5)) * 2. * amp; q.xz = o; float wide = position.x * (.055 + .03 * n1(y * 11. + s)) * k2; billboard = wide;",
    board: true,
    f: `float step_ = floor(t * 24.), flick = .55 + .45 * step(.3, h2(vec2(step_, seed))), x = abs(vUv.x - .5) * 2., on = smoothstep(1. - p * 14., 1. - p * 14. - .05, 1. - vUv.y) * (1. - smoothstep(.45, 1., p)); put(mix(A * 1.8, B * 5., smoothstep(.34, .1, x)), (smoothstep(.36, .16, x) + .32 * pow(1. - x, 2.)) * flick * on, .0);`,
  },
  glyph: {
    geo: () => {
      const g = new THREE.PlaneGeometry(2, 2);
      g.rotateX(-Math.PI / 2);
      return g;
    },
    life: 1.4,
    v:
      PLAIN +
      "float a_ = t * .35 * k1, s_ = sin(a_), c_ = cos(a_); q.xz = mat2(c_, -s_, s_, c_) * q.xz * (1. + .04 * sin(t * 6.)); q.y += .03;",
    f: `vec2 u = (vUv - .5) * 2.; float r = length(u), a = atan(u.y, u.x) / 6.2832 + .5, px = fwidth(r) * 1.2 + .003, draw = smoothstep(0., .32, p), fade = 1. - smoothstep(.72, 1., p); // rings, ticks and a turning star, written from nothing
    #define L(d, w) smoothstep(w + px, w, abs(d))
    float m = L(r - .95, .012) * step(a, draw) + L(r - .8, .006) * step(1. - a, draw) + L(r - .36, .01) * step(a, draw); float n = floor(k2); float seg = abs(fract(a * n * 4.) - .5); m += step(.82, r) * step(r, .93) * smoothstep(.13, .1, seg) * step(.35, h2(vec2(floor(a * n * 4.), seed))) * step(a, draw) * .9; float q_ = abs(fract(a * n + .5) - .5) / n * 6.2832, d = r * cos(q_) - .8 * cos(3.14159 / n * 2.) ; m += L(d, .007) * step(r, .81) * smoothstep(.4, .7, draw); m += exp(-r * 5.) * .25 * draw;
    put(mix(A * 1.6, B * 2.6, clamp(m * .5 + exp(-abs(r - .95) * 30.) * .3, 0., 1.)), (m + .06 * step(r, .95) * draw) * fade, .0);`,
  },
  rift: {
    geo: () => new THREE.PlaneGeometry(2, 2, 1, 1),
    life: 1.8,
    v: PLAIN,
    f: `vec2 u = (vUv - .5) * 2.; float open = smoothstep(0., .22, p) * (1. - smoothstep(.8, 1., p)); u.x /= mix(.06, k1, open); u.y /= mix(.5, 1., open); float r = length(u), a = atan(u.y, u.x), w = fb(vec2(a * 1.6 + r * 3. - t * 1.5 + seed, r * 3. + t * .8)), e = r + (w - .5) * .34; float hole = smoothstep(.72, .66, e), rim = exp(-pow((e - .74) * 11., 2.)), halo = smoothstep(1., .7, e) * .5; vec3 in_ = C * .5 + A * pow(w, 4.) * 1.2 * smoothstep(.0, .6, r); put(mix(mix(A * 1.3, B * 3.6, rim), in_, hole * (1. - rim)), max(hole, max(rim, halo * w)) * smoothstep(0., .05, p) * (1. - smoothstep(.92, 1., p)), mix(.15, 1., hole));`,
  },
  streak: {
    geo: () =>
      new THREE.CylinderGeometry(0.5, 0.5, 1, 20, 20, true).rotateX(Math.PI / 2).translate(0, 0, 0.5),
    life: 0.3,
    v: PLAIN + "float s_ = sin(3.1416 * clamp(q.z, .02, .98)); q.xy *= (.25 + .75 * s_) * (1. - p * .7);",
    f: `float n = n2(vec2(vUv.x * 30. + seed, vUv.y * 3. + t * 9.)), head = smoothstep(0., .25, p) * 1.1, b = 1. - vUv.y; put(mix(A * 1.3, B * 3., step(.72, n)), smoothstep(.3, .7, n + .12 - p * .6) * smoothstep(head, head - .15, vUv.y) * smoothstep(0., .2, vUv.y), .1);`,
  },
  gash: {
    geo: (l) => gash(l.seed),
    life: 2.6,
    solid: true,
    v:
      PLAIN +
      "float u = position.z + .5, open = smoothstep(u * .1, u * .1 + .035, p), shut = smoothstep(.72, 1., p); q.x *= open; q.y *= open * (1. - shut); q.y -= shut * .03;",
    f: `float heat = exp(-p * 5.5), up = clamp(normalize(vN).y * .5 + .6, 0., 1.); float depth = vUv.y, n = fb(vec2(vUv.x * 30. + seed, depth * 6.)); vec3 rock = mix(vec3(.16, .14, .125), vec3(.035), depth * 1.2) * (.55 + n * .9) * up; vec3 c = rock * (1. - .6 * heat) + mix(A, B, heat * .7) * smoothstep(.2, .9, depth + n * .3) * heat * 4. + A * pow(n, 3.) * heat * 1.2; float a = (1. - smoothstep(.72, 1., p)) * step(vUv.x * .1, p); gl_FragColor = vec4(c * a, a); if (a < .01) discard;`,
  },
  blades: {
    geo: () => blade(),
    many: true,
    life: 1.9,
    solid: true,
    v: "vec3 q = position; float d = iA.w, k = clamp((p - d) / .07, 0., 1.), gone = smoothstep(.72, 1., p + d * .15); float lean = (iB.x - .5) * .7, c_ = cos(lean), s_ = sin(lean); q.yz = mat2(c_, s_, -s_, c_) * q.yz; float y_ = iB.y * 6.2832; q.xz = mat2(cos(y_), sin(y_), -sin(y_), cos(y_)) * q.xz; q *= (.7 + iB.z * .7) * step(d, p); q.y += 9. * (1. - k) - .28 * smoothstep(0., 1., k) - .02 * sin(k * 40.) * (1. - k); q.xyz += iA.xyz + vec3(sin(y_), 0., cos(y_)) * lean * 5. * (1. - k); life = vec2(k, gone);",
    f: `float l = .35 + .65 * clamp(dot(normalize(vN), normalize(vec3(.4, .8, .5))), 0., 1.), n = fb(vec2(vUv.y * 9., vUv.x * 6. + seed)), a = smoothstep(life.y * 1.15 - .05, life.y * 1.15, n + .02); float fall = 1. - step(1., life.x), rim = pow(1. - abs(dot(normalize(vN), normalize(vE))), 2.); vec3 c = mix(vec3(.55, .6, .68) * l, A * 1.4, .25) + A * (rim * 1.1 + fall * 1.5) + B * 2.5 * smoothstep(life.y * 1.15 + .12, life.y * 1.15, n) * step(.01, life.y); gl_FragColor = vec4(c * a, a); if (a < .02) discard;`,
  },
  sparks: {
    geo: () => new THREE.PlaneGeometry(1, 1),
    many: true,
    life: 0.7,
    board: true,
    v: "float life_ = .45 + .55 * iB.z, a_ = clamp(p / life_, 0., 1.); vec3 d = normalize(iA.xyz - .5 + .0001), q; float far = k1 * (.3 + .7 * iA.w), e_ = (1. - exp(-3.2 * a_)) / .96; vec3 o = k2 > .5 ? d * far * (1. - pow(a_, 1.7)) : d * vec3(1., 1., 1.) * far * e_; if (k2 < .5) { o.y = abs(o.y) - 1.1 * a_ * a_ * k1 * .5; o.y = max(o.y, 0.); } q = o; along = normalize(k2 > .5 ? -d : d * exp(-3.2 * a_) * 3. - vec3(0., 2.2 * a_ * .5, 0.)); float s_ = (.012 + .03 * iB.x) * (1. - a_) * step(a_, .999) * smoothstep(0., .04, p + .01); size = vec2(s_, s_ * (2. + 9. * (1. - a_))); life = vec2(a_, iB.y);",
    f: `float d = length((vUv - .5) * vec2(2., 2.)); put(mix(B * 5., A * 3., smoothstep(0., .6, life.x)), smoothstep(1., .1, d), 0.);`,
  },
  smoke: {
    geo: () => new THREE.PlaneGeometry(1, 1),
    many: true,
    life: 1.4,
    board: true,
    v: "vec3 d = normalize(iA.xyz - .5 + .0001), q; float a_ = p; d.y = abs(d.y) * .7; q = d * k1 * (.25 + .75 * iA.w) * (1. - exp(-2.6 * a_)) + vec3(0., a_ * k1 * .25, 0.); along = vec3(0.); float s_ = k1 * (.22 + .3 * iB.x) * (.45 + 1.1 * a_); size = vec2(s_); life = vec2(a_, iB.y);",
    f: `vec2 u = vUv - .5; float d = length(u) * 2., n = fb(u * 4. + life.y * 40. + t * .25), a = smoothstep(1., .25, d + (n - .5) * .9) * smoothstep(0., .07, life.x) * pow(1. - life.x, 1.4); float lit = smoothstep(-.5, .6, u.y + n * .5 - .2); put(mix(C * 1.2, mix(C * 3., A * .35, .5), lit) + A * exp(-life.x * 16.) * 1.8, a * .62, .95);`,
  },
};

// hits: when the game should do damage. hit.what is a material from matter.js. Phases are the pieces you can cast alone or bind to your own animations.
export const MOVES = {
  crossCut: {
    length: 1.5,
    phases: [
      ["first cut", 0, 0.42],
      ["step", 0.34, 0.62],
      ["second cut", 0.56, 0.95],
      ["burst", 0.84, 1.5],
    ],
    hits: [
      { at: 0.1, pos: [0, 1, 1.5], power: 0.35 },
      { at: 0.64, pos: [0, 1, 1.9], power: 0.45 },
      { at: 0.9, pos: [0, 0.2, 2.2], power: 0.9, what: "stone" },
    ],
    layers: [
      { kind: "slash", name: "first cut", at: 0.02, pos: [0, 1.1, 0], rot: [0.15, 0, 0.45], size: 1.9 },
      { kind: "sparks", name: "sparks", at: 0.1, pos: [0.3, 1.1, 1.6], n: 26, k1: 1.1, life: 0.45 },
      { kind: "streak", name: "step", at: 0.38, pos: [0, 0.9, -0.6], size: [0.8, 1.2, 3.2] },
      {
        kind: "slash",
        name: "second cut",
        at: 0.56,
        pos: [0, 1.1, 0.5],
        rot: [0.1, 0, -0.6],
        size: 2.1,
        flip: true,
      },
      {
        kind: "slash",
        name: "second cut low",
        at: 0.61,
        pos: [0, 0.9, 0.5],
        rot: [-0.1, 0, 0.75],
        size: 1.9,
      },
      { kind: "ring", name: "ring", at: 0.9, pos: [0, 0.02, 2.1], size: 3, k1: 1 },
      { kind: "shell", name: "burst", at: 0.9, pos: [0, 0.5, 2.1], size: 1.5 },
      { kind: "sparks", name: "burst sparks", at: 0.9, pos: [0, 0.4, 2.1], n: 60, k1: 2.6, life: 0.6 },
      { kind: "smoke", name: "dust", at: 0.91, life: 0.6, pos: [0, 0.2, 2.1], n: 12, k1: 1.6 },
    ],
  },
  bladeFall: {
    length: 2.9,
    phases: [
      ["mark", 0, 0.7],
      ["fall", 0.55, 1.5],
      ["break", 1.5, 2.9],
    ],
    hits: [0.72, 0.84, 0.97, 1.1].map((at, i) => ({
      at,
      pos: [
        [-0.8, 0, 2.6],
        [0.9, 0, 3.4],
        [0, 0, 4],
        [0.2, 0, 3],
      ][i],
      power: 0.35 + i * 0.1,
      what: "metal",
    })),
    layers: [
      { kind: "glyph", name: "mark", at: 0, life: 1.6, pos: [0, 0, 3.2], size: 2.5, k1: 1, k2: 6 },
      {
        kind: "blades",
        name: "blades",
        at: 0.6,
        life: 2.2,
        pos: [0, 0, 3.2],
        n: 34,
        spread: 2.2,
        order: 0.24,
      },
      { kind: "smoke", name: "dust", at: 0.74, pos: [0, 0.1, 3.2], n: 16, k1: 2.3, life: 1.2 },
      { kind: "sparks", name: "sparks", at: 0.72, pos: [0, 0.2, 3.2], n: 70, k1: 2.6, life: 0.8 },
      { kind: "ring", name: "ring", at: 1.1, pos: [0, 0.02, 3.2], size: 3.2, k1: 0.6 },
    ],
  },
  skyLance: {
    length: 2.6,
    phases: [
      ["aim", 0, 0.75],
      ["fire", 0.7, 1.7],
      ["after", 1.6, 2.6],
    ],
    hits: [
      { at: 0.86, pos: [0, 0, 4], power: 1, what: "stone" },
      { at: 1.1, pos: [0, 0, 4], power: 0.5, what: "stone" },
      { at: 1.35, pos: [0, 0, 4], power: 0.5, what: "stone" },
    ],
    layers: [
      { kind: "glyph", name: "aim", at: 0, life: 1.7, pos: [0, 0, 4], size: 1.9, k1: -2, k2: 5 },
      { kind: "sparks", name: "gather", at: 0.1, life: 0.7, pos: [0, 0.3, 4], n: 50, k1: 2.6, k2: 1 },
      { kind: "beam", name: "beam", at: 0.68, life: 1.05, pos: [0, 0, 4], size: [0.75, 14, 0.75], k2: 1.4 },
      { kind: "ring", name: "ring", at: 0.84, pos: [0, 0.02, 4], size: 4, k1: 1.4, life: 0.75 },
      { kind: "ring", name: "second ring", at: 1.1, pos: [0, 0.03, 4], size: 3, life: 0.6 },
      { kind: "gash", name: "crack", at: 0.86, life: 1.74, pos: [0, 0, 4], yaw: 0.5, size: [3, 1.2, 3.4] },
      {
        kind: "gash",
        name: "crack across",
        at: 0.88,
        life: 1.72,
        pos: [0, 0, 4],
        yaw: 1.9,
        size: [3, 1.2, 2.8],
      },
      { kind: "sparks", name: "sparks", at: 0.86, life: 1, pos: [0, 0.2, 4], n: 90, k1: 3.4 },
      { kind: "smoke", name: "smoke", at: 0.9, life: 1.6, pos: [0, 0.2, 4], n: 18, k1: 2.6 },
    ],
  },
  deepFunnel: {
    length: 3.2,
    phases: [
      ["rise", 0, 0.8],
      ["spin", 0.6, 2.5],
      ["collapse", 2.4, 3.2],
    ],
    hits: [0.5, 1, 1.5, 2]
      .map((at) => ({ at, pos: [0, 0.6, 3.6], power: 0.3, what: "mud" }))
      .concat({ at: 2.5, pos: [0, 0, 3.6], power: 0.8, what: "mud" }),
    layers: [
      {
        kind: "funnel",
        name: "outer wall",
        at: 0,
        life: 2.75,
        pos: [0, 0, 3.6],
        size: [1.7, 4.6, 1.7],
        k2: 1,
      },
      {
        kind: "funnel",
        name: "inner wall",
        at: 0.1,
        life: 2.6,
        pos: [0, 0, 3.6],
        size: [1.05, 4.2, 1.05],
        k2: 2,
        yaw: 2,
        shade: 1.25,
      },
      { kind: "ring", name: "first ripple", at: 0.05, life: 1.1, pos: [0, 0.02, 3.6], size: 3 },
      { kind: "ring", name: "second ripple", at: 0.9, life: 1.1, pos: [0, 0.02, 3.6], size: 3.2 },
      { kind: "ring", name: "third ripple", at: 1.7, life: 1.1, pos: [0, 0.02, 3.6], size: 3.2 },
      { kind: "sparks", name: "spray", at: 0.3, life: 2, pos: [0, 1, 3.6], n: 80, k1: 2.6 },
      { kind: "ring", name: "collapse", at: 2.45, life: 0.75, pos: [0, 0.02, 3.6], size: 4.2, k1: 1.6 },
      { kind: "sparks", name: "last splash", at: 2.45, life: 0.7, pos: [0, 0.2, 3.6], n: 80, k1: 3.2 },
    ],
  },
  stormCall: {
    length: 1.9,
    phases: [
      ["charge", 0, 0.45],
      ["strikes", 0.4, 1.1],
      ["ground", 0.95, 1.9],
    ],
    hits: [
      [0.42, -0.9, 2.6, 0.5],
      [0.62, 1, 3.4, 0.5],
      [0.95, 0, 3, 1],
    ].map(([at, x, z, power]) => ({ at, pos: [x, 0, z], power, what: "metal" })),
    layers: [
      { kind: "sparks", name: "charge", at: 0, life: 0.45, pos: [0, 1.4, 0.4], n: 36, k1: 1.3, k2: 1 },
      {
        kind: "bolt",
        name: "first strike",
        at: 0.42,
        life: 0.34,
        pos: [-0.9, 0, 2.6],
        size: [1, 8, 1],
        k1: 6,
        k2: 5,
      },
      {
        kind: "bolt",
        name: "second strike",
        at: 0.62,
        life: 0.34,
        pos: [1, 0, 3.4],
        size: [1, 8, 1],
        k1: 6,
        k2: 5,
      },
      {
        kind: "bolt",
        name: "main strike",
        at: 0.95,
        life: 0.55,
        pos: [0, 0, 3],
        size: [1, 9, 1],
        k1: 5,
        k2: 11,
      },
      {
        kind: "bolt",
        name: "branch",
        at: 0.97,
        life: 0.4,
        pos: [0, 0, 3],
        rot: [0, 0, 0.5],
        size: [1, 5, 1],
        k1: 7,
        k2: 4,
      },
      {
        kind: "bolt",
        name: "other branch",
        at: 1,
        life: 0.4,
        pos: [0, 0, 3],
        rot: [0.5, 0, -0.55],
        size: [1, 4.6, 1],
        k1: 7,
        k2: 4,
      },
      { kind: "ring", name: "ring", at: 0.96, pos: [0, 0.02, 3], size: 3.4, k1: 1 },
      { kind: "sparks", name: "sparks", at: 0.96, life: 0.8, pos: [0, 0.2, 3], n: 80, k1: 3 },
      { kind: "gash", name: "scorch", at: 0.96, life: 0.94, pos: [0, 0, 3], yaw: 0.9, size: [2.4, 0.9, 2.6] },
    ],
  },
  farDoor: {
    length: 2.4,
    phases: [
      ["open", 0, 0.6],
      ["pull", 0.5, 1.5],
      ["shut", 1.4, 2.4],
    ],
    hits: [
      { at: 0.7, pos: [0, 1.5, 3], power: 0.3, what: "cloth" },
      { at: 1.1, pos: [0, 1.5, 3], power: 0.3, what: "cloth" },
      { at: 1.62, pos: [0, 1, 2.8], power: 0.9, what: "stone" },
    ],
    layers: [
      { kind: "rift", name: "door", at: 0, life: 1.75, pos: [0, 1.75, 3.4], size: [1.9, 1.9, 1], k1: 0.72 },
      { kind: "sparks", name: "pulled in", at: 0.4, life: 0.6, pos: [0, 1.75, 3.3], n: 60, k1: 3, k2: 1 },
      {
        kind: "sparks",
        name: "pulled in again",
        at: 0.9,
        life: 0.6,
        pos: [0, 1.75, 3.3],
        n: 60,
        k1: 3,
        k2: 1,
      },
      { kind: "glyph", name: "mark", at: 0.1, life: 1.7, pos: [0, 0, 3.2], size: 2, k1: -1.5, k2: 7 },
      { kind: "shell", name: "snap", at: 1.62, life: 0.45, pos: [0, 1.6, 3.2], size: 2.2 },
      { kind: "ring", name: "ring", at: 1.62, life: 0.7, pos: [0, 0.02, 3.2], size: 3.6, k1: 1.2 },
      { kind: "smoke", name: "smoke", at: 1.64, life: 0.76, pos: [0, 1, 3.2], n: 14, k1: 2 },
    ],
  },
  faultLine: {
    length: 2.8,
    phases: [
      ["slam", 0, 0.3],
      ["run", 0.2, 0.9],
      ["fires", 0.45, 1.8],
      ["cool", 1.6, 2.8],
    ],
    hits: [0, 1, 2, 3].map((i) => ({
      at: 0.12 + i * 0.16,
      pos: [i % 2 ? 0.3 : -0.3, 0, 1.4 + i * 1.5],
      power: 0.4 + i * 0.15,
      what: "stone",
    })),
    layers: [
      { kind: "slash", name: "slam", at: 0, life: 0.35, pos: [0, 1, -0.2], rot: [0, 0, 1.5], size: 1.9 },
      ...[0, 1, 2, 3].flatMap((i) => [
        {
          kind: "gash",
          name: `cut ${i + 1}`,
          at: 0.1 + i * 0.16,
          life: 2.6 - i * 0.16,
          pos: [i % 2 ? 0.3 : -0.3, 0, 1.4 + i * 1.5],
          yaw: (i % 2 ? -1 : 1) * 0.35,
          size: [2.6 + i * 0.3, 1.3 + i * 0.2, 1.9],
        },
        {
          kind: "pillar",
          name: `fire ${i + 1}`,
          at: 0.3 + i * 0.16,
          life: 0.95,
          pos: [i % 2 ? 0.3 : -0.3, 0, 1.4 + i * 1.5],
          size: [0.4 + i * 0.07, 1.7 + i * 0.5, 0.4 + i * 0.07],
        },
        {
          kind: "sparks",
          name: `sparks ${i + 1}`,
          at: 0.12 + i * 0.16,
          life: 0.9,
          pos: [i % 2 ? 0.3 : -0.3, 0.1, 1.4 + i * 1.5],
          n: 30,
          k1: 1.8,
        },
      ]),
      { kind: "smoke", name: "smoke", at: 0.3, life: 2.2, pos: [0, 0.2, 3.6], n: 20, k1: 2.6 },
    ],
  },
  starDrop: {
    length: 2.7,
    phases: [
      ["mark", 0, 0.8],
      ["drop", 0.6, 1.05],
      ["impact", 0.95, 2.7],
    ],
    hits: [{ at: 1, pos: [0, 0, 4], power: 1, what: "stone" }],
    layers: [
      { kind: "glyph", name: "mark", at: 0, life: 1.1, pos: [0, 0, 4], size: 2.4, k1: 0.5, k2: 8 },
      {
        kind: "streak",
        name: "fall",
        at: 0.7,
        life: 0.34,
        pos: [0, 0.1, 4],
        rot: [-1.15, 0, 0],
        size: [1.5, 1.5, 11],
        back: true,
      },
      { kind: "shell", name: "flash", at: 1, life: 0.4, pos: [0, 0.3, 4], size: 2.8 },
      { kind: "ring", name: "ring", at: 1, life: 0.9, pos: [0, 0.02, 4], size: 5.4, k1: 2 },
      ...[0.2, 1.45, 2.7, 3.95, 5.2].map((yaw, i) => ({
        kind: "gash",
        name: `crack ${i + 1}`,
        at: 1,
        life: 1.7,
        pos: [Math.sin(yaw) * 1.2, 0, 4 + Math.cos(yaw) * 1.2],
        yaw,
        size: [2.6, 1.3, 2.2],
      })),
      { kind: "pillar", name: "plume", at: 1, life: 0.8, pos: [0, 0, 4], size: [1.1, 3.4, 1.1] },
      { kind: "sparks", name: "sparks", at: 1, life: 1.2, pos: [0, 0.2, 4], n: 120, k1: 5 },
      { kind: "smoke", name: "smoke", at: 1.02, life: 1.68, pos: [0, 0.3, 4], n: 26, k1: 3.6 },
    ],
  },
};

export function createCombat({ scene, world, feel, sound, floor, lights = 2, reduced = false } = {}) {
  const geos = {},
    programs = {},
    live = [],
    M = new THREE.Matrix4(),
    v = new THREE.Vector3(),
    lamp = Array.from({ length: lights }, () => {
      const l = new THREE.PointLight(0xffffff, 0, 14, 1.8);
      l.userData.keep = true;
      scene.add(l);
      return l;
    }); // lamps exist from the start, since adding one later rebuilds every material
  function material(kind) {
    const K = KINDS[kind];
    if (programs[kind]) return programs[kind].clone();
    const many = K.many ? "attribute vec4 iA, iB;" : "",
      life = /\blife\b/.test(K.v) ? "varying vec2 life;" : "";
    const vert =
      HEAD +
      many +
      life +
      `void main(){ vUv = uv; vec2 size = vec2(0.); vec3 along = vec3(0.); float billboard = 0.; ${K.v} ${K.many ? "" : ""} vec4 at_ = modelMatrix * vec4(q, 1.); vN = normalize(mat3(modelMatrix) * ${kind === "blades" ? "(vec3(cos(y_) * normal.x + sin(y_) * normal.z, normal.y, -sin(y_) * normal.x + cos(y_) * normal.z))" : "normal"}); vec4 m = viewMatrix * at_; ${K.board ? (kind === "bolt" ? "m.x += billboard * length(modelMatrix[0].xyz);" : "float sc = length(modelMatrix[0].xyz); vec2 dir = (viewMatrix * modelMatrix * vec4(along, 0.)).xy; float dl = length(dir); dir = dl > .0001 ? dir / dl : vec2(0., 1.); m.xy += (vec2(dir.y, -dir.x) * position.x * size.x + dir * position.y * size.y * mix(.4, 1., min(1., dl))) * sc;") : ""} vE = cameraPosition - at_.xyz; gl_Position = projectionMatrix * m; }`;
    const m = new THREE.ShaderMaterial({
      uniforms: Object.fromEntries(
        ["p", "t", "seed", "power", "k1", "k2"]
          .map((k) => [k, { value: 0 }])
          .concat(["A", "B", "C"].map((k) => [k, { value: new THREE.Color() }])),
      ),
      vertexShader: vert,
      fragmentShader: HEAD + life + OUT + `void main(){ ${K.f} }`,
      transparent: true,
      depthWrite: !!K.solid,
      side: THREE.DoubleSide,
      toneMapped: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    m.name = "combat " + kind;
    programs[kind] = m;
    return m.clone();
  }
  function make(l, i, seed) {
    const K = KINDS[l.kind];
    if (!K) throw new Error(`Unknown layer "${l.kind}". Use: ${Object.keys(KINDS).join(", ")}`);
    const s = seed + i * 13.7;
    let g;
    if (K.many) {
      const n = l.n || 30,
        r = random(Math.round(s * 10) + 1),
        base = (geos[l.kind] ||= K.geo()),
        A = new Float32Array(n * 4),
        B = new Float32Array(n * 4);
      g = new THREE.InstancedBufferGeometry();
      g.index = base.index;
      for (const k in base.attributes) g.setAttribute(k, base.attributes[k]);
      g.instanceCount = n;
      for (let j = 0; j < n; j++) {
        const a = j * 2.39996,
          q = Math.sqrt((j + 0.5) / n) * (l.spread || 1);
        A.set(
          l.kind === "blades"
            ? [Math.sin(a) * q, 0, Math.cos(a) * q, r() * (l.order || 0.3)]
            : [r(), r(), r(), r()],
          j * 4,
        );
        B.set([r(), r(), r(), r()], j * 4);
      }
      g.setAttribute("iA", new THREE.InstancedBufferAttribute(A, 4));
      g.setAttribute("iB", new THREE.InstancedBufferAttribute(B, 4));
      g.userData.own = true;
    } else if (l.kind === "gash") {
      g = K.geo({ seed: Math.round(s * 7) + 1 });
      g.userData.own = true;
    } else g = geos[l.kind] ||= K.geo();
    const m = new THREE.Mesh(g, material(l.kind)),
      z = l.size ?? 1;
    m.name = l.name;
    m.frustumCulled = false;
    m.userData.keep = true;
    m.renderOrder = K.solid ? 2 : l.kind === "smoke" ? 3 : 4;
    m.position.fromArray(l.pos || [0, 0, 0]);
    m.rotation.set(...(l.rot || [0, 0, 0]));
    m.rotation.y += l.yaw || 0;
    if (Array.isArray(z)) m.scale.set(...z);
    else m.scale.setScalar(z);
    if (l.flip) m.scale.x *= -1;
    if (l.back) m.rotation.order = "YXZ";
    const u = m.material.uniforms;
    u.seed.value = s % 97;
    u.k1.value =
      l.k1 ?? (l.kind === "glyph" || l.kind === "sparks" || l.kind === "smoke" || l.kind === "rift" ? 1 : 0);
    u.k2.value = l.k2 ?? (l.kind === "glyph" ? 6 : l.kind === "sparks" ? 0 : 1);
    m.visible = false;
    return m;
  }
  const api = {
    reduced,
    live, // reduced: softer flashes and no lamps, for a "less flashing" setting
    cast(
      name,
      {
        at,
        yaw = 0,
        scale = 1,
        palette = "tide",
        phase,
        speed = 1,
        loop = false,
        seed = 3,
        quiet = false,
        parent = scene,
      } = {},
    ) {
      const move = typeof name === "string" ? MOVES[name] : name;
      if (!move) throw new Error(`Unknown move "${name}". Use: ${Object.keys(MOVES).join(", ")}`);
      const P = pal(palette),
        ph = phase && move.phases.find((f) => f[0] === phase);
      if (phase && !ph)
        throw new Error(`No phase "${phase}". Use: ${move.phases.map((f) => f[0]).join(", ")}`);
      const root = new THREE.Group();
      root.name = "cast";
      if (at) root.position.copy(at);
      root.rotation.y = yaw;
      root.scale.setScalar(scale);
      parent.add(root);
      const from = ph ? ph[1] : 0,
        to = ph ? ph[2] : move.length,
        parts = move.layers.map((l, i) => {
          const m = make(l, i, seed);
          root.add(m);
          return {
            l,
            m,
            on: !ph || (l.at >= ph[1] - 1e-6 && l.at < ph[2] - 1e-6),
            life: l.life ?? KINDS[l.kind].life,
          };
        });
      const c = {
        move,
        root,
        speed,
        loop,
        from,
        to,
        playing: true,
        done: false,
        light: 0,
        lightAt: new THREE.Vector3(),
        glow: new THREE.Color(P[0]),
        paint(a) {
          const Q = pal(a);
          parts.forEach((x) => c.tint(x, Q));
          c.glow.set(Q[0]);
        },
        tint(x, Q) {
          const u = x.m.material.uniforms,
            s = x.l.shade || 1;
          u.A.value.set(Q[0]).multiplyScalar(s);
          u.B.value.set(Q[1]);
          u.C.value.set(Q[2]);
        },
        part(n) {
          const x = parts.find((q) => q.l.name === n);
          if (!x) throw new Error(`No part "${n}". Use: ${parts.map((q) => q.l.name).join(", ")}`);
          return {
            mesh: x.m,
            color: (h) => c.tint(x, paletteFrom(h)),
            get visible() {
              return x.on;
            },
            set visible(b) {
              x.on = b;
              c.time = c.t;
            },
          };
        },
        get parts() {
          return parts.filter((x) => !ph || x.on).map((x) => x.l.name);
        },
        get time() {
          return c.t;
        },
        set time(t) {
          c.t = t;
          for (const { l, m, on, life } of parts) {
            const a = t - l.at,
              p = a / life;
            m.visible = on && p >= 0 && p < 1;
            if (m.visible) {
              const u = m.material.uniforms;
              u.p.value = p;
              u.t.value = a;
              u.power.value = api.reduced ? 0.45 : 1;
            }
          }
          c.light = 0;
          for (const h of move.hits) {
            const a = t - h.at;
            if (a >= 0 && a < 0.5 && (!ph || (h.at >= from && h.at < to))) {
              const k = h.power * Math.exp(-a * 9);
              if (k > c.light) {
                c.light = k;
                c.lightAt.fromArray(h.pos);
                c.lightAt.y += 0.9;
              }
            }
          }
        },
        stop() {
          if (c.done) return;
          c.done = true;
          root.removeFromParent();
          for (const { m } of parts) {
            m.material.dispose();
            if (m.geometry.userData.own) m.geometry.dispose();
          }
          const i = live.indexOf(c);
          if (i >= 0) live.splice(i, 1);
        },
      };
      c.paint(P);
      c.quiet = quiet;
      c.time = from;
      live.push(c);
      return c;
    },
    // Joins moves or phases end to end: combat.combo([['crossCut', 'first cut'], ['faultLine'], ...], options). gap is seconds between them, and may be negative to overlap.
    combo(list, { gap = -0.1, ...o } = {}) {
      let start = 0;
      const layers = [],
        hits = [],
        phases = [];
      for (const [n, ph] of list) {
        const m = MOVES[n],
          f = ph ? m.phases.find((q) => q[0] === ph) : [n, 0, m.length],
          shift = start - f[1];
        for (const l of m.layers)
          if (l.at >= f[1] - 1e-6 && l.at < f[2] - 1e-6)
            layers.push({ ...l, name: `${phases.length + 1} ${l.name}`, at: l.at + shift });
        for (const h of m.hits) if (h.at >= f[1] && h.at < f[2]) hits.push({ ...h, at: h.at + shift });
        phases.push([`${phases.length + 1} ${ph || n}`, start, start + f[2] - f[1]]);
        start += f[2] - f[1] + gap;
      }
      return api.cast({ length: Math.max(...phases.map((f) => f[2])), layers, hits, phases }, o);
    },
    update(dt) {
      for (const c of [...live]) {
        if (!c.playing) continue;
        const a = c.t,
          b = a + dt * c.speed;
        if (!c.quiet)
          for (const h of c.move.hits)
            if (
              h.at >= Math.max(a, c.from) &&
              h.at < Math.min(b, c.to) + (a === c.from && h.at === a ? 1e-9 : 0)
            ) {
              v.fromArray(h.pos);
              c.root.updateWorldMatrix(true, false);
              v.applyMatrix4(c.root.matrixWorld);
              if (floor && h.pos[1] < 0.3) v.y = floor(v.x, v.z);
              if (world) world.knock(v, h.power, h.what || "wood");
              else feel?.hit(v, { power: h.power * 0.7 });
              if (sound?.on && h.what === undefined) sound.whoosh(h.power);
            }
        if (b >= c.to) {
          if (c.loop) c.time = c.from + ((b - c.from) % (c.to - c.from));
          else {
            c.stop();
            continue;
          }
        } else c.time = b;
      }
      const top = live.filter((c) => c.light > 0.01).sort((a, b) => b.light - a.light);
      lamp.forEach((l, i) => {
        const c = top[i];
        l.intensity = c && !api.reduced ? c.light * 60 : 0;
        if (c) {
          l.color.copy(c.glow);
          l.position.copy(c.lightAt).applyMatrix4(c.root.matrixWorld);
        }
      });
    },
    warm(renderer, camera) {
      const c = Object.keys(KINDS).map((k) => {
        const m = make({ kind: k, name: k, n: 1 }, 0, 1);
        m.visible = true;
        m.scale.setScalar(1e-4);
        scene.add(m);
        return m;
      });
      renderer.compile(scene, camera);
      c.forEach((m) => {
        scene.remove(m);
        m.material.dispose();
      });
    },
    // A sheet of pictures for engines or 2D games that want flipbooks. Returns a canvas with a see-through background, row by row.
    sheet(
      renderer,
      name,
      {
        frames = 16,
        size = 128,
        cols = 4,
        view = [0.35, 0.55, -1],
        palette,
        phase,
        half = 3.2,
        centre = [0, 1.2, 2.2],
        background,
      } = {},
    ) {
      const s = new THREE.Scene(),
        old = scene,
        c = api.cast(name, { palette, phase, parent: s, quiet: true }),
        cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 60),
        rt = new THREE.WebGLRenderTarget(size, size, { type: THREE.UnsignedByteType }),
        px = new Uint8Array(size * size * 4),
        out = document.createElement("canvas"),
        ctx = out.getContext("2d"),
        rows = Math.ceil(frames / cols),
        was = renderer.getRenderTarget(),
        clear = renderer.getClearColor(new THREE.Color()),
        alpha = renderer.getClearAlpha();
      out.width = cols * size;
      out.height = rows * size;
      cam.position
        .set(...view)
        .multiplyScalar(20)
        .add(v.fromArray(centre));
      cam.lookAt(...centre);
      renderer.setRenderTarget(rt);
      renderer.setClearColor(0, 0);
      for (let i = 0; i < frames; i++) {
        c.time = c.from + ((c.to - c.from) * (i + 0.5)) / frames;
        renderer.clear();
        renderer.render(s, cam);
        renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
        const im = ctx.createImageData(size, size);
        for (let y = 0; y < size; y++)
          for (let x = 0; x < size; x++) {
            const a = ((size - 1 - y) * size + x) * 4,
              b = (y * size + x) * 4,
              al = Math.max(px[a], px[a + 1], px[a + 2], px[a + 3]);
            for (let k = 0; k < 3; k++)
              im.data[b + k] = al ? 255 * Math.min(1, px[a + k] / al) ** (1 / 2.2) : 0;
            im.data[b + 3] = 255 * (al / 255) ** (1 / 1.6);
          }
        ctx.putImageData(im, (i % cols) * size, Math.floor(i / cols) * size);
      }
      renderer.setRenderTarget(was);
      renderer.setClearColor(clear, alpha);
      c.stop();
      rt.dispose();
      return out;
    },
  };
  return api;
}

// A trail that follows a real weapon. base and tip are two objects on the blade.  const trail = createTrail({ scene, base, tip });  trail.on = swing.busy;  each frame: trail.update(dt);
export function createTrail({ scene, base, tip, palette = "tide", life = 0.16, max = 40 } = {}) {
  const P = new Float32Array(max * 4 * 2 * 3),
    U = new Float32Array(max * 4 * 2 * 2),
    I = [];
  for (let i = 0; i < max * 4 - 1; i++) I.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(P, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(U, 2));
  g.setIndex(I);
  const Q = pal(palette),
    m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { A: { value: new THREE.Color(Q[0]) }, B: { value: new THREE.Color(Q[1]) } },
        vertexShader:
          "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }",
        fragmentShader:
          "varying vec2 vUv; uniform vec3 A, B;" +
          NOISE +
          "void main(){ float n = n2(vec2(vUv.x * 4., vUv.y * 22.)), a = smoothstep(vUv.x - .15, vUv.x + .25, n * (.4 + vUv.y * .8)) * (1. - vUv.x); gl_FragColor = vec4(mix(A * (.7 + n), B * 2., pow(vUv.y, 14.) * (1. - vUv.x) * .8) * a, a * .25); }",
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    );
  m.frustumCulled = false;
  m.userData.keep = true;
  m.renderOrder = 4;
  scene.add(m);
  const S = [],
    a = new THREE.Vector3(),
    cr = (p0, p1, p2, p3, k) =>
      0.5 *
      (2 * p1 +
        (p2 - p0) * k +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * k * k +
        (3 * p1 - p0 - 3 * p2 + p3) * k ** 3);
  return {
    mesh: m,
    on: false,
    color(h) {
      const q = pal(h);
      m.material.uniforms.A.value.set(q[0]);
      m.material.uniforms.B.value.set(q[1]);
    },
    update(dt) {
      for (const s of S) s.t += dt;
      while (S.length && S.at(-1).t > life) S.pop();
      if (this.on) {
        const s = { t: 0, p: [] };
        for (const o of [base, tip]) {
          o.getWorldPosition(a);
          s.p.push(a.x, a.y, a.z);
        }
        S.unshift(s);
        if (S.length > max) S.pop();
      }
      let n = 0;
      for (let i = 0; i < S.length - 1; i++)
        for (let j = 0; j < 4; j++) {
          const k = j / 4,
            q = [S[Math.max(0, i - 1)], S[i], S[i + 1], S[Math.min(S.length - 1, i + 2)]];
          for (let e = 0; e < 2; e++) {
            for (let c = 0; c < 3; c++) P[n * 3 + c] = cr(...q.map((s) => s.p[e * 3 + c]), k);
            U[n * 2] = Math.min(1, (q[1].t + (q[2].t - q[1].t) * k) / life);
            U[n * 2 + 1] = e;
            n++;
          }
        } // curved between frames, so a fast swing is round and not a fan
      g.setDrawRange(0, Math.max(0, n / 2 - 1) * 6);
      g.attributes.position.needsUpdate = g.attributes.uv.needsUpdate = true;
      m.visible = n > 2;
    },
  };
}
