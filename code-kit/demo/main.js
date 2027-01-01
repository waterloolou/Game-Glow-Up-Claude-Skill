// The same little game twice: plain shapes first, then upgraded. Movement and layout come from one place, so only the look differs.
import * as THREE from "three";
import * as kit from "../kit/index.js";

const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);
const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.05, 900),
  q = new URLSearchParams(location.search);
const house = { x: -9, z: 13 },
  clear = (x, z, r) => Math.hypot(x - house.x, z - house.z) > r;

// ---- before: what a first version usually looks like ----
function village(root) {
  const add = (g, color, name, x, y, z, ry = 0) => {
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color }));
      m.name = name;
      m.position.set(x, y, z);
      m.rotation.y = ry;
      root.add(m);
      return m;
    },
    H = new THREE.Group();
  H.position.set(house.x, 0, house.z);
  H.rotation.y = 2.5;
  root.add(H);
  const h = (...a) => H.add(add(...a));
  h(new THREE.BoxGeometry(7, 3, 5), "#d9cfb8", "house wall", 0, 1.5, 0);
  h(new THREE.BoxGeometry(7.1, 0.7, 5.1), "#8d877c", "stone base", 0, 0.3, 0);
  for (const s of [-1, 1]) {
    const r = add(new THREE.BoxGeometry(8, 0.16, 3.7), "#a0503a", "roof", 0, 4.05, s * 1.45);
    r.rotation.x = s * 0.72;
    H.add(r);
  }
  const gable = new THREE.CylinderGeometry(2.5, 2.5, 6.9, 3, 1);
  gable.rotateZ(Math.PI / 2);
  gable.rotateX(Math.PI / 2 + Math.PI);
  gable.scale(1, 0.62, 1);
  h(gable, "#d9cfb8", "wall gable", 0, 3.72, 0);
  h(new THREE.BoxGeometry(1.1, 2.1, 0.12), "#6d4a2c", "door", -1.6, 1.05, 2.52);
  for (const x of [0.6, 2.4]) {
    const w = add(new THREE.BoxGeometry(1, 1, 0.08), "#ffd98a", "window", x, 1.75, 2.52);
    w.material = new THREE.MeshStandardMaterial({
      color: "#2a2418",
      emissive: "#ffb45a",
      emissiveIntensity: 1.4,
    });
    H.add(w);
    for (const [bw, bh, bx, by] of [
      [1.16, 0.09, 0, 0.54],
      [1.16, 0.09, 0, -0.54],
      [0.09, 1.1, -0.54, 0],
      [0.09, 1.1, 0.54, 0],
      [0.05, 1, 0, 0],
      [1, 0.05, 0, 0],
    ])
      h(new THREE.BoxGeometry(bw, bh, 0.12), "#7a5a3a", "wood frame", x + bx, 1.75 + by, 2.55);
  }
  h(new THREE.BoxGeometry(0.8, 1.8, 0.8), "#a35a45", "brick chimney", 2, 5.1, -0.5);
  for (const [x, z, s, r] of [
    [-4.2, 8.4, 0.9, 0.3],
    [-3.2, 8.9, 0.75, 0.8],
    [-3.9, 8.45, 0.6, 0.1],
  ])
    add(new THREE.BoxGeometry(s, s, s), "#a87c4a", "crate", x, s / 2 + (s === 0.6 ? 0.9 : 0), z, r);
  add(new THREE.CylinderGeometry(0.34, 0.34, 0.95, 16), "#8a5a34", "wood barrel", -5.6, 0.47, 8.2);
  for (let i = 0; i < 9; i++) {
    add(
      new THREE.BoxGeometry(0.13, 1.15, 0.13),
      "#8f6b45",
      "fence post",
      3.4 + i * 1.7,
      0.55,
      9 + Math.sin(i) * 0.15,
    );
    if (i < 8)
      for (const y of [0.45, 0.88])
        add(new THREE.BoxGeometry(1.75, 0.1, 0.045), "#9b7750", "fence rail", 4.25 + i * 1.7, y, 9.02);
  }
}
const land = kit.createTerrain({ seed: 7, height: 34, flat: 30 }),
  trees = kit.scatter({
    count: 95,
    area: 130,
    seed: 5,
    cluster: 22,
    gap: 0.42,
    spacing: 3.4,
    allow: (x, z) => clear(x, z, 9) && Math.hypot(x, z - 2) > 12 && land.slope(x, z) < 0.55,
  });
const plain = new THREE.Scene();
plain.background = new THREE.Color("#8ecbff");
{
  plain.add(new THREE.HemisphereLight("#fff", "#999", 2.4));
  const s = new THREE.DirectionalLight("#fff", 1.4);
  s.position.set(5, 10, -4);
  plain.add(s);
  village(plain);
  const g = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400),
    new THREE.MeshLambertMaterial({ color: "#55b043" }),
  );
  g.rotation.x = -Math.PI / 2;
  plain.add(g);
  for (const t of trees) {
    const c = new THREE.Mesh(
        new THREE.ConeGeometry(1.7 * t.size, 6 * t.size, 7),
        new THREE.MeshLambertMaterial({ color: "#2f8f3a" }),
      ),
      k = new THREE.Mesh(
        new THREE.CylinderGeometry(0.25, 0.25, 2),
        new THREE.MeshLambertMaterial({ color: "#7a4f2a" }),
      );
    c.position.set(t.x, 1.8 + 3 * t.size, t.z);
    k.position.set(t.x, 1, t.z);
    plain.add(c, k);
  }
}
const capsule = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.28, 1.15),
    new THREE.MeshLambertMaterial({ color: "#3f6fd8" }),
  ),
  dog = new THREE.Group();
dog.add(
  new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.32, 0.9), new THREE.MeshLambertMaterial({ color: "#777" })),
);
for (const [x, z] of [
  [-0.1, -0.35],
  [0.1, -0.35],
  [-0.1, 0.35],
  [0.1, 0.35],
]) {
  const l = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), dog.children[0].material);
  l.position.set(x, -0.38, z);
  dog.add(l);
}
{
  const h = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.35), dog.children[0].material);
  h.position.set(0, 0.25, 0.55);
  dog.add(h);
}
plain.add(capsule, dog);

// ---- after ----
const scene = new THREE.Scene(),
  stage = kit.createStage({
    renderer,
    scene,
    camera,
    style: q.get("style") || "realistic",
    hour: +(q.get("hour") || 16.2),
    clouds: 0.5,
    sunAngle: -0.75,
    quality: q.get("quality") || "high",
  });
scene.add(land.mesh);
village(scene);
const change = kit.upgrade(scene, { look: stage.look });
const flat = stage.look.flat;
scene.add(
  kit.createForest({
    spots: trees.filter((_, i) => i % 3),
    at: land.at,
    kind: "broadleaf",
    height: 8.5,
    look: stage.look,
  }),
  kit.createForest({
    spots: trees.filter((_, i) => i % 3 === 0),
    at: land.at,
    kind: "conifer",
    height: 12,
    look: stage.look,
    seed: 9,
  }),
);
const grass = kit.createGrass({
  count: 70000,
  area: 60,
  at: land.at,
  allow: (x, z) => clear(x, z, 5) && land.slope(x, z) < 0.7,
});
scene.add(grass);
scene.add(
  kit.createRocks({
    spots: kit.scatter({
      count: 60,
      area: 90,
      seed: 12,
      cluster: 16,
      gap: 0.5,
      allow: (x, z) => clear(x, z, 6) && Math.hypot(x, z - 3) > 4,
    }),
    at: land.at,
    look: stage.look,
  }),
);
const glow = new THREE.PointLight("#ffb060", 14, 9, 2);
glow.position.set(house.x + 1.5, 1.8, house.z - 3.4);
scene.add(glow);
const wolf = kit.createAnimal(q.get("animal") || "wolf", { at: land.at }),
  hero = kit.createPerson({ at: land.at });
scene.add(wolf.object, hero.object);
wolf.object.position.set(1.7, 0, -1.2);
hero.object.position.set(0, 0, 0);
hero.gaze = null;
const feel = kit.createFeel({ scene, stage }),
  sound = kit.createSound();
hero.onStep = (p, _, v) => {
  sound.step("grass", Math.min(1.2, v));
  if (v > 2.5) feel.puff(p, "dust", 0.3);
};
wolf.onStep = () => sound.step("grass", 0.25);
const meter = kit.createMeter({ renderer, stage, auto: !q.has("still") });
kit.createPanel(stage);
let sky = null,
  view = q.get("view") || "game",
  after = !q.has("before"),
  t = 0;
const speed = +(q.get("speed") ?? 1.35);
const setWeather = (k) => {
  sky?.stop();
  sky = k ? kit.createWeather({ scene, stage, kind: k }) : null;
  if (sound.on) sound.ambience(k === "rain" ? "rain" : "forest");
};
if (q.get("weather")) setWeather(q.get("weather"));
const eye = new THREE.Vector3(),
  look = new THREE.Vector3();
function shot() {
  const w = wolf.object.position,
    h = hero.object.position,
    d = (o, y, a, r, up) => {
      eye.set(o.x + Math.sin(a) * r, o.y + up, o.z + Math.cos(a) * r);
      look.set(o.x, o.y + y, o.z);
    };
  const wy = wolf.object.rotation.y,
    hy = hero.object.rotation.y;
  if (view === "wolf") d(w, 0.62, wy + 0.85, 2.7, 0.9);
  else if (view === "side") d(w, 0.5, wy + 1.57, 3, 0.7);
  else if (view === "person") d(h, 0.95, hy + 0.55, 3.6, 1.35);
  else if (view === "face") d(h, 1.6, hy + 0.35, 0.95, 1.63);
  else if (view === "head") {
    wolf.bones.head.getWorldPosition(look);
    eye.copy(look).add(new THREE.Vector3(Math.sin(wy + 0.6) * 0.95, 0.12, Math.cos(wy + 0.6) * 0.95));
  } else {
    eye.set(h.x + 3.4, h.y + 1.9, h.z - 7.2);
    look.set(h.x - 1.4, h.y + 1.5, h.z + 4);
    eye.y = Math.max(eye.y, land.at(eye.x, eye.z) + 0.8);
  }
  camera.position.copy(eye);
  camera.lookAt(look);
}
const path = (s) => 0.22 * Math.sin(s * 0.35);
export function frame(dt) {
  t += dt;
  kit.wind.time.value = t;
  const v = feel.update(dt);
  hero.update(v, { speed, turn: path(t) });
  wolf.update(v, { speed: speed * 1.02, turn: path(t) });
  sky?.update(v, camera);
  shot();
  capsule.position.copy(hero.object.position);
  capsule.position.y = 0.87;
  dog.position.copy(wolf.object.position);
  dog.position.y = 0.63;
  dog.rotation.y = wolf.object.rotation.y;
  if (after) {
    feel.shakeCamera(camera);
    stage.render(v, hero.object.position);
    feel.restoreCamera(camera);
  } else {
    renderer.setRenderTarget(null);
    renderer.render(plain, camera);
  }
  meter.tick();
}
Object.assign(window, {
  THREE,
  kit,
  stage,
  scene,
  wolf,
  hero,
  feel,
  sound,
  camera,
  renderer,
  frame,
  change,
  land,
  setView: (v) => {
    view = v;
  },
  setAfter: (v) => {
    after = v;
  },
});

const $ = (id) => document.getElementById(id);
Object.keys(kit.STYLES).forEach((s) => $("style").append(new Option(s, s)));
$("style").value = stage.look.name;
$("hour").value = String(stage.hour);
$("view").value = view;
$("swap").onclick = () => {
  after = !after;
  sound.click(after);
};
$("style").onchange = (e) => stage.setStyle(e.target.value);
$("hour").onchange = (e) => {
  stage.hour = +e.target.value;
};
$("weather").onchange = (e) => setWeather(e.target.value);
$("view").onchange = (e) => {
  view = e.target.value;
};
$("hit").onclick = () => {
  feel.hit(hero.object.position.clone().add(new THREE.Vector3(0.6, 1, -0.6)), {
    power: 0.8,
    surface: "metal",
    direction: new THREE.Vector3(0, 0, 1),
  });
  sound.hit(0.8, "metal");
};
$("sound").onclick = () => {
  sound.start();
  sound.ambience(sky?.kind === "rain" ? "rain" : "forest");
};
addEventListener("resize", () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});
let last = performance.now();
if (!q.has("still"))
  renderer.setAnimationLoop(() => {
    const n = performance.now(),
      dt = Math.min(0.05, (n - last) / 1000);
    last = n;
    frame(dt);
  });
window.ready = true;
