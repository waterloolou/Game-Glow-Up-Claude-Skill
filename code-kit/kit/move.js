// Movement with weight. Everything here only returns angles or poses, so the game keeps its own rules and timing.
import * as THREE from "three";
import { clamp } from "./util.js";
const ease = (t) => t * t * (3 - 2 * t);

// A swing where the body leads, the arm follows, the weapon comes last, and the tip is fastest exactly at contact.
//   const swing = createSwing({ wind: 0.16, strike: 0.1, recover: 0.4 });     wind + strike = time from button to hit: keep what the game has
//   on attack: swing.start();    each frame: const p = swing.update(dt); hips.rotation.y = p.body; arm.rotation.y = p.arm; sword.rotation.y = p.weapon; if (p.hit) ...
export function createSwing({ wind = 0.16, strike = 0.1, recover = 0.4, reach = 1, heavy = 0.5 } = {}) {
  let t = Infinity;
  const hitAt = wind + strike,
    B = 0.5 * reach,
    A = 1.1 * reach,
    W = 0.9 * reach,
    p = { body: 0, arm: 0, weapon: 0, hit: false, phase: "idle" };
  const part = (x, back, late) => {
    // wind up, then speed grows all the way to contact
    const turn = wind * (0.72 + late * 0.5);
    if (x < turn) return -back * ease(x / turn);
    if (x < hitAt) {
      const k = (x - turn) / (hitAt - turn);
      return -back + back * 1.25 * k ** (1.6 + late * 1.6);
    }
    const k = clamp((x - hitAt) / recover),
      over = back * (0.35 + heavy * 0.35) * (1 - late * 0.4);
    return (
      (back * 0.25 + over * (1 - Math.exp(-k * 9))) *
      (1 - ease(clamp((k - 0.35 - late * 0.1) / (0.65 - late * 0.1))))
    );
  };
  return {
    hitAt,
    start() {
      t = 0;
    },
    get busy() {
      return t < hitAt + recover;
    },
    update(dt) {
      const before = t;
      t += dt;
      p.hit = before < hitAt && t >= hitAt;
      if (!(t < hitAt + recover)) {
        p.body = p.arm = p.weapon = 0;
        p.phase = "idle";
        return p;
      }
      p.body = part(t, B, 0);
      p.arm = part(t, A, 0.5);
      p.weapon = part(t, W, 1);
      p.phase = t < wind ? "wind" : t < hitAt ? "strike" : "recover";
      return p;
    },
  };
}

// Tails, ropes, antennae, capes. The base leads and the tip comes late, so a change of direction passes through an S. Length never changes.
//   const tail = createTail(bones, { loose: 0.6, axis: 'y' });    each frame: tail.update(dt, body.rotation.y, wag)
export function createTail(
  bones,
  { loose = 0.5, axis = "y", limit = 0.7, rest = bones.map((b) => b.rotation[axis]) } = {},
) {
  const a = bones.map(() => 0),
    s = bones.map(() => 0),
    stiff = 260 - 200 * clamp(loose),
    damp = 2 * Math.sqrt(stiff) * (0.75 - 0.35 * clamp(loose));
  let first = true;
  return {
    update(dt, heading = 0, wag = 0) {
      if (first) {
        a.fill(heading);
        first = false;
      }
      dt = Math.min(dt, 0.1);
      for (let n = Math.ceil(dt * 240), h = dt / n; n-- > 0;)
        for (let i = 0; i < a.length; i++) {
          const want = i ? a[i - 1] : heading + wag;
          s[i] += (stiff * (want - a[i]) - damp * s[i]) * h;
          a[i] += s[i] * h;
          a[i] = clamp(a[i], (i ? a[i - 1] : heading) - limit, (i ? a[i - 1] : heading) + limit);
        }
      bones.forEach((b, i) => {
        b.rotation[axis] = rest[i] + a[i] - (i ? a[i - 1] : heading);
      });
      return a;
    },
  };
}

// Turning to look: eyes first, then the head with a dip and a blink, then the chest. Returns angles and how closed the eyes are (0 to 1).
//   const look = createLook();  look.at(yaw);  each frame: const p = look.update(dt); head.rotation.set(p.dip, p.head, 0); chest.rotation.y = p.chest; lids(p.blink);
export function createLook({ calm = 0.5, scared = false } = {}) {
  let from = 0,
    to = 0,
    t = 9,
    next = 3;
  const p = { eyes: 0, head: 0, chest: 0, dip: 0, blink: 0 };
  return {
    scared,
    at(yaw) {
      if (Math.abs(yaw - to) < 0.02) return;
      from = p.head + p.chest;
      to = yaw;
      t = 0;
    }, // can be called again halfway
    update(dt) {
      t += dt;
      const size = clamp(Math.abs(to - from) / 1.2),
        T = 0.22 + 0.35 * calm + 0.25 * size,
        late = 0.1 * calm,
        k = ease(clamp((t - late) / T)),
        all = from + (to - from) * k,
        mid = Math.sin(Math.PI * clamp((t - late) / T));
      p.head = all * 0.7;
      p.chest = (from + (to - from) * ease(clamp((t - late - 0.08) / T))) * 0.3;
      p.eyes = clamp(to - p.head - p.chest, -0.6, 0.6) * clamp(t / 0.05);
      p.dip = mid * 0.2 * size;
      next -= dt;
      if (next < -0.16) next = 2.5 + Math.abs(Math.sin(t * 91.7)) * 3;
      const idle = next < 0 ? Math.sin(Math.PI * clamp(-next / 0.16)) : 0;
      p.blink = this.scared ? 0 : Math.max(idle, size > 0.25 ? clamp(mid * 1.6 - 0.5) : 0);
      return p;
    },
  };
}

// Inspect screens and weapon menus. parts, outside first: [{ object, way: new THREE.Vector3(0, 0.4, 0), turn: 2 }]; way is where it really comes off, turn is for screws.
//   const open = takeApart(parts);  open(0) together, open(1) apart. They leave in order and come home last one first. Drive it with a slider, scroll or time.
export function takeApart(parts, { overlap = 0.6 } = {}) {
  const home = parts.map(({ object: o }) => ({ p: o.position.clone(), q: o.quaternion.clone() })),
    N = parts.length,
    span = 1 / (1 + (N - 1) * (1 - overlap)),
    q = new THREE.Quaternion(),
    a = new THREE.Vector3();
  return (x) =>
    parts.forEach(({ object: o, way, turn = 0 }, i) => {
      const k = ease(clamp((clamp(x) - i * span * (1 - overlap)) / span));
      o.position.copy(home[i].p).addScaledVector(way, k);
      o.quaternion.copy(home[i].q);
      if (turn)
        o.quaternion.multiply(
          q.setFromAxisAngle(
            a.copy(way).applyQuaternion(home[i].q.clone().invert()).normalize(),
            turn * Math.PI * 2 * k,
          ),
        );
    });
}
