// Choreography as a list of moves. Plain numbers, no Three.js, so a game, a browser demo and Blender can all play the same file.
//   const show = plan([{ move: 'slashRight' }, { move: 'dash', far: 3 }, { move: 'plunge', effect: 'pillar' }, { move: 'grow', to: 'great' }, ...]);
//   const s = show.at(seconds);      where the body, hands, feet and blade are; any time, in any order
//   show.events                      hits, landings and weapon changes with their times;   show.camera(seconds, target) lock-on view
// Every move has the three beats people read: wind up, strike, recover. Body parts arrive together at the strike but start and settle at different times.
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)),
  mix = (a, b, k) => (Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * k) : a + (b - a) * k),
  TAU = Math.PI * 2;

// A pose. Hands are measured from their own shoulder in arm lengths, feet from the point on the floor under the hips in leg lengths. [right, up, forward].
// hips: [right, up, forward] in leg lengths. body: [bend forward, turn left, lean right] for the whole figure, chest: the same on top of it. blade and blade2: which way each blade points.
export const POSES = {
  ready: {
    hips: [0, -0.07, 0],
    body: [0.06, 0.35, 0],
    chest: [0.08, -0.15, 0],
    R: [-0.1, -0.5, 0.55],
    L: [0.18, -0.55, 0.5],
    FR: [0.26, 0, -0.3],
    FL: [-0.22, 0, 0.3],
    blade: [-0.25, 0.45, 0.85],
    blade2: [0.2, 0.3, 0.9],
  },
  rest: {
    hips: [0, -0.02, 0],
    body: [0, 0.15, 0],
    chest: [0.02, 0, 0],
    R: [0.22, -0.92, 0.12],
    L: [-0.2, -0.94, 0.08],
    FR: [0.17, 0, -0.06],
    FL: [-0.15, 0, 0.1],
    blade: [0.25, -0.75, 0.6],
    blade2: [-0.3, -0.7, 0.6],
  },
  backRight: {
    hips: [0.12, -0.16, -0.12],
    body: [0.05, -0.55, 0.06],
    chest: [0.05, -0.65, 0.08],
    R: [0.72, 0.28, -0.42],
    L: [0.45, -0.1, 0.65],
    FR: [0.3, 0, -0.42],
    FL: [-0.2, 0, 0.28],
    blade: [0.35, 0.65, -0.7],
    blade2: [-0.2, 0.2, 0.95],
  },
  cutLeft: {
    hips: [-0.05, -0.22, 0.2],
    body: [0.2, 0.5, -0.05],
    chest: [0.15, 0.6, -0.1],
    R: [-0.45, -0.15, 0.82],
    L: [-0.62, -0.35, -0.3],
    FR: [0.24, 0, -0.55],
    FL: [-0.22, 0, 0.5],
    blade: [-0.6, 0.05, 0.8],
    blade2: [-0.7, -0.2, -0.5],
  },
  endLeft: {
    hips: [-0.1, -0.2, 0.24],
    body: [0.24, 0.8, -0.1],
    chest: [0.15, 0.85, -0.12],
    R: [-0.72, -0.12, 0.5],
    L: [-0.55, -0.5, -0.35],
    FR: [0.22, 0.02, -0.55],
    FL: [-0.24, 0, 0.5],
    blade: [-0.95, 0.15, -0.2],
    blade2: [-0.7, -0.3, -0.6],
  },
  cutRight: {
    hips: [0.05, -0.2, 0.22],
    body: [0.16, -0.25, 0.05],
    chest: [0.12, -0.45, 0.06],
    R: [0.5, 0.02, 0.84],
    L: [-0.5, -0.5, 0.2],
    FR: [0.24, 0, 0.42],
    FL: [-0.24, 0, -0.42],
    blade: [0.5, 0.15, 0.85],
    blade2: [-0.4, 0, 0.9],
  },
  endRight: {
    hips: [0.1, -0.16, 0.26],
    body: [0.14, -0.5, 0.08],
    chest: [0.08, -0.75, 0.08],
    R: [0.9, 0.18, 0.2],
    L: [-0.55, -0.45, 0.35],
    FR: [0.26, 0, 0.42],
    FL: [-0.22, 0.02, -0.42],
    blade: [0.9, 0.35, -0.25],
    blade2: [-0.5, 0.1, 0.8],
  },
  over: {
    hips: [0, -0.04, -0.14],
    body: [-0.14, -0.15, 0],
    chest: [-0.3, -0.2, 0],
    R: [-0.05, 0.9, -0.1],
    L: [0.3, 0.82, -0.05],
    FR: [0.24, 0, -0.34],
    FL: [-0.2, 0, 0.3],
    blade: [0.1, 0.35, -0.95],
    blade2: [-0.1, 0.35, -0.95],
  },
  down: {
    hips: [0, -0.34, 0.28],
    body: [0.5, 0.05, 0],
    chest: [0.45, 0.05, 0],
    R: [-0.16, -0.42, 0.82],
    L: [0.2, -0.5, 0.76],
    FR: [0.26, 0, -0.5],
    FL: [-0.24, 0, 0.5],
    blade: [0, -0.42, 0.9],
    blade2: [0, -0.42, 0.9],
  },
  low: {
    hips: [0.06, -0.42, -0.05],
    body: [0.5, -0.5, 0.1],
    chest: [0.25, -0.55, 0.1],
    R: [0.5, -0.72, -0.35],
    L: [0.2, -0.5, 0.6],
    FR: [0.36, 0, -0.45],
    FL: [-0.24, 0, 0.36],
    blade: [0.35, -0.35, -0.85],
    blade2: [-0.2, 0, 0.95],
  },
  up: {
    hips: [0, 0.02, 0.1],
    body: [-0.14, 0.15, 0],
    chest: [-0.3, 0.2, 0],
    R: [0.05, 0.94, 0.3],
    L: [-0.5, -0.6, -0.2],
    FR: [0.16, 0.1, -0.25],
    FL: [-0.15, 0, 0.1],
    blade: [-0.1, 0.95, 0.25],
    blade2: [-0.5, -0.5, 0.6],
  },
  runLow: {
    hips: [0, -0.3, 0.3],
    body: [0.72, 0.1, 0],
    chest: [0.1, -0.1, 0],
    R: [0.42, -0.35, -0.78],
    L: [-0.35, -0.45, -0.7],
    FR: [0.14, 0.12, -0.85],
    FL: [-0.14, 0, 0.5],
    blade: [0.35, 0.12, -0.92],
    blade2: [-0.35, 0.1, -0.92],
  },
  tuck: {
    hips: [0, 0, 0],
    body: [0.35, 0, 0],
    chest: [0.6, 0, 0],
    R: [0.25, -0.35, 0.6],
    L: [-0.25, -0.5, 0.55],
    FR: [0.14, 0.52, 0.24],
    FL: [-0.14, 0.58, 0.3],
    blade: [0.85, 0.3, 0.3],
    blade2: [-0.85, 0.3, 0.3],
  },
  spread: {
    hips: [0, -0.2, 0],
    body: [0.1, 0, 0.1],
    chest: [0.05, 0.1, 0],
    R: [0.93, 0, 0.25],
    L: [-0.85, -0.2, -0.1],
    FR: [0.34, 0, 0.12],
    FL: [-0.28, 0.06, -0.3],
    blade: [0.95, 0, 0.3],
    blade2: [-0.95, 0, 0.2],
  },
  stabUp: {
    hips: [0, 0.02, 0],
    body: [-0.08, 0, 0],
    chest: [-0.15, 0, 0],
    R: [-0.24, 0.72, 0.4],
    L: [0.28, 0.72, 0.4],
    FR: [0.2, 0, -0.16],
    FL: [-0.18, 0, 0.2],
    blade: [0, -0.98, 0.15],
    blade2: [0, -0.98, 0.15],
  },
  stabDown: {
    hips: [0, -0.5, 0.05],
    body: [0.4, 0, 0],
    chest: [0.3, 0, 0],
    R: [-0.28, -0.42, 0.62],
    L: [0.3, -0.42, 0.62],
    FR: [0.26, 0, -0.5],
    FL: [-0.24, 0, 0.34],
    blade: [0, -0.99, 0.1],
    blade2: [0, -0.99, 0.1],
  },
  hold: {
    hips: [0, -0.06, 0],
    body: [0, -0.3, 0],
    chest: [-0.05, -0.15, 0],
    R: [0.25, 0.1, 0.9],
    L: [-0.3, -0.8, 0],
    FR: [0.24, 0, -0.16],
    FL: [-0.18, 0, 0.18],
    blade: [0.1, 0.97, 0.2],
    blade2: [-0.3, -0.6, 0.7],
  },
  twin: {
    hips: [0, -0.16, 0],
    body: [0.16, 0.2, 0],
    chest: [0.1, 0, 0],
    R: [0.34, -0.42, 0.62],
    L: [-0.28, -0.25, 0.72],
    FR: [0.26, 0, -0.34],
    FL: [-0.24, 0, 0.32],
    blade: [-0.45, 0.35, 0.8],
    blade2: [0.5, 0.4, 0.75],
  },
};
// keys: [seconds, pose, how]. how: 'wind' slows into the pose, 'hit' is fastest as it arrives, 'settle' lands softly.
// go: how far forward over the move in body heights. jump: [from, to, height]. spin and flip: whole turns between two times. events happen on the key they name.
const M = (keys, o = {}) => ({ keys, events: [], ...o });
export const ACTIONS = {
  slashRight: M(
    [
      [0.2, "backRight", "wind"],
      [0.3, "cutLeft", "hit"],
      [0.37, "endLeft", "settle"],
      [0.55, "endLeft", "settle"],
    ],
    { go: 0.35, step: [0.16, 0.32], events: [{ at: 0.3, type: "hit", power: 0.45 }] },
  ),
  slashLeft: M(
    [
      [0.16, "endLeft", "wind"],
      [0.27, "cutRight", "hit"],
      [0.34, "endRight", "settle"],
      [0.52, "endRight", "settle"],
    ],
    { go: 0.35, step: [0.12, 0.28], events: [{ at: 0.27, type: "hit", power: 0.45 }] },
  ),
  slashDown: M(
    [
      [0.22, "over", "wind"],
      [0.33, "down", "hit"],
      [0.6, "down", "settle"],
    ],
    { go: 0.3, step: [0.18, 0.34], events: [{ at: 0.33, type: "hit", power: 0.6 }] },
  ),
  dash: M(
    [
      [0.16, "low", "wind"],
      [0.26, "runLow", "hit"],
      [0.5, "runLow", "settle"],
      [0.66, "cutLeft", "hit"],
      [0.86, "endLeft", "settle"],
    ],
    {
      go: 2.4,
      step: [0.16, 0.6],
      events: [
        { at: 0.18, type: "dash" },
        { at: 0.66, type: "hit", power: 0.6 },
      ],
    },
  ),
  spin: M(
    [
      [0.24, "backRight", "wind"],
      [0.36, "spread", "hit"],
      [0.86, "spread", "settle"],
      [1.1, "endLeft", "settle"],
    ],
    {
      go: 0.5,
      step: [0.24, 0.86],
      spin: [0.26, 0.92, 2],
      events: [
        { at: 0.42, type: "hit", power: 0.35 },
        { at: 0.62, type: "hit", power: 0.35 },
        { at: 0.82, type: "hit", power: 0.5 },
      ],
    },
  ),
  plunge: M(
    [
      [0.36, "stabUp", "wind"],
      [0.48, "stabDown", "hit"],
      [1.35, "stabDown", "settle"],
      [1.65, "ready", "settle"],
    ],
    {
      events: [
        { at: 0.48, type: "slam", power: 1 },
        { at: 0.56, type: "pillar" },
      ],
    },
  ),
  grow: M(
    [
      [0.3, "hold", "settle"],
      [0.95, "hold", "settle"],
      [1.15, "ready", "settle"],
    ],
    { morph: [0.3, 0.72], events: [{ at: 0.34, type: "change" }] },
  ),
  heavyRight: M(
    [
      [0.5, "backRight", "wind"],
      [0.62, "backRight", "wind"],
      [0.77, "cutLeft", "hit"],
      [0.95, "endLeft", "settle"],
      [1.25, "endLeft", "settle"],
    ],
    { go: 0.6, step: [0.55, 0.8], events: [{ at: 0.77, type: "hit", power: 0.9 }] },
  ),
  heavyDown: M(
    [
      [0.5, "over", "wind"],
      [0.66, "over", "wind"],
      [0.81, "down", "hit"],
      [1.3, "down", "settle"],
    ],
    { go: 0.5, step: [0.6, 0.84], events: [{ at: 0.81, type: "slam", power: 0.9 }] },
  ),
  launch: M(
    [
      [0.34, "low", "wind"],
      [0.47, "up", "hit"],
      [0.85, "up", "settle"],
      [1, "tuck", "settle"],
    ],
    {
      go: 0.3,
      step: [0.3, 0.45],
      jump: [0.45, 1.25, 1.05, "hang"],
      events: [{ at: 0.47, type: "hit", power: 0.7 }],
    },
  ),
  flip: M(
    [
      [0.14, "tuck", "wind"],
      [0.62, "tuck", "settle"],
      [0.8, "over", "wind"],
    ],
    { go: 0.4, jump: [0, 0.8, 1.05, "hold"], flip: [0.08, 0.7, 1], events: [] },
  ),
  slam: M(
    [
      [0.1, "over", "wind"],
      [0.26, "down", "hit"],
      [0.8, "down", "settle"],
      [1.1, "ready", "settle"],
    ],
    { go: 0.5, jump: [0, 0.26, 1.05, "fall"], events: [{ at: 0.26, type: "slam", power: 1 }] },
  ),
  finish: M(
    [
      [0.5, "low", "wind"],
      [0.62, "low", "wind"],
      [0.75, "endRight", "hit"],
      [2, "endRight", "settle"],
    ],
    { go: 1.3, step: [0.58, 0.8], events: [{ at: 0.75, type: "hit", power: 1 }] },
  ),
  split: M(
    [
      [0.35, "hold", "settle"],
      [0.8, "twin", "settle"],
      [1.2, "twin", "settle"],
    ],
    { morph: [0.35, 0.72], events: [{ at: 0.38, type: "change" }] },
  ),
  idle: M(
    [
      [0.5, "rest", "settle"],
      [3, "rest", "settle"],
    ],
    { breathe: true },
  ),
  guard: M(
    [
      [0.4, "ready", "settle"],
      [2, "ready", "settle"],
    ],
    { breathe: true },
  ),
  twinIdle: M(
    [
      [0.4, "twin", "settle"],
      [3, "twin", "settle"],
    ],
    { breathe: true },
  ),
};
const POW = {
  wind: [(k, n) => 1 - (1 - k) ** n, { body: 3.2, arm: 2.6, blade: 2 }],
  hit: [(k, n) => k ** n, { body: 1.5, arm: 2.2, blade: 3.1 }],
  settle: [(k, n) => 1 - (1 - k) ** n, { body: 3.6, arm: 3, blade: 2.4 }],
}; // the blade is always last to leave, and all three meet at the hit
const GROUP = {
  hips: "body",
  body: "body",
  chest: "body",
  FR: "body",
  FL: "body",
  R: "arm",
  L: "arm",
  blade: "blade",
  blade2: "blade",
};

export function plan(
  list,
  { start = "ready", weapon = "slim", stop = 0.07, speed = 1, poses = POSES, actions = ACTIONS } = {},
) {
  const A = [],
    events = [];
  let t = 0,
    z = 0,
    pose = start,
    shape = weapon;
  for (const item of list) {
    const a = actions[item.move];
    if (!a) throw new Error(`No move "${item.move}". Use: ${Object.keys(actions).join(", ")}`);
    const v = (item.speed || 1) * speed,
      to = item.to || (item.move === "split" ? "twin" : item.move === "grow" ? "great" : shape);
    if (a.keys.some((k) => !poses[k[1]])) throw new Error(`${item.move} uses a pose that does not exist`);
    let keys = a.keys,
      len = item.length ? item.length * v : keys.at(-1)[0];
    if (len > keys.at(-1)[0]) keys = [...keys.slice(0, -1), [len, ...keys.at(-1).slice(1)]];
    const e = {
      item,
      a,
      keys,
      v,
      t,
      z,
      from: pose,
      shape,
      to: a.morph ? to : shape,
      len: len / v,
      go: item.far ?? a.go ?? 0,
    };
    A.push(e);
    for (const q of a.events)
      events.push({
        ...q,
        at: t + q.at / v,
        move: item.move,
        index: A.length - 1,
        ...(q.type === "change" ? { to } : {}),
        ...(item.effect && q.type !== "dash" ? { effect: item.effect } : {}),
      });
    t += e.len;
    z += e.go;
    pose = keys.at(-1)[1];
    shape = e.to;
  }
  // impact freeze: time really stops on a hit, longer for stronger ones, then goes on. `show` seconds include it.
  let add = 0;
  for (const e of events) {
    e.show = e.at + add;
    e.stop = ["hit", "slam"].includes(e.type) ? stop * (0.5 + 1.3 * e.power) : 0;
    add += e.stop;
  }
  const length = t + add;
  const real = (s) => {
    let x = s,
      frozen = 0;
    for (const e of events) {
      if (!e.stop || s <= e.show) continue;
      const d = Math.min(e.stop, s - e.show);
      x -= d;
      if (d < e.stop) frozen = 1 - d / e.stop;
    }
    return [clamp(x, 0, t), frozen];
  };
  function body(x) {
    const e = A.findLast((q) => x >= q.t - 1e-9) || A[0],
      u = Math.min((x - e.t) * e.v, e.keys.at(-1)[0]);
    let i = e.keys.findIndex((k) => u < k[0]);
    if (i < 0) i = e.keys.length - 1;
    const k = e.keys[i],
      t0 = i ? e.keys[i - 1][0] : 0,
      a = poses[i ? e.keys[i - 1][1] : e.from],
      b = poses[k[1]],
      lin = clamp((u - t0) / Math.max(1e-6, k[0] - t0)),
      [f, n] = POW[k[2]],
      s = {};
    for (const p in GROUP) s[p] = mix(a[p], b[p], f(lin, n[GROUP[p]]));
    for (const p of ["blade", "blade2"]) {
      const l = Math.hypot(...s[p]) || 1;
      s[p] = s[p].map((c) => c / l);
    }
    const between = (q) => (q ? clamp((u - q[0]) / (q[1] - q[0])) : u >= e.keys.at(-1)[0] ? 1 : 0),
      smooth = (c) => c * c * (3 - 2 * c),
      st = between(a.step || e.a.step || [0, e.keys.at(-1)[0]]);
    s.z = e.z + e.go * smooth(st);
    s.y = 0;
    s.air = false;
    if (e.a.step && st > 0 && st < 1) {
      const m = Math.sin(Math.PI * st) * 0.12 * Math.min(1, e.go);
      s[s.FR[2] > s.FL[2] ? "FR" : "FL"] = s[s.FR[2] > s.FL[2] ? "FR" : "FL"].map((c, j) =>
        j === 1 ? c + m : c,
      );
    }
    if (e.a.jump) {
      const [q0, q1, h, how] = e.a.jump,
        c = clamp((u - q0) / (q1 - q0));
      s.y =
        how === "hang"
          ? h * (1 - (1 - c) ** 2)
          : how === "fall"
            ? h * (1 - c * c)
            : how === "hold"
              ? h + 0.12 * Math.sin(Math.PI * c)
              : h * 4 * c * (1 - c);
      s.air = s.y > 0.02;
    }
    s.spin = e.a.spin ? TAU * e.a.spin[2] * smooth(between(e.a.spin)) : 0;
    s.flip = e.a.flip ? TAU * e.a.flip[2] * smooth(between(e.a.flip)) : 0;
    if (e.a.breathe) {
      const b_ = Math.sin(x * 1.9),
        c_ = Math.sin(x * 1.9 - 0.5);
      s.hips = [s.hips[0], s.hips[1] + b_ * 0.008, s.hips[2]];
      s.chest = [s.chest[0] - c_ * 0.025, s.chest[1], s.chest[2] + Math.sin(x * 0.7) * 0.015];
      s.R = [s.R[0], s.R[1] + c_ * 0.012, s.R[2]];
      s.L = [s.L[0], s.L[1] + c_ * 0.012, s.L[2]];
    }
    const w = { slim: 0, great: 0, twin: 0 },
      g = e.a.morph ? smooth(between(e.a.morph)) : 0;
    w[e.shape] += 1 - g;
    w[e.to] += g;
    s.shape = w;
    s.changing = Math.sin(Math.PI * g);
    s.move = e.item.move;
    s.index = A.indexOf(e);
    s.fast = k[2] === "hit" ? lin : k[2] === "settle" && i && e.keys[i - 1][2] === "hit" ? 1 - lin : 0;
    if (e.a.spin && s.spin > 0 && s.spin < TAU * e.a.spin[2]) s.fast = 1;
    return s;
  }
  const show = {
    events,
    length,
    moves: A.map((e) => ({ move: e.item.move, at: e.t })),
    at(s) {
      const [x, frozen] = real(clamp(s, 0, length)),
        p = body(x);
      p.frozen = frozen;
      p.time = x;
      return p;
    },
    hitNow: (s) =>
      Math.max(
        0,
        ...events
          .filter((e) => e.stop && s >= e.show && s < e.show + 0.35)
          .map((e) => e.power * (1 - (s - e.show) / 0.35)),
      ),
    // Lock-on camera. Keeps hero and target in view, drifts round, leans with speed and turns, and backs off when they are apart. Worked out from time, so it can be scrubbed too. Units are body heights.
    camera(
      s,
      {
        target = [0, 0, show.reach + 1.2],
        side = 1,
        height = 0.62,
        near = 1.75,
        drift = 0.14,
        tilt = 1,
        calm = false,
      } = {},
    ) {
      let z = 0,
        y = 0,
        W = 0;
      for (let i = 0; i < 12; i++) {
        const q = show.at(s - i * 0.045),
          w = Math.exp(-i * 0.22);
        z += q.z * w;
        y += q.y * w;
        W += w;
      }
      z /= W;
      y /= W;
      const now = show.at(s),
        was = show.at(s - 0.1),
        v = (now.z - was.z) / 0.1,
        gap = Math.hypot(target[0], target[2] - now.z),
        a =
          side * (0.95 + Math.sin(s * drift * 2.1) * 0.55) +
          (calm ? 0 : Math.sin(Math.min(now.spin, TAU * 2) / 4) * 0.35 * side),
        far = near + Math.min(2.2, gap * 0.13) + Math.max(y, now.y) * 0.75 + clamp(v * 0.12, 0, 0.5),
        k = clamp(0.3 - gap * 0.03, 0.05, 0.3),
        L = [target[0] * k, 0.52 + y * 0.5 + now.y * 0.4, z + (target[2] - z) * k],
        big = show.hitNow(s);
      return {
        eye: [L[0] + Math.sin(a) * far, height + y * 0.45 + 0.1 * far, L[2] - Math.cos(a) * far],
        look: L,
        roll: calm
          ? 0
          : tilt *
            (clamp(v * 0.022, -0.1, 0.1) * side + 0.1 * Math.sin(now.flip) + 0.05 * Math.sin(now.spin)),
        fov: 38 + clamp(v * 1.6, 0, 9) - big * 3,
        push: big,
      };
    },
  };
  show.reach = z;
  return show;
}
// A full example, about half a minute. Change it freely.
export const EXAMPLE = [
  { move: "guard", length: 2 },
  { move: "slashRight" },
  { move: "slashLeft" },
  { move: "slashRight", speed: 1.2 },
  { move: "slashLeft", speed: 1.2 },
  { move: "slashDown" },
  { move: "dash" },
  { move: "spin" },
  { move: "plunge" },
  { move: "grow", to: "great" },
  { move: "heavyRight" },
  { move: "heavyDown" },
  { move: "heavyRight", speed: 1.15 },
  { move: "grow", to: "slim" },
  { move: "launch" },
  { move: "flip" },
  { move: "slam" },
  { move: "finish" },
  { move: "split" },
  { move: "twinIdle", length: 6.5 },
];
