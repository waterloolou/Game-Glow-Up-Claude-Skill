// Nine materials fall. Nothing here says how they bounce or sound: only what they are made of.
import * as THREE from "three";
import * as kit from "../kit/index.js";
const $ = (id) => document.getElementById(id),
  renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(),
  S = 7.4,
  camera = new THREE.OrthographicCamera(-S, S, S, -S, 0.1, 80);
camera.position.set(-9, 8, 13);
camera.lookAt(0, 1.5, 0);
const home = camera.position.clone();
const stage = kit.createStage({
    renderer,
    scene,
    camera,
    style: "storybook",
    hour: 16,
    quality: "medium",
    shadowArea: 12,
  }),
  feel = kit.createFeel({ scene, stage }),
  sound = kit.createSound(),
  art = kit.createPixelArt({ renderer, scene, camera, stage, lines: 200 });
const mat = (c, o) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.65, ...o }),
  add = (g, m, x, y, z, to = scene) => {
    const b = new THREE.Mesh(g, m);
    b.position.set(x, y, z);
    b.castShadow = b.receiveShadow = true;
    to.add(b);
    return b;
  };
add(new THREE.BoxGeometry(300, 1, 300), mat("#8f9a6a"), 0, -0.5, 0);
const world = kit.createMatter({ scene, feel, sound }),
  B = (s) => new THREE.BoxGeometry(s, s, s),
  ball = new THREE.SphereGeometry(0.42, 40, 24);
const things = [
  ["rubber", ball, "#d8452e"],
  ["wood", B(0.75), "#a8743f"],
  ["metal", ball, "#c9ccd2", { metalness: 1, roughness: 0.25 }],
  [
    "glass",
    new THREE.CylinderGeometry(0.28, 0.28, 0.8, 32),
    "#bfe3e8",
    { transparent: true, opacity: 0.5, roughness: 0.05 },
  ],
  ["stone", new THREE.DodecahedronGeometry(0.55), "#8b8780"],
  ["mud", new THREE.SphereGeometry(0.45, 24, 16), "#5d4630"],
  ["cloth", new THREE.BoxGeometry(0.9, 0.12, 0.9), "#6c7fb5"],
  ["leaf", new THREE.BoxGeometry(0.5, 0.03, 0.3), "#7fae3c"],
  ["paper", new THREE.BoxGeometry(0.55, 0.02, 0.7), "#f3efe4"],
].map(([m, g, c, o], i) => ({ m, mesh: add(g, mat(c, o), -5.6 + i * 1.4, 4.6, 2.2) }));
const starts = things.map((t) => t.mesh.position.clone());
let live = [];
const dropAll = () => {
  live.forEach((l) => l.stop());
  live = things.map(({ m, mesh }, i) => {
    mesh.position.copy(starts[i]);
    mesh.quaternion.identity();
    mesh.scale.set(1, 1, 1);
    return world.drop(mesh, m);
  });
};
const post = add(new THREE.BoxGeometry(0.14, 4.6, 0.14), mat("#5a4636"), -4.6, 2.3, -1.4);
add(new THREE.BoxGeometry(1.5, 0.12, 0.12), post.material, -3.95, 4.5, -1.4);
const lamp = new THREE.Group();
lamp.position.set(-3.3, 4.45, -1.4);
scene.add(lamp);
add(new THREE.CylinderGeometry(0.02, 0.02, 1.2), mat("#333"), 0, -0.6, 0, lamp);
add(new THREE.ConeGeometry(0.42, 0.45, 24), mat("#c8502e"), 0, -1.3, 0, lamp);
const swinging = world.loose(lamp, { stiff: 4.5, die: 0.5, amount: 0.8 });
// a fox that is only a body, a head and a tail, so the movement has to do the work
const fox = new THREE.Group();
fox.position.set(3.6, 0, -1.2);
scene.add(fox);
const fur = mat("#cf7433"),
  body = add(new THREE.CapsuleGeometry(0.34, 0.9, 8, 20), fur, 0, 0.75, 0, fox);
body.rotation.x = Math.PI / 2;
for (const [x, z] of [
  [-0.2, 0.45],
  [0.2, 0.45],
  [-0.2, -0.45],
  [0.2, -0.45],
])
  add(new THREE.CapsuleGeometry(0.08, 0.45, 4, 10), fur, x, 0.3, z, fox);
const head = new THREE.Group();
head.position.set(0, 1.1, 0.7);
fox.add(head);
add(new THREE.SphereGeometry(0.3, 24, 16), fur, 0, 0.05, 0.1, head);
add(new THREE.ConeGeometry(0.13, 0.35, 16), mat("#f2e6d8"), 0, 0, 0.45, head).rotation.x = Math.PI / 2;
for (const x of [-0.17, 0.17]) {
  add(new THREE.ConeGeometry(0.1, 0.25, 4), fur, x, 0.38, 0.05, head);
}
const eyes = [-0.12, 0.12].map((x) =>
  add(new THREE.SphereGeometry(0.05, 12, 8), mat("#14100c", { roughness: 0.1 }), x, 0.12, 0.37, head),
);
const bones = [];
for (let i = 0, p = fox; i < 7; i++) {
  const b = new THREE.Group();
  b.position.set(0, i ? 0 : 0.9, i ? -0.2 : -0.72);
  p.add(b);
  add(
    new THREE.SphereGeometry(0.11 + Math.sin(((i + 1) / 8) * Math.PI) * 0.11, 16, 10),
    i > 5 ? mat("#f2e6d8") : fur,
    0,
    0,
    -0.1,
    b,
  );
  bones.push(b);
  p = b;
}
const tail = kit.createTail(bones, { loose: 0.7 }),
  look = kit.createLook();
const arm = new THREE.Group(),
  fore = new THREE.Group(),
  sword = new THREE.Group(),
  torso = add(new THREE.CapsuleGeometry(0.3, 0.8, 8, 20), mat("#3f6b8f"), 0.2, 1.2, -2.2);
torso.add(arm);
arm.position.set(0.3, 0.35, 0);
add(new THREE.CapsuleGeometry(0.09, 0.5, 6, 12), mat("#e0b48c"), 0, 0, 0.3, arm).rotation.x = Math.PI / 2;
arm.add(fore);
fore.position.z = 0.6;
fore.add(sword);
add(
  new THREE.BoxGeometry(0.05, 0.12, 1.3),
  mat("#d8dce2", { metalness: 1, roughness: 0.3 }),
  0,
  0,
  0.65,
  sword,
);
const swing = kit.createSwing({ wind: 0.2, strike: 0.09, recover: 0.45, heavy: 0.7 });
const plan = {
    name: "cart",
    size: [24, 60, 32],
    parts: [
      {
        name: "body",
        from: [2, 0.04, 6.03],
        to: [22, 59.96, 31.96],
        outline: [
          [14.1, 31.96],
          [27.9, 31.96],
          [30, 17],
          [59.9, 17],
          [59.96, 6.1],
          [0.1, 6.03],
          [0.04, 13.9],
          [8, 17],
        ],
        color: "#e0a92e",
      },
      {
        name: "front wheel",
        on: "body",
        mirror: true,
        shape: "cylinder",
        axis: "x",
        from: [0, 5, 0],
        to: [4, 17, 12],
        color: "#2b2b2b",
      },
      {
        name: "back wheel",
        on: "body",
        mirror: true,
        shape: "cylinder",
        axis: "x",
        from: [0, 42, 0],
        to: [4, 54, 12],
        color: "#2b2b2b",
      },
    ],
  },
  truck = kit.buildParts(plan);
truck.object.scale.setScalar(3.4);
truck.object.position.set(-0.9, 0, -3.6);
truck.object.rotation.y = -1.9;
scene.add(truck.object);
const apart = kit.takeApart(
  ["front wheel", "front wheel right", "back wheel", "back wheel right"].map((n) => ({
    object: truck.part[n],
    way: new THREE.Vector3(n.endsWith("right") ? 0.16 : -0.16, 0, 0),
    turn: n.endsWith("right") ? -1 : 1,
  })),
);
let pixel = new URLSearchParams(location.search).has("pixel"),
  t = 0,
  heading = 0,
  last = performance.now();
const resize = () => {
  const a = innerWidth / innerHeight,
    k = Math.max(1, 1.15 / a);
  camera.left = -S * a * 0.55 * k;
  camera.right = S * a * 0.55 * k;
  camera.top = S * 0.55 * k;
  camera.bottom = -S * 0.55 * k;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
};
addEventListener("resize", resize);
resize();
$("drop").onclick = dropAll;
$("swing").onclick = () => {
  swing.start();
  sound.whoosh(0.5);
};
$("sound").onclick = () => sound.start();
$("pixel").onclick = () => {
  pixel = !pixel;
  $("pixel").setAttribute("aria-pressed", pixel);
};
$("open").oninput = (e) => apart(+e.target.value);
export function frame(dt) {
  t += dt;
  world.update(dt);
  const v = feel.update(dt),
    want = Math.sin(t * 0.7) > 0 ? 0.7 : -0.5;
  heading += (want - heading) * Math.min(1, dt * 2.5);
  fox.rotation.y = heading;
  tail.update(dt, heading, Math.sin(t * 5) * 0.25);
  look.at(Math.sin(t * 0.45) > 0 ? 0.8 : -0.8);
  const l = look.update(dt);
  head.rotation.set(l.dip, l.head + l.chest, 0);
  eyes.forEach((e) => (e.scale.y = 1 - l.blink * 0.9));
  const s = swing.update(dt);
  torso.rotation.y = -s.body;
  arm.rotation.y = -s.arm;
  sword.rotation.y = -s.weapon;
  if (s.hit) world.knock(new THREE.Vector3(0.9, 0.9, -1), 0.5, "wood");
  camera.position.x = home.x + Math.sin(t * 0.25) * 0.5;
  if (pixel) art.render();
  else {
    feel.shakeCamera(camera);
    stage.render(v);
    feel.restoreCamera(camera);
  }
}
if (!new URLSearchParams(location.search).has("test")) {
  dropAll();
  renderer.setAnimationLoop((now) => {
    frame(Math.min(0.05, (now - last) / 1000));
    last = now;
  });
}
window.T = {
  THREE,
  kit,
  world,
  things,
  swinging,
  tail,
  truck,
  frame,
  dropAll,
  swing,
  apart,
  renderer,
  art,
  camera,
  set pixel(v) {
    pixel = v;
  },
};
