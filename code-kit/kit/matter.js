// Say once what a thing is made of. The bounce, squash, sound, dust, camera shake and the things nearby all follow.
//   const world = createMatter({ scene, feel, sound, floor: (x, z) => land.at(x, z) });     feel, sound and floor are optional
//   world.drop(crate, 'wood', { velocity: new THREE.Vector3(0, 0, 3) });
//   world.loose(lamp, { stiff: 6, die: 1 });                 a hanging lamp swings when something lands near it
//   world.on((point, power, material) => water.ripple(point, power));
//   each frame: world.update(dt);      also: world.knock(point, 0.8, 'stone') for hits that come from the game
// Pictures only. In an online game, or when the thing can hurt the player, let the game move it and call knock() yourself.
import * as THREE from "three";
import { clamp, random } from "./util.js";

const G = 9.81; // bounce: speed kept. flat: how far it squashes. air: falling speed limit in m/s. hit: how loud and heavy. dust and sound name kit effects
export const MATTER = {
  rubber: { bounce: 0.78, flat: 0.28, hit: 0.25, dust: "dust", step: "dirt" },
  wood: { bounce: 0.38, flat: 0, hit: 0.5, dust: "wood", step: "wood" },
  metal: { bounce: 0.45, flat: 0, hit: 0.7, dust: "metal", step: "metal", ring: true },
  glass: { bounce: 0.28, flat: 0, hit: 0.25, dust: "dust", step: "stone", ring: true },
  stone: { bounce: 0.16, flat: 0, hit: 1, dust: "stone", step: "stone" },
  mud: { bounce: 0, flat: 0.6, hit: 0.5, dust: "dirt", step: "water", stays: true },
  cloth: { bounce: 0, flat: 0.3, air: 2.2, hit: 0.05, dust: "dust", step: "snow", stays: true },
  leaf: { bounce: 0, flat: 0, air: 0.9, sway: 1, hit: 0, step: "grass" },
  paper: { bounce: 0, flat: 0, air: 1.3, sway: 0.8, hit: 0, step: "grass" },
};

export function createMatter({ scene, feel, sound, floor = () => 0, seed = 5, reach = 6 } = {}) {
  const moving = [],
    loose = [],
    heard = [],
    r = random(seed),
    box = new THREE.Box3(),
    v = new THREE.Vector3(),
    spot = new THREE.Vector3(),
    q = new THREE.Quaternion(),
    X = new THREE.Vector3(),
    UP = new THREE.Vector3(0, 1, 0);
  const api = {
    knock(point, power = 0.5, material = "stone") {
      const m = MATTER[material] || MATTER.stone,
        p = clamp(power * m.hit);
      for (const l of loose) {
        l.object.getWorldPosition(v);
        const d = v.distanceTo(point),
          k = p / (1 + ((d / reach) * 2.5) ** 2);
        if (k > 0.004) {
          X.subVectors(v, point);
          if (Math.hypot(X.x, X.z) < 0.02) X.set(0.35, 0, 0.94);
          const a = Math.hypot(X.x, X.z);
          l.push(k, X.x / a, X.z / a);
        }
      }
      for (const f of heard) f(point, p, material);
      if (feel && p > 0.03) feel.hit(point, { power: p * 0.8, surface: m.dust || "dust", freezeFrames: 0 });
      if (sound?.on) {
        if (p > 0.3) sound.hit(p, m.ring ? "metal" : "flesh");
        sound.step(m.step, 0.4 + power);
      }
    },
    on(f) {
      heard.push(f);
      return () => heard.splice(heard.indexOf(f), 1);
    },
    // Tall heavy things are slow (stiff 6, die 1). Cups and signs are quick (stiff 40, die 6). Each dies away at its own rate.
    loose(object, { stiff = 14, die = 2, amount = 0.35 } = {}) {
      const base = object.quaternion.clone(),
        a = [0, 0],
        s = [0, 0],
        e = new THREE.Euler();
      const l = {
        object,
        push(k, x, z) {
          s[0] += z * k * amount * stiff;
          s[1] -= x * k * amount * stiff;
        },
        update(dt) {
          for (let n = Math.ceil(dt * 240), h = dt / n; n-- > 0;)
            for (const i of [0, 1]) {
              s[i] += (-stiff * stiff * a[i] - 2 * die * s[i]) * h;
              a[i] += s[i] * h;
            }
          object.quaternion.copy(base).multiply(q.setFromEuler(e.set(a[0], 0, a[1])));
        },
        get angle() {
          return Math.hypot(...a);
        },
        stop() {
          loose.splice(loose.indexOf(l), 1);
          object.quaternion.copy(base);
        },
      };
      loose.push(l);
      return l;
    },
    drop(object, material = "wood", { velocity = new THREE.Vector3(), onLand, roll } = {}) {
      const m = MATTER[material];
      if (!m) throw new Error(`Unknown material "${material}". Use: ${Object.keys(MATTER).join(", ")}`);
      box.setFromObject(object);
      const low = object.position.y - box.min.y,
        high = box.max.y - box.min.y,
        wide = (box.max.x - box.min.x) / 2,
        scale = object.scale.clone(),
        turn = object.quaternion.clone();
      const o = {
        object,
        m,
        material,
        v: velocity.clone(),
        low,
        high,
        scale,
        turn,
        flat: 0,
        t: r() * 6,
        rest: false,
        hits: 0,
        shift: 0,
        onLand,
        roll: roll ?? (material === "rubber" || m.ring ? wide : 0),
        from: object.position.clone(),
      };
      moving.push(o);
      o.stop = () => {
        const i = moving.indexOf(o);
        if (i >= 0) moving.splice(i, 1);
        object.scale.copy(scale);
      };
      return o;
    },
    update(dt) {
      for (const o of [...moving]) {
        const { object: b, m } = o;
        b.position.y += o.shift;
        o.shift = 0; // the squash is only for show, so take it out of the sums
        for (let n = Math.ceil(dt * 120), h = dt / n; n-- > 0;) {
          // small steps, so bounces are the same at 30 and 144 fps
          o.t += h;
          const ground = floor(b.position.x, b.position.z) + o.low;
          if (!o.rest) {
            o.v.y -= G * h;
            if (!m.air) b.position.y += (G * h * h) / 2; // exact fall, whatever the frame rate
            if (m.air) {
              const k = 1 - Math.exp((-h * G) / m.air);
              o.v.y += (-m.air - o.v.y) * (o.v.y < -m.air ? 1 : k * 0.15);
              o.v.x *= 1 - k * 0.3;
              o.v.z *= 1 - k * 0.3;
            }
            if (m.sway) {
              const w = o.t * 2.6;
              b.position.x += Math.cos(w) * m.sway * h * 1.3;
              b.position.y += Math.abs(Math.sin(w)) * 0.55 * m.sway * h;
              b.quaternion.copy(o.turn).multiply(q.setFromAxisAngle(X.set(0, 0, 1), Math.cos(w) * 0.6));
            } // swings side to side, slowest at each turn
            b.position.addScaledVector(o.v, h);
          }
          if (o.roll && o.hits) {
            const s = Math.hypot(o.v.x, o.v.z) * h;
            if (s > 1e-6)
              b.quaternion.premultiply(q.setFromAxisAngle(X.set(o.v.z, 0, -o.v.x).normalize(), s / o.roll));
          } // turns by distance over radius, so it never slides
          if (!o.rest && b.position.y <= ground) {
            const speed = m.air
              ? -o.v.y
              : Math.sqrt(Math.max(0, o.v.y * o.v.y - 2 * G * (ground - b.position.y)));
            b.position.y = ground;
            o.hits++;
            const power = clamp(speed / 7);
            o.flat = m.flat * clamp(speed / 5);
            spot.set(b.position.x, ground - o.low, b.position.z);
            api.knock(spot, power, o.material);
            o.onLand?.(power, o.hits);
            o.v.y = speed * m.bounce;
            o.v.x *= 0.82;
            o.v.z *= 0.82;
            if (o.v.y < 0.25) {
              o.v.y = 0;
              o.rest = true;
              if (!o.roll) o.v.set(0, 0, 0);
              if (m.sway) b.quaternion.copy(o.turn);
            }
          } else if (o.rest) {
            o.v.x *= 1 - h * 1.6;
            o.v.z *= 1 - h * 1.6;
            b.position.x += o.v.x * h;
            b.position.z += o.v.z * h;
            b.position.y = floor(b.position.x, b.position.z) + o.low;
          }
          if (!m.stays) o.flat *= Math.exp(-h * 26);
        }
        const f = o.flat,
          w = 1 / Math.sqrt(1 - f);
        b.scale.set(o.scale.x * w, o.scale.y * (1 - f), o.scale.z * w);
        o.shift = o.low * f;
        b.position.y -= o.shift; // keeps its volume and its feet on the ground
        if (o.rest && !m.stays && f < 0.002 && o.v.lengthSq() < 1e-4) o.stop();
        else if (o.rest && m.stays) moving.splice(moving.indexOf(o), 1);
      }
      for (const l of loose) l.update(dt);
    },
    get busy() {
      return moving.length;
    },
  };
  return api;
}
