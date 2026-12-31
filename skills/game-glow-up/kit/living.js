// People and animals that stand, walk and look alive. Feet are planted in the world, so they cannot slide.
//   const wolf = createAnimal('wolf', { at: land.at });  scene.add(wolf.object);  wolf.update(dt, { speed: 1.4, turn: 0.1 });
//   const hero = createPerson({ shirt: '#5b6b4a' });     scene.add(hero.object);  hero.update(dt, { speed: 1.3 });
// These are stand-ins with correct proportions and motion. For a face in close-up, load a real rigged model instead.
import * as THREE from "three";
import { aim, buildBody, reach } from "./body.js";
import { clamp, lerp, random, smooth } from "./util.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const NOISE = /* glsl */ `
  float lh(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float ln(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(mix(lh(i),lh(i+vec3(1,0,0)),f.x),mix(lh(i+vec3(0,1,0)),lh(i+vec3(1,1,0)),f.x),f.y),mix(mix(lh(i+vec3(0,0,1)),lh(i+vec3(1,0,1)),f.x),mix(lh(i+vec3(0,1,1)),lh(i+vec3(1,1,1)),f.x),f.y),f.z); }`;

// coat pattern: 0 plain, 1 stripes, 2 spots, 3 patches
const COAT = /* glsl */ `
  vec3 coat(vec3 base, vec3 p, vec3 n){ float a = ln(p * 9.) * .6 + ln(p * 23.) * .4; vec3 c = base * (.8 + a * .4);
    if (pattern > .5 && pattern < 1.5) c = mix(c, mark, smoothstep(.3, .6, sin(p.z * 58. + ln(p * 6.) * 8. + abs(p.x) * 9.)) * .85);
    if (pattern > 1.5 && pattern < 2.5) { float s = 9.; vec3 g = p * 17.; for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) { vec3 o = floor(g) + vec3(i, j, k); s = min(s, length(o + vec3(lh(o), lh(o + 7.), lh(o + 13.)) - g)); } c = mix(mark, c, smoothstep(.28, .42, s)); }
    if (pattern > 2.5) c = mix(c, mark, smoothstep(.5, .54, ln(p * 3.2 + 4.)));
    return c; }`;

function skinned(body, material, bind) {
  const m = new THREE.SkinnedMesh(body.geometry, material);
  m.bind(body.skeleton, new THREE.Matrix4());
  m.frustumCulled = false;
  m.castShadow = m.receiveShadow = true;
  m.userData.keep = true;
  return m;
}

function hide({
  pattern = 0,
  mark = "#222",
  roughness = 0.75,
  skin = false,
  layer = 0,
  shells = 1,
  length = 0.02,
}) {
  const m = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness,
      specularIntensity: skin ? 0.8 : 0.45,
      envMapIntensity: skin ? 0.9 : 0.6,
      sheen: skin ? 0.35 : 0,
      sheenRoughness: 0.5,
      sheenColor: new THREE.Color("#ffd9c4"),
    }),
    h = layer / shells;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      pattern: { value: pattern },
      mark: { value: new THREE.Color(mark) },
      layerH: { value: h },
      furLen: { value: length },
    });
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 aRest, aFlow; attribute float aFur; uniform float layerH, furLen; varying vec3 vRest, vRestN; varying float vFur;",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vRest = aRest; vRestN = normal; vFur = aFur;
        vec3 lie = normalize(aFlow - normal * dot(aFlow, normal) + vec3(0., -.25, 0.) + 1e-4); // hairs lie along the bone, and droop
        transformed += (normal * layerH * .75 + lie * layerH * layerH * .95) * furLen * aFur;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform float pattern, layerH, furLen; uniform vec3 mark; varying vec3 vRest, vRestN; varying float vFur;${NOISE}${COAT}`,
      )
      .replace(
        "#include <color_fragment>",
        `diffuseColor.rgb = coat(vColor.rgb, vRest, vRestN);
        ${
          layer
            ? `{ if (vFur < .04) discard;
          float clump = ln(vRest * 60.); vec3 g = vRest * 640. + (ln(vRest * 90.) - .5) * 5.; vec3 id = floor(g); float r = lh(id), guard = step(.86, r);
          float tall = mix(.45 + r * .4, 1.05, guard) * (.7 + clump * .5), thick = (1. - layerH / tall) * mix(.95, .75, guard); // dense undercoat, a few long guard hairs
          if (layerH > tall || length(fract(g) - .5) > thick * .85) discard;
          diffuseColor.rgb *= mix(.55, 1.25, layerH) * (.82 + r * .36); }`
            : skin
              ? ""
              : "diffuseColor.rgb *= mix(1., .5, clamp(vFur, 0., 1.));"
        }`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `float roughnessFactor = roughness; ${skin ? "roughnessFactor = mix(.93, roughness * (.82 + ln(vRest * 140.) * .35), vFur);" : ""}`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        skin
          ? `{ float e = mix(ln(vRest * vec3(900., 260., 900.)) * .8 + ln(vRest * vec3(9., 5., 9.)) * 9., ln(vRest * 620.) * .6 + ln(vRest * 230.) * .4, vFur); vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1); normal = normalize(abs(det) * normal - sign(det) * (dFdx(e) * r1 + dFdy(e) * r2) * .00042); }`
          : "",
      )
      .replace(
        "#include <emissivemap_fragment>",
        skin
          ? `#include <emissivemap_fragment>
        #if NUM_DIR_LIGHTS > 0
        { float wrap = clamp(dot(normal, directionalLights[0].direction) * .5 + .5, 0., 1.); totalEmissiveRadiance += diffuseColor.rgb * vFur * vec3(.42, .12, .07) * directionalLights[0].color * wrap * (1. - wrap) * .22; } // light travels under the skin at the shadow edge
        #endif`
          : "#include <emissivemap_fragment>",
      );
  };
  m.customProgramCacheKey = () => `kit-hide-${skin}-${layer > 0}`;
  return m;
}

function eyeTexture({ iris = "#6b4a24", pupil = "round", white = 0.42 }) {
  // iris size as a share of the eye
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const x = c.getContext("2d"),
    r = random(5),
    col = new THREE.Color(iris),
    css = (k) =>
      `rgb(${[col.r, col.g, col.b].map((v) => Math.min(255, Math.pow(v, 1 / 2.2) * 255 * k) | 0)})`;
  x.fillStyle = "#ddd3cb";
  x.fillRect(0, 0, 256, 256);
  x.strokeStyle = "rgba(170,60,50,.25)";
  for (let i = 0; i < 26; i++) {
    const a = r() * 6.28;
    x.lineWidth = 0.6 + r();
    x.beginPath();
    x.moveTo(128 + Math.cos(a) * 126, 128 + Math.sin(a) * 126);
    x.quadraticCurveTo(
      128 + Math.cos(a + 0.1) * 95,
      128 + Math.sin(a + 0.1) * 95,
      128 + Math.cos(a + (r() - 0.5) * 0.4) * 75,
      128 + Math.sin(a + (r() - 0.5) * 0.4) * 75,
    );
    x.stroke();
  }
  const R = 128 * white,
    g = x.createRadialGradient(128, 128, R * 0.2, 128, 128, R * 1.08);
  g.addColorStop(0, css(0.7));
  g.addColorStop(0.5, css(1.15));
  g.addColorStop(0.82, css(0.75));
  g.addColorStop(0.95, "#140d09");
  g.addColorStop(1, "rgba(20,13,9,0)");
  x.fillStyle = g;
  x.beginPath();
  x.arc(128, 128, R * 1.08, 0, 6.29);
  x.fill();
  for (let i = 0; i < 130; i++) {
    const a = r() * 6.283;
    x.strokeStyle = r() < 0.5 ? "rgba(255,230,180,.16)" : "rgba(0,0,0,.2)";
    x.lineWidth = 1;
    x.beginPath();
    x.moveTo(128 + Math.cos(a) * R * 0.35, 128 + Math.sin(a) * R * 0.35);
    x.lineTo(128 + Math.cos(a) * R * 0.88, 128 + Math.sin(a) * R * 0.88);
    x.stroke();
  }
  x.fillStyle = "#050403";
  x.beginPath();
  if (pupil === "slit") x.ellipse(128, 128, R * 0.13, R * 0.72, 0, 0, 6.29);
  else if (pupil === "bar") x.ellipse(128, 128, R * 0.66, R * 0.26, 0, 0, 6.29);
  else x.arc(128, 128, R * 0.4, 0, 6.29);
  x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function makeEye(radius, opts, lidColor) {
  const e = new THREE.Group(),
    ball = new THREE.SphereGeometry(radius, 28, 20),
    p = ball.attributes.position,
    uv = ball.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) / radius / 2, 0.5 + p.getY(i) / radius / 2);
  const inner = new THREE.Mesh(
    ball,
    new THREE.MeshPhysicalMaterial({
      map: eyeTexture(opts),
      roughness: 0.32,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
    }),
  ); // the clear coat is the wet cornea
  const bulge = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.62, 20, 14),
    new THREE.MeshPhysicalMaterial({
      roughness: 0.02,
      metalness: 0,
      transparent: true,
      opacity: 0.07,
      color: "#000000",
      clearcoat: 1,
    }),
  );
  bulge.position.z = radius * 0.46;
  bulge.renderOrder = 2;
  const look = new THREE.Group();
  look.add(inner, bulge);
  e.add(look);
  const lidM = new THREE.MeshStandardMaterial({ color: lidColor, roughness: 0.6, side: THREE.DoubleSide }),
    lid = (s) => {
      const g = new THREE.SphereGeometry(
        radius * 1.09,
        24,
        10,
        0,
        Math.PI,
        s > 0 ? 0 : Math.PI / 2,
        Math.PI / 2,
      );
      const m = new THREE.Mesh(g, lidM);
      m.castShadow = true;
      e.add(m);
      return m;
    }; // quarter shells that close like real lids
  const up = lid(1),
    low = lid(-1);
  e.userData = { look, up, low };
  e.traverse((o) => {
    o.userData.keep = true;
  });
  return e;
}
function blinker(seed) {
  const r = random(seed);
  let wait = 1 + r() * 3,
    t = 9;
  return {
    force() {
      if (t > 0.3) t = 0;
    },
    step(dt) {
      wait -= dt;
      if (wait < 0) {
        t = 0;
        wait = 1.6 + r() * r() * 7;
      }
      t += dt;
      return t < 0.07 ? t / 0.07 : t < 0.1 ? 1 : t < 0.27 ? 1 - (t - 0.1) / 0.17 : 0;
    },
  };
} // closes faster than it opens

// ---- feet that stay where they are put ----
function walker({ feet, at, stepHeight }) {
  feet.forEach((f) => {
    f.now = V(0, 0, 0);
    f.from = V(0, 0, 0);
    f.down = true;
    f.air = 0;
    f.ready = false;
  });
  let phase = 0,
    was = null;
  const goal = V(0, 0, 0),
    side = V(0, 0, 0);
  return {
    feet,
    get phase() {
      return phase;
    },
    step(dt, { pos, forward, speed, rate, duty, offsets, turn }) {
      phase = (phase + dt * rate) % 1;
      side.set(forward.z, 0, -forward.x);
      const moved = was && Math.hypot(pos.x - was.x, pos.z - was.z) > speed * dt + 0.25;
      was = (was || V(0, 0, 0)).copy(pos); // the body was put somewhere else: plant the feet again
      const moving = speed > 0.03 || Math.abs(turn) > 0.05;
      feet.forEach((f, i) => {
        f.offset =
          f.offset === undefined
            ? offsets[i]
            : f.offset + (((offsets[i] - f.offset + 1.5) % 1) - 0.5) * Math.min(1, dt * 4);
        const p = (((phase + f.offset) % 1) + 1) % 1;
        const lead = moving ? (speed * duty) / rate / 2 : 0;
        goal
          .copy(pos)
          .addScaledVector(side, f.x)
          .addScaledVector(forward, f.z + lead);
        goal.y = at(goal.x, goal.z);
        if (!f.ready || moved) {
          f.down = true;
          f.now.copy(goal);
          f.ready = true;
        }
        const stance = !moving || p < duty;
        if (stance) {
          if (!f.down) {
            f.down = true;
            f.landed = true;
            f.now.copy(goal);
          }
          f.air = 0;
          if (!moving && f.now.distanceTo(goal) > 0.12) {
            f.now.lerp(goal, Math.min(1, dt * 7));
            f.now.y = at(f.now.x, f.now.z) + 0.03;
          }
        } else {
          if (f.down) {
            f.down = false;
            f.from.copy(f.now);
          }
          const k = (p - duty) / (1 - duty),
            e = smooth(0, 1, k);
          f.now.lerpVectors(f.from, goal, e);
          f.air = Math.sin(k * Math.PI);
          f.now.y =
            Math.max(f.now.y, at(f.now.x, f.now.z)) + f.air * stepHeight * (0.6 + Math.min(1, speed / 3));
        }
      });
    },
  };
}
const ease = (o, k, to, dt, f = 6) => {
  o[k] = lerp(o[k] ?? to, to, 1 - Math.exp(-dt * f));
  return o[k];
};

// ---- animals ----
// h shoulder height, l body length, d chest depth (all in metres)
export const ANIMALS = {
  wolf: {
    h: 0.78,
    l: 0.8,
    d: 0.15,
    w: 0.7,
    neck: [0.3, 0.55],
    neckR: 0.095,
    head: 0.2,
    headR: 0.078,
    snout: 0.09,
    snoutR: 0.04,
    leg: 0.032,
    tail: 0.42,
    tailR: [0.03, 0.05],
    ear: [0.115, 0.05],
    foot: "paw",
    back: "#857b6c",
    belly: "#d3c6ae",
    legs: "#b8a385",
    fur: 0.05,
    mane: 1.5,
    flex: 0.8,
    eye: { iris: "#b98a35", white: 0.86 },
    sizes: 0.72,
  },
  tiger: {
    h: 0.92,
    l: 1.15,
    d: 0.2,
    w: 0.72,
    neck: [0.24, 0.35],
    neckR: 0.13,
    head: 0.2,
    headR: 0.115,
    snout: 0.09,
    snoutR: 0.062,
    leg: 0.052,
    tail: 0.85,
    tailR: [0.032, 0.026],
    ear: [0.055, 0.05],
    foot: "paw",
    back: "#b0682a",
    belly: "#d8c9ae",
    legs: "#bd8042",
    fur: 0.022,
    mane: 1.6,
    flex: 1,
    pattern: 1,
    mark: "#17110d",
    eye: { iris: "#b99a3a", white: 0.88 },
    sizes: 0.8,
  },
  deer: {
    h: 1.0,
    l: 0.95,
    d: 0.165,
    w: 0.62,
    neck: [0.24, 1.25],
    neckR: 0.075,
    head: 0.17,
    headR: 0.075,
    snout: 0.16,
    snoutR: 0.036,
    leg: 0.024,
    tail: 0.13,
    tailR: [0.026, 0.02],
    ear: [0.15, 0.055],
    foot: "hoof",
    back: "#7d5a3a",
    belly: "#c4b090",
    legs: "#8a6a49",
    fur: 0.018,
    mane: 1.2,
    flex: 0.45,
    eye: { iris: "#2a1a10", pupil: "bar", white: 0.8 },
    sizes: 1,
  },
  horse: {
    h: 1.55,
    l: 1.45,
    d: 0.29,
    w: 0.66,
    neck: [0.42, 1.0],
    neckR: 0.15,
    head: 0.36,
    headR: 0.125,
    snout: 0.26,
    snoutR: 0.072,
    leg: 0.042,
    tail: 0.8,
    tailR: [0.05, 0.07],
    ear: [0.13, 0.045],
    foot: "hoof",
    back: "#74472c",
    belly: "#7d5234",
    legs: "#3a261b",
    fur: 0.006,
    mane: 1,
    flex: 0.2,
    eye: { iris: "#26160d", pupil: "bar", white: 0.8 },
    sizes: 1.05,
    hair: "#17100c",
  },
  cow: {
    h: 1.4,
    l: 1.5,
    d: 0.33,
    w: 0.74,
    neck: [0.3, 0.25],
    neckR: 0.17,
    head: 0.3,
    headR: 0.13,
    snout: 0.22,
    snoutR: 0.088,
    leg: 0.05,
    tail: 0.85,
    tailR: [0.024, 0.02],
    ear: [0.15, 0.06],
    foot: "hoof",
    back: "#d8d0c2",
    belly: "#d6cbb9",
    legs: "#cfc5b5",
    fur: 0.008,
    mane: 1,
    flex: 0.12,
    pattern: 3,
    mark: "#3a2c24",
    eye: { iris: "#241710", pupil: "bar", white: 0.8 },
    sizes: 1,
  },
};
// Which foot when, as a share of one stride: left hind, left front, right hind, right front. duty = share of the stride on the ground.
export const GAITS = {
  walk: { offsets: [0, 0.75, 0.5, 0.25], duty: 0.64, bounce: 0.012 },
  trot: { offsets: [0, 0.5, 0.5, 0], duty: 0.46, bounce: 0.035 },
  pace: { offsets: [0, 0, 0.5, 0.5], duty: 0.5, bounce: 0.02 },
  gallop: { offsets: [0, 0.55, 0.9, 0.45], duty: 0.27, bounce: 0.06 },
};

export function createAnimal(kind = "wolf", { at = () => 0, seed = 1, shells = 22, ...over } = {}) {
  const S = { ...ANIMALS[kind], ...over };
  if (!S.h) throw new Error(`Unknown animal "${kind}". Use: ${Object.keys(ANIMALS).join(", ")}`);
  const { h, l, d, w } = S,
    hind = -l / 2,
    front = l / 2,
    top = h,
    paw = S.foot === "paw",
    k = S.leg,
    B = [],
    add = (name, parent, from, to, r, o = {}) =>
      B.push({ name, parent, from, to, r, color: S.back, fur: 1, melt: d * 0.45, ...o });
  const spineY = top - d * 0.72,
    tail = [[0, spineY + d * 0.25, hind - d * 0.75]];
  for (let i = 0; i < 4; i++)
    tail.push([
      0,
      tail[i][1] - S.tail * [0.13, 0.22, 0.22, 0.14][i],
      tail[i][2] - S.tail * [0.2, 0.12, 0.09, 0.14][i],
    ]);
  add(
    "hips",
    null,
    [0, spineY, hind + d * 0.2],
    [0, spineY + d * 0.02, hind + l * 0.32],
    [d * 0.84, d * 0.8],
    { squash: [w, 1, 1], comb: -1 },
  );
  add(
    "loin",
    "hips",
    [0, spineY + d * 0.02, hind + l * 0.32],
    [0, spineY - d * 0.02, front - l * 0.3],
    [d * 0.8, d * 0.98],
    { squash: [w, 1, 1], comb: -1 },
  );
  add(
    "chest",
    "loin",
    [0, spineY - d * 0.02, front - l * 0.3],
    [0, spineY - d * 0.05, front - d * 0.15],
    [d * 1.02, d * 0.86],
    { squash: [w, 1, 1], comb: -1 },
  );
  B.push({
    name: "bellyA",
    bone: "loin",
    parent: "loin",
    from: [0, spineY - d * 0.52, hind + l * 0.35],
    to: [0, spineY - d * 0.62, front - l * 0.2],
    r: [d * 0.4, d * 0.52],
    color: S.belly,
    fur: 0.9,
    melt: d * 0.4,
    squash: [w * 1.1, 1, 1],
    comb: -1,
  });
  const nb = V(0, spineY + d * 0.28, front - d * 0.1),
    ang = S.neck[1],
    nl = S.neck[0],
    ne = nb.clone().add(V(0, Math.sin(ang), Math.cos(ang)).multiplyScalar(nl)),
    nm = nb.clone().lerp(ne, 0.5);
  add("neck", "chest", nb.toArray(), nm.toArray(), [S.neckR * 1.45, S.neckR * 1.12], {
    fur: S.mane,
    comb: -1,
  });
  add("neck2", "neck", nm.toArray(), ne.toArray(), [S.neckR * 1.12, S.neckR * 0.95], {
    fur: S.mane,
    comb: -1,
  });
  const tilt = -0.32,
    hd = V(0, Math.sin(tilt), Math.cos(tilt)),
    h1 = ne.clone().addScaledVector(hd, S.head * 0.55),
    h2 = h1.clone().addScaledVector(hd, S.snout + S.head * 0.3),
    tight = S.headR * 0.55;
  add("head", "neck2", ne.toArray(), h1.toArray(), [S.headR, S.headR * 0.86], {
    fur: 0.42,
    melt: tight,
    squash: [0.94, 1, 1],
    comb: -1,
  });
  B.push({
    name: "snout",
    bone: "head",
    parent: "head",
    from: h1.toArray(),
    to: h2.toArray(),
    r: [S.snoutR * 1.35, S.snoutR],
    color: S.belly,
    fur: 0.12,
    melt: tight,
    comb: -1,
  });
  const jawA = h1.clone().add(V(0, -S.snoutR * 0.95, -S.head * 0.1));
  add(
    "jaw",
    "head",
    jawA.toArray(),
    h2
      .clone()
      .add(V(0, -S.snoutR * 0.8, -S.snoutR * 0.55))
      .toArray(),
    [S.snoutR * 0.8, S.snoutR * 0.55],
    { color: S.belly, fur: 0.12, melt: tight * 0.5, comb: -1 },
  );
  for (const s of [-1, 1])
    B.push({
      name: "cheek" + s,
      bone: "head",
      parent: "head",
      from: ne
        .clone()
        .add(V(s * S.headR * 0.42, -S.headR * 0.3, S.head * 0.12))
        .toArray(),
      to: h1
        .clone()
        .add(V(s * S.headR * 0.3, -S.headR * 0.2, 0))
        .toArray(),
      r: [S.headR * 0.62, S.headR * 0.42],
      color: S.belly,
      fur: 0.55,
      melt: tight,
      comb: -1,
    });
  for (let i = 0; i < 4; i++)
    add(
      "tail" + i,
      i ? "tail" + (i - 1) : "hips",
      tail[i],
      tail[i + 1],
      [lerp(S.tailR[0], S.tailR[1], i / 4), lerp(S.tailR[0], S.tailR[1], (i + 1) / 4) * (i === 3 ? 0.55 : 1)],
      { fur: S.hair ? 0 : 1.1, melt: 0.03, color: S.hair || S.back },
    );
  const lx = d * w * 0.62,
    feet = [],
    legs = [];
  for (const [s, tag] of [
    [1, "L"],
    [-1, "R"],
  ]) {
    const o = { side: tag, color: S.legs, melt: k * 1.6, fur: 0.45 },
      x = s * lx;
    // hind: hip, knee forward, hock back, foot
    const H = [
      [x, spineY - d * 0.1, hind + d * 0.25],
      [x * 1.08, h * 0.5, hind + d * 0.72],
      [x, h * 0.27, hind - d * 0.42],
      [x, h * (paw ? 0.055 : 0.07), hind - d * 0.2],
    ];
    add("thigh" + tag, "hips", H[0], H[1], [d * 0.62, k * 1.75], {
      ...o,
      squash: [0.62, 1, 1],
      color: S.back,
      melt: d * 0.3,
      fur: 0.8,
    });
    add("shin" + tag, "thigh" + tag, H[1], H[2], [k * 1.7, k * 0.95], o);
    add("hock" + tag, "shin" + tag, H[2], H[3], [k * 0.95, k * 0.8], { ...o, fur: 0.25 });
    const F = [
      [x * 0.92, spineY + d * 0.3, front - d * 0.75],
      [x * 1.05, spineY - d * 0.62, front - d * 0.12],
      [x, h * 0.47, front - d * 0.55],
      [x, h * 0.2, front - d * 0.45],
      [x, h * (paw ? 0.055 : 0.07), front - d * 0.45],
    ];
    add("blade" + tag, "chest", F[0], F[1], [d * 0.42, d * 0.42], {
      ...o,
      squash: [0.55, 1, 1],
      color: S.back,
      melt: d * 0.3,
      fur: 0.9,
    });
    add("arm" + tag, "blade" + tag, F[1], F[2], [d * 0.38, k * 1.35], {
      ...o,
      squash: [0.75, 1, 1],
      color: S.back,
      melt: d * 0.2,
      fur: 0.7,
    });
    add("fore" + tag, "arm" + tag, F[2], F[3], [k * 1.3, k * 0.88], o);
    add("pastern" + tag, "fore" + tag, F[3], F[4], [k * 0.9, k * 0.8], { ...o, fur: 0.25 });
    for (const [name, par, p] of [
      ["hfoot", "hock", H[3]],
      ["ffoot", "pastern", F[4]],
    ]) {
      const y = paw ? k * 0.75 : k * 0.95;
      add(
        name + tag,
        par + tag,
        p,
        [p[0], y, p[2] + (paw ? k * 1.7 : k * 0.55)],
        paw ? [k * 0.95, k * 0.78] : [k * 0.95, k * 1.02],
        {
          ...o,
          melt: paw ? k * 0.7 : k * 0.12,
          fur: paw ? 0.18 : 0,
          color: paw ? S.legs : "#1d1814",
          squash: paw ? [1.25, 1, 1] : [1, 1, 1],
        },
      );
    }
    legs.push(
      { tag, hind: true, bones: ["thigh", "shin", "hock", "hfoot"], rest: H },
      {
        tag,
        hind: false,
        bones: ["arm", "fore", "pastern", "ffoot"],
        rest: F.slice(1),
        blade: "blade" + tag,
      },
    );
    feet.push({ x, z: H[3][2] }, { x, z: F[4][2] });
  }
  const body = buildBody(B, { cell: Math.max(0.0085, h * 0.0125) }),
    b = body.bones,
    object = new THREE.Group(),
    pose = new THREE.Group();
  object.name = kind;
  object.userData.keep = true;
  object.add(pose);
  pose.add(body.root);
  const opt = { pattern: S.pattern, mark: S.mark, length: S.fur },
    base = skinned(body, hide({ ...opt, roughness: S.fur < 0.01 ? 0.68 : 0.9 }));
  pose.add(base);
  const coat = [];
  if (S.fur >= 0.01)
    for (let i = 1; i <= shells; i++) {
      const m = skinned(body, hide({ ...opt, layer: i, shells, roughness: 0.62 }));
      m.castShadow = i === Math.round(shells / 2);
      coat.push(m);
      pose.add(m);
    }
  // head parts
  const headAt = b.head.userData.rest,
    on = (o, p) => {
      o.position.copy(p).sub(headAt);
      b.head.add(o);
      return o;
    },
    dark = new THREE.MeshPhysicalMaterial({
      color: "#15100e",
      roughness: 0.38,
      clearcoat: 0.7,
      clearcoatRoughness: 0.25,
    });
  const nose = on(
    new THREE.Mesh(new THREE.SphereGeometry(S.snoutR * (paw ? 0.6 : 0.5), 18, 12), dark),
    h2
      .clone()
      .addScaledVector(hd, S.snoutR * 0.72)
      .add(V(0, S.snoutR * 0.35, 0)),
  );
  nose.scale.set(1.25, 0.8, 0.75);
  nose.castShadow = true;
  const eyes = [],
    er = S.headR * (paw ? 0.19 : 0.23),
    eyeOut = paw ? 0.55 : 1.05,
    eyeC = h1.clone().addScaledVector(hd, -S.head * (paw ? 0.02 : 0.16));
  const lid = new THREE.Color(S.back).multiplyScalar(0.35),
    ray = new THREE.Raycaster();
  object.updateMatrixWorld(true);
  const plain = new THREE.Mesh(body.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  for (const s of [-1, 1]) {
    const dirv = V(Math.sin(eyeOut) * s, 0.42, Math.cos(eyeOut)).normalize(),
      e = makeEye(er, S.eye, lid);
    ray.set(eyeC.clone().addScaledVector(dirv, 1), dirv.clone().negate());
    const hit = ray.intersectObject(plain)[0],
      p = hit ? hit.point.addScaledVector(dirv, -er * 0.42) : eyeC.clone().addScaledVector(dirv, S.headR);
    on(e, p);
    e.rotation.set(-0.12, eyeOut * s, 0, "YXZ");
    eyes.push(e);
  }
  const ears = [],
    earM = new THREE.MeshStandardMaterial({
      color: new THREE.Color(S.back).multiplyScalar(0.8),
      roughness: 0.9,
      side: THREE.DoubleSide,
    }),
    inM = new THREE.MeshStandardMaterial({ color: "#9b7364", roughness: 0.8, side: THREE.DoubleSide });
  for (const s of [-1, 1]) {
    const g = new THREE.SphereGeometry(1, 20, 14, 0, Math.PI),
      q = g.attributes.position;
    for (let i = 0; i < q.count; i++) {
      const y = q.getY(i) * 0.5 + 0.5,
        wdt = Math.sin(Math.min(1, y * 1.02 + 0.12) * Math.PI) ** 0.75 * (1 - y * 0.32);
      q.setXYZ(
        i,
        ((q.getX(i) * S.ear[1] * wdt) / Math.max(0.2, Math.sqrt(1 - q.getY(i) ** 2))) * 0.95,
        y * S.ear[0],
        -q.getZ(i) * S.ear[1] * 0.45 * wdt,
      );
    }
    g.computeVertexNormals();
    const ear = new THREE.Group(),
      outer = new THREE.Mesh(g, earM),
      inn = new THREE.Mesh(g, inM);
    inn.scale.set(0.84, 0.88, 0.7);
    inn.position.z = S.ear[1] * 0.05;
    outer.castShadow = true;
    ear.add(outer, inn);
    on(ear, ne.clone().add(V(s * S.headR * 0.6, S.headR * 0.68, paw ? S.headR * 0.12 : -S.headR * 0.1)));
    ear.userData.rest = [paw ? -0.12 : -0.25, s * (paw ? 0.35 : 0.9), -s * (paw ? 0.28 : 0.85)];
    ear.rotation.set(...ear.userData.rest);
    ears.push(ear);
  }
  if (S.hair) {
    const hm = new THREE.MeshStandardMaterial({ color: S.hair, roughness: 0.55, side: THREE.DoubleSide }),
      r = random(seed),
      strands = (bone, a, z, n, len, out) => {
        const g = [];
        for (let i = 0; i < n; i++) {
          const t = r(),
            p = a.clone().lerp(z, t).sub(bone.userData.rest),
            s = r() < 0.7 ? 1 : -1,
            L = len * (0.6 + r() * 0.5),
            w2 = 0.012 + r() * 0.012,
            v = [];
          for (let j = 0; j <= 5; j++) {
            const f = j / 5,
              x = p.x + s * out * Math.sin(f * 1.6) * (0.7 + r() * 0.1),
              y = p.y - L * f * f + 0.02,
              zz = p.z - L * 0.18 * f + (r() - 0.5) * 0.01,
              ww = w2 * (1 - f * 0.75);
            v.push(x, y, zz - ww, x, y, zz + ww);
          }
          const q = new THREE.BufferGeometry();
          q.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
          const ix = [];
          for (let j = 0; j < 5; j++) ix.push(j * 2, j * 2 + 1, j * 2 + 2, j * 2 + 1, j * 2 + 3, j * 2 + 2);
          q.setIndex(ix);
          q.computeVertexNormals();
          const m = new THREE.Mesh(q, hm);
          m.castShadow = true;
          bone.add(m);
        }
      };
    const up = V(0, S.neckR * 1.05, -S.neckR * 0.35);
    strands(b.neck, nb.clone().add(up), nm.clone().add(up), 46, 0.34, S.neckR * 1.15);
    strands(b.neck2, nm.clone().add(up), ne.clone().add(up), 46, 0.3, S.neckR * 1.05);
    for (let i = 1; i < 4; i++) strands(b["tail" + i], V(...tail[i]), V(...tail[i + 1]), 26, 0.36, 0.05);
  }

  const walk = walker({ feet, at, stepHeight: h * 0.13 }),
    blink = blinker(seed),
    rnd = random(seed + 9),
    fwd = V(0, 0, 1),
    st = {
      yaw: 0,
      time: rnd() * 9,
      gait: "walk",
      tw: 0,
      ear: [0, 0],
      lookX: 0,
      lookY: 0,
      next: 2,
      gx: 0,
      gy: 0,
    },
    tmp = V(0, 0, 0),
    pole = V(0, 0, 0),
    last = feet.map(() => V(0, 0, 0));
  const legLen = h * 0.72,
    animal = {
      object,
      bones: b,
      feet,
      coat,
      kind,
      state: st,
      gaze: null,
      chooseGait(speed) {
        const f = (speed * speed) / (9.81 * legLen);
        const g = st.gait;
        return f < (g === "walk" ? 0.55 : 0.42)
          ? "walk"
          : f < (g === "gallop" ? 1.9 : 2.5)
            ? "trot"
            : "gallop";
      }, // same rule for all sizes: speed squared over leg length
      update(dt, { speed = 0, turn = 0, gait } = {}) {
        dt = Math.min(dt, 0.05);
        st.time += dt;
        ease(st, "speed", speed, dt, 3);
        st.gait = gait || animal.chooseGait(st.speed);
        const G = GAITS[st.gait],
          sp = st.speed;
        ease(st, "duty", G.duty, dt, 4);
        ease(st, "bounce", G.bounce, dt, 4);
        ease(st, "gal", st.gait === "gallop" ? 1 : 0, dt, 3);
        ease(st, "turn", turn, dt, 5);
        const strideLen =
            legLen *
            (1.05 + 1.15 * Math.sqrt((sp * sp) / (9.81 * legLen)) * (1 + st.gal * 0.35)) *
            S.sizes ** -0.2,
          rate = Math.max(sp / strideLen, Math.abs(turn) * 0.4, 0.001); // bigger animals step slower by themselves
        st.yaw += turn * dt;
        object.rotation.y = st.yaw;
        fwd.set(Math.sin(st.yaw), 0, Math.cos(st.yaw));
        object.position.addScaledVector(fwd, sp * dt);
        walk.step(dt, {
          pos: object.position,
          forward: fwd,
          speed: sp,
          rate,
          duty: st.duty,
          offsets: G.offsets,
          turn,
        });
        const P = walk.phase * 6.283,
          x = object.position.x,
          z = object.position.z,
          gf = at(x + fwd.x * front, z + fwd.z * front),
          gh = at(x + fwd.x * hind, z + fwd.z * hind),
          amp = Math.min(1, sp / 0.6),
          beat = st.gal > 0.5 ? P : P * 2;
        object.position.y = (gf + gh) / 2 - h * 0.018 * amp;
        ease(st, "slope", -Math.atan2(gf - gh, l), dt, 6);
        const breath = Math.sin(st.time * (1.6 + sp * 1.2)) * 0.5 + 0.5;
        for (const n in b) if (!/thigh|shin|hock|foot|arm|fore|pastern/.test(n)) b[n].rotation.set(0, 0, 0);
        const lift = (a) => Math.sin(beat + a) * h * st.bounce * amp; // chest and hips rise at different times
        pose.rotation.x = st.slope + (lift(0) - lift(1.9)) / l + st.gal * Math.sin(P + 0.6) * 0.07;
        body.root.position.copy(b.hips.userData.home);
        body.root.position.y += (lift(0) + lift(1.9)) / 2;
        const bend = st.gal * S.flex * Math.sin(P + 0.9) * 0.34,
          sway = Math.sin(P) * 0.035 * amp * (1 - st.gal);
        b.hips.rotation.set(-bend * 0.35, -sway, Math.sin(P) * 0.02 * amp);
        b.loin.rotation.set(bend * 0.6, sway * 1.2 + st.turn * 0.09, 0);
        b.chest.rotation.set(-bend * 0.25, sway * 0.5 + st.turn * 0.1, 0);
        b.chest.scale.set(1 + breath * 0.02, 1 + breath * 0.012, 1);
        // gaze: eyes jump first, then the head follows
        st.next -= dt;
        if (st.next < 0) {
          st.next = 0.8 + rnd() * 3.5;
          st.gx = (rnd() - 0.5) * (sp > 1 ? 0.5 : 1.5);
          st.gy = (rnd() - 0.6) * 0.5;
          if (Math.abs(st.gx) > 0.4) blink.force();
        }
        let gx = st.gx,
          gy = st.gy;
        if (animal.gaze) {
          b.head.getWorldPosition(tmp);
          tmp.sub(animal.gaze).negate();
          gx = clamp(((Math.atan2(tmp.x, tmp.z) - st.yaw + 9.4248) % 6.2832) - 3.1416, -1.3, 1.3);
          gy = clamp(-Math.atan2(tmp.y, Math.hypot(tmp.x, tmp.z)), -0.7, 0.7);
        }
        ease(st, "lookX", gx, dt, 3.2);
        ease(st, "lookY", gy, dt, 3.2);
        const nod = Math.sin(beat - 0.7) * 0.05 * amp;
        b.neck.rotation.set(
          nod + st.lookY * 0.3 - st.slope * 0.4 + st.gal * 0.22,
          st.lookX * 0.35 + st.turn * 0.12,
          0,
        );
        b.neck2.rotation.set(-nod * 0.5 + st.lookY * 0.2, st.lookX * 0.3, 0);
        b.head.rotation.set(
          -nod * 0.6 + st.lookY * 0.4 - st.slope * 0.4 - st.gal * 0.12,
          st.lookX * 0.35,
          Math.sin(st.time * 0.7) * 0.03,
        );
        b.jaw.rotation.x = sp > 2 ? 0.16 + breath * 0.08 : 0.015;
        st.tw += (Math.sin(st.time * 1.3) * 0.25 - st.turn * 0.4 - sway * 4 - st.tw) * dt * 3;
        for (let i = 0; i < 4; i++)
          b["tail" + i].rotation.set(
            st.gal * 0.22 + Math.sin(beat - 0.8 * (i + 1)) * 0.09 * amp,
            0,
            st.tw * (0.35 + i * 0.2) + Math.sin(st.time * 1.7 - i * 0.7) * 0.05,
            "YXZ",
          ); // each piece a little later than the last
        ears.forEach((e, i) => {
          if (rnd() < dt * 0.35) st.ear[i] = (rnd() - 0.5) * 1.4;
          st.ear[i] *= 1 - dt * 2.4;
          const r = e.userData.rest;
          e.rotation.set(r[0] - st.gal * 0.5 + nod, r[1] + st.ear[i], r[2]);
        });
        const shut = blink.step(dt),
          ex = clamp(gx - st.lookX, -0.5, 0.5),
          ey = clamp(gy - st.lookY, -0.3, 0.3);
        for (const e of eyes) {
          e.userData.look.rotation.set(ey, ex, 0);
          e.userData.up.rotation.x = lerp(-0.62, 0.32, shut);
          e.userData.low.rotation.x = lerp(0.72, 0.42, shut);
        }
        object.updateMatrixWorld(true);
        legs.forEach((L, i) => {
          const f = feet[i],
            [n1, n2, n3, n4] = L.bones,
            U = b[n1 + L.tag],
            M = b[n2 + L.tag],
            N = b[n3 + L.tag],
            T = b[n4 + L.tag],
            r3 = L.rest[2],
            r4 = L.rest[3];
          f.landed && (animal.onStep?.(f.now, i, sp), (f.landed = false));
          if (L.blade) {
            const q = b[L.blade];
            tmp.copy(f.now).sub(object.position);
            const ahead = clamp((tmp.dot(fwd) - f.z) / h, -0.5, 0.5);
            q.rotation.x = -ahead * 0.62;
            q.position.copy(q.userData.home);
            q.position.y += clamp(f.air * 0.02 - 0.0, 0, 0.02) * h - (f.down ? 0 : 0.0);
            q.position.z += ahead * h * 0.05;
            q.updateWorldMatrix(false, true);
          } // the blade slides under the skin
          const off = V(0, r4[1] - 0, 0),
            ankle = f.now.clone().add(off),
            back = tmp.copy(f.now).sub(object.position).dot(fwd) - f.z,
            fold = f.air * (L.hind ? 0.9 : 1.5) + clamp(-back / h, 0, 0.5) * 0.75; // the foot peels off heel first
          const lean = Math.atan2(r3[2] - r4[2], r3[1] - r4[1]) - fold * (L.hind ? 0.55 : 0.8),
            n = Math.hypot(r3[1] - r4[1], r3[2] - r4[2]);
          ankle.y += Math.min(0.35, fold) * k * 0.6;
          const top3 = ankle.clone().addScaledVector(fwd, Math.sin(lean) * n);
          top3.y += Math.cos(lean) * n;
          pole.copy(fwd).multiplyScalar(L.hind ? 1 : -1);
          const end = reach(U, M, top3, pole);
          aim(N, ankle.add(end.sub(top3)));
          const down = f.now.clone().addScaledVector(fwd, r4[1] * 0.2);
          T.getWorldPosition(tmp);
          down.copy(tmp).addScaledVector(fwd, k * 1.6 * Math.cos(fold * 0.9));
          down.y -= r4[1] - k * 0.75 + Math.sin(fold * 0.9) * k * 1.6 * 0.6;
          aim(T, down);
        });
        return animal;
      },
      setDetail(share) {
        coat.forEach((m, i) => {
          m.visible = i < coat.length * share;
        });
      }, // 1 near, 0.4 middle, 0 far
    };
  animal.update(0.001);
  return animal;
}

// ---- people ----
export function createPerson({
  at = () => 0,
  seed = 1,
  height = 1.75,
  build = 1,
  skin = "#b98468",
  shirt = "#5d6a52",
  trousers = "#3b3f47",
  shoes = "#2b2320",
  hair = "#2a1d15",
  eyes: iris = "#5a4630",
  sleeves = true,
} = {}) {
  const B = [],
    s = height / 1.75,
    w = build,
    add = (name, parent, from, to, r, o = {}) =>
      B.push({
        name,
        parent,
        from: from.map((v) => v * s),
        to: to.map((v) => v * s),
        r: r.map((v) => v * s),
        melt: 0.045 * s,
        color: shirt,
        ...o,
        ...(o.melt ? { melt: o.melt * s } : {}),
      }),
    part = (name, bone, ...a) => {
      add(name, bone, ...a);
      B[B.length - 1].bone = bone;
    },
    face = { color: skin, melt: 0.02, fur: 1 };
  add("hips", null, [0, 0.95, 0], [0, 1.06, 0.005], [0.118 * w, 0.112 * w], {
    color: trousers,
    squash: [1.32, 1, 0.98],
  });
  add("spine", "hips", [0, 1.06, 0.005], [0, 1.22, 0.005], [0.112 * w, 0.122 * w], {
    squash: [1.22, 1, 0.92],
  });
  add("chest", "spine", [0, 1.22, 0.005], [0, 1.39, -0.005], [0.126 * w, 0.112], { squash: [1.28, 1, 0.95] });
  add("neck", "chest", [0, 1.45, -0.012], [0, 1.545, 0.008], [0.055, 0.05], { ...face, melt: 0.035 });
  add("head", "neck", [0, 1.545, 0.008], [0, 1.655, 0.005], [0.06, 0.088], {
    ...face,
    squash: [0.86, 1, 1.02],
  }); // skull, then the pieces of the face
  part("skullB", "head", [0, 1.66, -0.022], [0, 1.668, 0.02], [0.084, 0.08], {
    ...face,
    squash: [0.9, 1, 1],
  });
  part("jawM", "head", [0, 1.575, 0.03], [0, 1.553, 0.071], [0.044, 0.022], {
    ...face,
    squash: [1.12, 1, 1],
  });
  part("cheekL", "head", [0.034, 1.605, 0.052], [0.026, 1.585, 0.062], [0.025, 0.02], face);
  part("cheekR", "head", [-0.034, 1.605, 0.052], [-0.026, 1.585, 0.062], [0.025, 0.02], face);
  part("brow", "head", [-0.026, 1.651, 0.079], [0.026, 1.651, 0.079], [0.0125, 0.0125], {
    ...face,
    melt: 0.016,
  });
  part("noseB", "head", [0, 1.642, 0.086], [0, 1.604, 0.107], [0.0085, 0.0125], { ...face, melt: 0.01 });
  part("noseL", "head", [0.0095, 1.601, 0.097], [0.0085, 1.6, 0.1], [0.008, 0.007], { ...face, melt: 0.006 });
  part("noseR", "head", [-0.0095, 1.601, 0.097], [-0.0085, 1.6, 0.1], [0.008, 0.007], {
    ...face,
    melt: 0.006,
  });
  part("lipT", "head", [-0.015, 1.5785, 0.0885], [0.015, 1.5785, 0.0885], [0.0048, 0.0048], {
    melt: 0.006,
    fur: 1,
    color: new THREE.Color(skin).lerp(new THREE.Color("#8a3b38"), 0.4),
  });
  part("lipB", "head", [-0.012, 1.5695, 0.087], [0.012, 1.5695, 0.087], [0.0058, 0.0058], {
    melt: 0.006,
    fur: 1,
    color: new THREE.Color(skin).lerp(new THREE.Color("#9a4440"), 0.4),
  });
  part("chin", "head", [-0.006, 1.549, 0.077], [0.006, 1.549, 0.077], [0.0135, 0.0135], {
    ...face,
    melt: 0.018,
  });
  const feet = [];
  for (const [d, t] of [
    [1, "L"],
    [-1, "R"],
  ]) {
    const o = { side: t, melt: 0.03 };
    add("clav" + t, "chest", [d * 0.03, 1.415, -0.005], [d * 0.165, 1.41, -0.012], [0.062, 0.062], {
      ...o,
      melt: 0.06,
    });
    add("arm" + t, "clav" + t, [d * 0.182, 1.4, -0.012], [d * 0.262, 1.135, -0.018], [0.052 * w, 0.042 * w], {
      ...o,
      melt: 0.04,
    });
    add("fore" + t, "arm" + t, [d * 0.262, 1.135, -0.018], [d * 0.312, 0.9, 0.012], [0.043, 0.031], {
      ...o,
      color: sleeves ? shirt : skin,
      fur: sleeves ? 0 : 1,
    });
    add("hand" + t, "fore" + t, [d * 0.314, 0.885, 0.014], [d * 0.326, 0.815, 0.024], [0.029, 0.031], {
      ...o,
      color: skin,
      fur: 1,
      melt: 0.012,
      squash: [0.55, 1, 1.15],
    });
    for (let i = 0; i < 4; i++)
      part(
        "fin" + i + t,
        "hand" + t,
        [d * 0.327, 0.808, 0.0 + i * 0.0165],
        [d * (0.33 - 0.012), [0.742, 0.728, 0.732, 0.748][i], 0.004 + i * 0.0165],
        [0.0088, 0.0072],
        { side: t, color: skin, fur: 1, melt: 0.004 },
      );
    part("thumb" + t, "hand" + t, [d * 0.318, 0.858, 0.04], [d * 0.314, 0.795, 0.071], [0.0115, 0.0085], {
      side: t,
      color: skin,
      fur: 1,
      melt: 0.01,
    });
    add("thigh" + t, "hips", [d * 0.088, 0.93, 0], [d * 0.094, 0.5, 0.008], [0.096 * w, 0.06 * w], {
      ...o,
      color: trousers,
      melt: 0.035,
    });
    add("shin" + t, "thigh" + t, [d * 0.094, 0.5, 0.008], [d * 0.094, 0.1, -0.012], [0.06 * w, 0.044], {
      ...o,
      color: trousers,
    });
    part("calf" + t, "shin" + t, [d * 0.094, 0.4, -0.012], [d * 0.094, 0.3, -0.014], [0.055, 0.05], {
      side: t,
      color: trousers,
    });
    add("foot" + t, "shin" + t, [d * 0.094, 0.1, -0.012], [d * 0.1, 0.046, 0.1], [0.042, 0.036], {
      ...o,
      color: shoes,
      melt: 0.02,
    });
    part("heel" + t, "foot" + t, [d * 0.094, 0.045, -0.045], [d * 0.098, 0.038, 0.06], [0.04, 0.036], {
      side: t,
      color: shoes,
      melt: 0.02,
    });
    add("toe" + t, "foot" + t, [d * 0.1, 0.036, 0.095], [d * 0.103, 0.031, 0.155], [0.036, 0.028], {
      ...o,
      color: shoes,
      melt: 0.02,
      squash: [1.12, 1, 1],
    });
    feet.push({ x: d * 0.085 * s, z: 0 });
  }
  const er = 0.0122 * s,
    sockets = [-1, 1].map((d) => ({
      at: [d * 0.0315 * s, 1.631 * s],
      r: er * 1.16,
      inset: er * 0.62,
      melt: 0.005 * s,
    })),
    body = buildBody(B, { cell: 0.0056 * s, sharp: true, carve: sockets }),
    b = body.bones,
    object = new THREE.Group(),
    pose = new THREE.Group();
  object.name = "person";
  object.userData.keep = true;
  object.add(pose);
  pose.add(body.root);
  const g = body.geometry,
    P = g.attributes.aRest,
    col = g.attributes.color,
    red = new THREE.Color(skin).lerp(new THREE.Color("#a3473a"), 0.55),
    dark = new THREE.Color(skin).multiplyScalar(0.6),
    c = new THREE.Color(),
    scalp = new THREE.Color(hair).multiplyScalar(0.45),
    hairline = (x, z) =>
      z > 0.03
        ? 1.688 - Math.abs(x) * 0.35 - (z < 0.055 ? (0.055 - z) * 1.6 : 0)
        : z > -0.012
          ? 1.64 + (z > 0.012 ? 0 : 0.004)
          : 1.572; // redder nose, cheeks and ears, darker eye sockets
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i) / s,
      y = P.getY(i) / s,
      z = P.getZ(i) / s;
    if (y < 1.53) continue;
    c.fromBufferAttribute(col, i);
    const blob = (px, py, pz, r) =>
      Math.exp(-((Math.abs(x) - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2) / (r * r));
    c.lerp(red, 0.3 * blob(0, 1.605, 0.112, 0.018) + 0.2 * blob(0.042, 1.6, 0.07, 0.024));
    c.lerp(dark, 0.4 * blob(0.031, 1.631, 0.085, 0.015));
    if (y > 1.56 && y > hairline(x, z)) c.copy(scalp);
    col.setXYZ(i, c.r, c.g, c.b);
  }
  const mesh = skinned(body, hide({ skin: true, roughness: 0.62 }));
  pose.add(mesh);
  const headAt = b.head.userData.rest,
    on = (o, x, y, z) => {
      o.position.set(x * s, y * s, z * s).sub(headAt);
      b.head.add(o);
      return o;
    },
    eyes = [];
  for (const [i, d] of [
    [0, -1],
    [1, 1],
  ]) {
    const p = sockets[i].at,
      e = on(
        makeEye(er, { iris, white: 0.48 }, new THREE.Color(skin).multiplyScalar(0.86)),
        p[0] / s,
        p[1] / s,
        p[2] / s,
      );
    e.rotation.y = d * 0.1;
    eyes.push(e);
  }
  for (const d of [-1, 1]) {
    const g2 = new THREE.TorusGeometry(0.021, 0.0055, 8, 20, 4.4),
      ear = new THREE.Mesh(
        g2,
        new THREE.MeshPhysicalMaterial({
          color: red.clone().lerp(new THREE.Color(skin), 0.55),
          roughness: 0.6,
        }),
      );
    ear.scale.set(0.8 * s, 1.25 * s, s);
    ear.rotation.set(0, d * 1.25, d * -0.15 + 0.9);
    on(ear, d * 0.0745, 1.622, -0.004);
    ear.castShadow = true;
    const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.0155 * s, 12, 10), ear.material);
    lobe.scale.set(0.35, 1.3, 0.9);
    on(lobe, d * 0.0735, 1.62, 0.002);
  }
  // hair: short strips that follow the skull, dark at the root, light at the tip
  const r = random(seed),
    hv = [],
    hc = [],
    hi = [],
    hn = [],
    H1 = new THREE.Color(hair),
    center = V(0, 1.655, -0.004),
    n0 = V(0, 0, 0),
    q0 = V(0, 0, 0),
    up0 = V(0, 0, 0);
  const lift = (q, out) => {
    for (let k = 0; k < 4; k++) {
      n0.copy(q).sub(center).normalize();
      q.addScaledVector(n0, out - body.field(q.x * s, q.y * s, q.z * s) / s);
    }
    return q;
  }; // sits `out` above the skin
  for (let i = 0; i < 3400; i++) {
    const a = r() * 6.283,
      el = Math.acos(1 - r() * 1.75),
      n = V(Math.sin(el) * Math.cos(a), Math.cos(el), Math.sin(el) * Math.sin(a));
    q0.copy(center).addScaledVector(n, 0.12);
    lift(q0, 0.001);
    if (q0.y < hairline(q0.x, q0.z) + r() * 0.004) continue;
    const top = smooth(1.69, 1.73, q0.y),
      len = lerp(0.016, 0.05, top) * (0.7 + r() * 0.6),
      tone = 0.6 + r() * 0.8,
      wd = 0.0016 + r() * 0.0022,
      dirv = V(
        0.55 * top + (r() - 0.5) * 0.35,
        -1 + top * 0.75,
        top * (q0.z > 0 ? 0.55 : -0.5) - 0.12 + (r() - 0.5) * 0.3,
      ).normalize(),
      sideV = V(0, 0, 0).crossVectors(n, dirv).normalize(),
      o = hv.length / 3,
      rise = 0.0025 + r() * 0.007 * (0.4 + top);
    for (let j = 0; j <= 4; j++) {
      const f = j / 4,
        q = lift(up0.copy(q0).addScaledVector(dirv, len * f), 0.0012 + rise * Math.sin(f * 2.5));
      for (const e of [-1, 1]) {
        const w2 = wd * e * (1 - f * 0.85);
        hv.push((q.x + sideV.x * w2) * s, (q.y + sideV.y * w2) * s, (q.z + sideV.z * w2) * s);
        hn.push(n0.x + sideV.x * e * 0.6, n0.y + sideV.y * e * 0.6, n0.z + sideV.z * e * 0.6);
        const k = tone * (0.55 + f * 0.8);
        hc.push(H1.r * k, H1.g * k, H1.b * k);
      }
      if (j < 4)
        hi.push(o + j * 2, o + j * 2 + 1, o + j * 2 + 2, o + j * 2 + 1, o + j * 2 + 3, o + j * 2 + 2);
    }
  }
  for (const d of [-1, 1])
    for (let i = 0; i < 46; i++) {
      const f = r(),
        x = d * lerp(0.013, 0.047, f),
        y = 1.6535 + Math.sin(f * 2.4) * 0.0045 + (r() - 0.5) * 0.004,
        z = body.front(x * s, y * s, 0.3) / s + 0.0008,
        o = hv.length / 3;
      hv.push(
        x * s,
        y * s,
        z * s,
        (x + d * 0.001) * s,
        (y - 0.0016) * s,
        z * s,
        (x + d * 0.0075) * s,
        (y + 0.0022) * s,
        (z - 0.0008) * s,
      );
      for (let j = 0; j < 3; j++) {
        hn.push(0, 0.3, 1);
        hc.push(H1.r, H1.g, H1.b);
      }
      hi.push(o, o + 1, o + 2);
    }
  const hg = new THREE.BufferGeometry();
  hg.setAttribute("position", new THREE.Float32BufferAttribute(hv, 3));
  hg.setAttribute("normal", new THREE.Float32BufferAttribute(hn, 3));
  hg.setAttribute("color", new THREE.Float32BufferAttribute(hc, 3));
  hg.setIndex(hi);
  hg.normalizeNormals();
  hg.translate(-headAt.x, -headAt.y, -headAt.z);
  const locks = new THREE.Mesh(
    hg,
    new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.62,
      specularIntensity: 0.35,
      envMapIntensity: 0.6,
    }),
  );
  locks.castShadow = true;
  b.head.add(locks);

  const walk = walker({ feet, at, stepHeight: 0.09 * s }),
    blink = blinker(seed + 3),
    rnd = random(seed + 5),
    st = { yaw: 0, time: rnd() * 9, next: 1, gx: 0, gy: 0, lookX: 0, lookY: 0 },
    fwd = V(0, 0, 1),
    tmp = V(0, 0, 0),
    pole = V(0, 0, 0),
    leg = 0.88 * s;
  const person = {
    object,
    bones: b,
    feet,
    state: st,
    gaze: null,
    talking: 0,
    mood: 0,
    update(dt, { speed = 0, turn = 0 } = {}) {
      dt = Math.min(dt, 0.05);
      st.time += dt;
      ease(st, "speed", speed, dt, 5);
      ease(st, "run", speed > 2.3 * Math.sqrt(s) ? 1 : 0, dt, 5);
      ease(st, "turn", turn, dt, 5);
      const sp = st.speed,
        run = st.run,
        stride = (lerp(1.28 + 0.12 * sp, 1.1 + 0.36 * sp, run) * leg) / 0.88,
        rate = Math.max(sp / stride, Math.abs(turn) * 0.35, 0.001),
        duty = lerp(0.61, 0.36, run);
      st.yaw += turn * dt;
      object.rotation.y = st.yaw;
      fwd.set(Math.sin(st.yaw), 0, Math.cos(st.yaw));
      object.position.addScaledVector(fwd, sp * dt);
      walk.step(dt, { pos: object.position, forward: fwd, speed: sp, rate, duty, offsets: [0, 0.5], turn });
      const A = walk.phase * 6.283,
        amp = Math.min(1, sp / 0.7),
        low = Math.min(at(object.position.x, object.position.z), feet[0].now.y + 0.12, feet[1].now.y + 0.12),
        breath = Math.sin(st.time * lerp(1.5, 3.4, run));
      ease(st, "ground", low, dt, 12);
      object.position.y = st.ground;
      const idle = 1 - amp,
        shift = Math.sin(st.time * 0.42) * idle;
      for (const n in b) if (!/thigh|shin|foot|toe/.test(n)) b[n].rotation.set(0, 0, 0);
      const bob = Math.cos(A * 2 + 0.5) * lerp(0.02, 0.038, run) * amp;
      b.hips.position.copy(b.hips.userData.home);
      b.hips.position.y += (-0.018 - run * 0.045 - amp * 0.012 - bob - Math.abs(shift) * 0.006) * s;
      b.hips.position.x += (Math.sin(A + 0.55) * 0.02 * amp + shift * 0.028) * s; // weight goes over the standing foot
      b.hips.rotation.set(
        0.03 + run * 0.1,
        Math.cos(A) * -0.1 * amp,
        Math.sin(A + 0.5) * 0.045 * amp + shift * 0.045,
      );
      b.spine.rotation.set(
        0.02 + run * 0.09,
        Math.cos(A) * 0.08 * amp,
        -Math.sin(A + 0.5) * 0.03 * amp - shift * 0.05,
      );
      b.chest.rotation.set(
        run * 0.05 + breath * 0.008,
        Math.cos(A) * 0.12 * amp + st.turn * 0.06,
        -shift * 0.012,
      );
      b.chest.scale.setScalar(1 + breath * 0.006);
      for (const [d, t] of [
        [1, "L"],
        [-1, "R"],
      ]) {
        const q = Math.cos(A + (d > 0 ? 0 : Math.PI)) * amp,
          sw = q * lerp(0.42, 0.75, run);
        b["clav" + t].rotation.z = d * (breath * 0.012 + 0.01);
        b["arm" + t].rotation.set(sw + 0.04 + Math.sin(st.time * 0.6 + d) * 0.015, 0, -d * 0.12, "ZXY");
        b["fore" + t].rotation.set(-lerp(0.22, 1.35, run) - Math.max(0, -q) * lerp(0.3, 0.35, run), 0, 0);
        b["hand" + t].rotation.set(-0.05 + Math.sin(A * 1 + d) * 0.06 * amp, 0, d * 0.05);
      }
      st.next -= dt;
      if (st.next < 0) {
        st.next = 0.5 + rnd() * 2.8;
        st.gx = (rnd() - 0.5) * 0.9;
        st.gy = (rnd() - 0.45) * 0.3;
        if (Math.abs(st.gx) > 0.25) blink.force();
      }
      let gx = st.gx,
        gy = st.gy;
      if (person.gaze) {
        b.head.getWorldPosition(tmp);
        tmp.sub(person.gaze).negate();
        gx =
          clamp(((Math.atan2(tmp.x, tmp.z) - st.yaw + 9.4248) % 6.2832) - 3.1416, -1.2, 1.2) +
          (rnd() - 0.5) * 0.01;
        gy = clamp(-Math.atan2(tmp.y - 0.06, Math.hypot(tmp.x, tmp.z)), -0.6, 0.6);
      }
      ease(st, "lookX", gx * 0.8, dt, 5);
      ease(st, "lookY", gy * 0.8, dt, 5);
      b.neck.rotation.set(st.lookY * 0.4 - run * 0.1, st.lookX * 0.4, 0);
      b.head.rotation.set(
        st.lookY * 0.6 - run * 0.08 - 0.03,
        st.lookX * 0.6 - Math.cos(A) * 0.05 * amp,
        -shift * 0.02 + Math.sin(st.time * 0.5) * 0.012,
      );
      const shut = blink.step(dt),
        ex = clamp(gx - st.lookX, -0.45, 0.45),
        ey = clamp(gy - st.lookY, -0.3, 0.3);
      for (const e of eyes) {
        e.userData.look.rotation.set(ey, ex, 0);
        e.userData.up.rotation.x = lerp(-0.42 + ey * 0.5, 0.36, shut);
        e.userData.low.rotation.x = lerp(0.5, 0.36, shut);
      }
      object.updateMatrixWorld(true);
      feet.forEach((f, i) => {
        const t = "LR"[i];
        if (f.landed) {
          person.onStep?.(f.now, i, sp);
          f.landed = false;
        }
        const back = tmp.copy(f.now).sub(object.position).dot(fwd),
          peel =
            clamp(-back / leg - 0.12, 0, 0.5) * 1.7 * (f.down ? 1 : 1) +
            f.air * lerp(0.35, 0.7, run) * (back < 0 ? 1 : 0.1),
          heel = clamp(back / leg - 0.12, 0, 0.4) * 1.1 * amp,
          pitch = peel - heel;
        const ankle = f.now.clone();
        ankle.y += (0.1 + Math.sin(Math.max(0, pitch)) * 0.13) * s;
        ankle.addScaledVector(fwd, Math.max(0, pitch) * 0.035 * s);
        pole
          .copy(fwd)
          .multiplyScalar(1)
          .addScaledVector(tmp.set(fwd.z, 0, -fwd.x), i ? -0.12 : 0.12);
        reach(b["thigh" + t], b["shin" + t], ankle, pole);
        const F = b["foot" + t];
        F.getWorldPosition(tmp);
        const toe = tmp.clone().addScaledVector(fwd, Math.cos(pitch + 0.447) * 0.124 * s);
        toe.y -= Math.sin(pitch + 0.447) * 0.124 * s;
        aim(F, toe);
        b["toe" + t].rotation.set(-Math.max(0, pitch) * (f.down ? 0.95 : 0.3), 0, 0);
      });
      return person;
    },
  };
  person.update(0.001);
  return person;
}
