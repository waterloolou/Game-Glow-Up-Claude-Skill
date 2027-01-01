// Try any move or the whole combo: one frame at a time, in any color, on your own character.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as kit from "../kit/index.js";
const $ = (i) => document.getElementById(i),
  view = $("view"),
  renderer = new THREE.WebGLRenderer({ antialias: false });
view.append(renderer.domElement);
const scene = new THREE.Scene(),
  camera = new THREE.PerspectiveCamera(42, 1, 0.1, 300),
  orbit = new OrbitControls(camera, renderer.domElement);
const stage = kit.createStage({
  renderer,
  scene,
  camera,
  style: { base: "cartoon", bloom: 0.24, bloomFrom: 1, outline: 0, bands: 0, ao: 0, vignette: 0.2 },
  hour: 12,
  quality: "medium",
  shadowArea: 10,
});
stage.sky.visible = false;
scene.fog = null;
const backdrop = kit.studio(scene),
  feel = kit.createFeel({ scene, stage }),
  sound = kit.createSound(),
  world = kit.createMatter({ scene, feel, sound }),
  combat = kit.createCombat({ scene, world, sound });
const grid = new THREE.GridHelper(24, 24, "#60616b", "#3c3d45");
grid.material.transparent = true;
grid.material.opacity = 0.35;
grid.position.z = 4;
scene.add(grid);
const foe = new THREE.Group();
foe.position.set(0, 0, 4);
const post = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.28, 1, 8, 20),
  new THREE.MeshStandardMaterial({ color: "#8d8878" }),
);
post.position.y = 0.78;
foe.add(post);
scene.add(foe);
world.loose(foe, { stiff: 11, die: 2.2, amount: 0.4 });
let hero,
  ink,
  act,
  show,
  cast,
  T = 0,
  L = 1,
  speed = 1,
  playing = true,
  loop = true,
  colors = "dusk",
  name = "combo",
  phase = "",
  cam = "lock",
  yaw = 0,
  size = 1;
const spot = new THREE.Vector3(),
  setHero = (m) => {
    if (hero) {
      ink.undo();
      scene.remove(hero.root);
    }
    scene.add(m);
    hero = kit.createActor(m);
    ink = kit.toon(m);
    start();
  };
const FPS = 60,
  buttons = (box, list, get, set) => {
    const draw = () =>
      box.replaceChildren(
        ...list().map(([v, t, css]) => {
          const b = document.createElement("button");
          if (css) {
            b.className = "dot";
            b.style.background = css;
            b.setAttribute("aria-label", t);
          } else b.textContent = t;
          b.setAttribute("aria-pressed", get() === v);
          b.onclick = () => {
            set(v);
            refresh();
          };
          return b;
        }),
      );
    return draw;
  },
  nice = (s) =>
    s
      .replace(/([A-Z])/g, " $1")
      .replace(/^./, (c) => c.toUpperCase())
      .toLowerCase()
      .replace(/^./, (c) => c.toUpperCase());
function start() {
  cast?.stop();
  cast = null;
  if (act) {
    act.reset();
    act.blades.forEach((b) => scene.remove(b.mesh));
    act.trail.forEach((b) => scene.remove(b.mesh));
    act = null;
  }
  T = 0;
  spot.y = 0;
  const a = (yaw * Math.PI) / 180;
  if (name === "combo") {
    show = kit.plan(kit.EXAMPLE);
    act = kit.createAction({ scene, actor: hero, show, palette: colors, combat, place: spot, yaw: a });
    L = show.length;
  } else {
    cast = combat.cast(name, {
      at: spot,
      yaw: a,
      palette: colors,
      scale: size,
      phase: phase || undefined,
      loop: false,
    });
    cast.playing = false;
    show = kit.plan([{ move: "guard", length: 9 }]);
    act = null;
    hero.pose(show.at(1), { place: spot, yaw: a });
    L = cast.to - cast.from;
  }
  parts();
}
function parts() {
  const rows = cast
    ? cast.parts.map((n) => {
        const d = document.createElement("div");
        d.className = "part";
        const c = Object.assign(document.createElement("input"), {
            type: "color",
            value: "#" + cast.part(n).mesh.material.uniforms.A.value.getHexString(),
          }),
          l = document.createElement("label"),
          k = Object.assign(document.createElement("input"), { type: "checkbox", checked: true });
        c.setAttribute("aria-label", `Color of ${n}`);
        c.oninput = () => cast.part(n).color(c.value);
        k.onchange = () => {
          cast.part(n).visible = k.checked;
        };
        l.append(k, " " + n);
        d.append(c, l);
        return d;
      })
    : [
        Object.assign(document.createElement("p"), {
          textContent: "Pick a single move to recolor or hide its parts.",
        }),
      ];
  $("parts").replaceChildren(...rows);
}
const sets = [
    buttons(
      $("moves"),
      () => [["combo", "Full combo"], ...Object.keys(kit.MOVES).map((m) => [m, nice(m)])],
      () => name,
      (v) => {
        name = v;
        phase = "";
        start();
      },
    ),
    buttons(
      $("phases"),
      () => [["", "All"], ...(kit.MOVES[name]?.phases || []).map((p) => [p[0], p[0]])],
      () => phase,
      (v) => {
        phase = v;
        start();
      },
    ),
    buttons(
      $("colors"),
      () => Object.entries(kit.PALETTES).map(([k, p]) => [k, k, p[0]]),
      () => colors,
      (v) => {
        const at = T;
        colors = v;
        start();
        seek(at);
      },
    ),
    buttons(
      $("cams"),
      () => [
        ["lock", "Lock-on"],
        ["free", "Free"],
        ["third", "Behind"],
        ["top", "From above"],
        ["side", "Side"],
      ],
      () => cam,
      (v) => {
        cam = v;
        place();
      },
    ),
    buttons(
      $("speeds"),
      () => [
        [0.25, "1/4"],
        [0.5, "1/2"],
        [1, "1x"],
      ],
      () => speed,
      (v) => {
        speed = v;
      },
    ),
  ],
  refresh = () => sets.forEach((f) => f());
function place() {
  const c = spot.clone();
  orbit.enabled = cam !== "lock" || name !== "combo";
  if (cam === "third") camera.position.set(0.9, 2.6, -4.6).add(c);
  else if (cam === "top") camera.position.set(0, 11, -3).add(c);
  else if (cam === "side") camera.position.set(-9, 2, 3).add(c);
  else camera.position.set(-5, 3, -3.2).add(c);
  camera.up.set(0, 1, 0);
  orbit.target.copy(c).add(new THREE.Vector3(0, 1, cam === "top" ? 2.6 : 2.4));
  camera.fov = 42;
  camera.updateProjectionMatrix();
  orbit.update();
}
function seek(t) {
  T = Math.max(0, Math.min(L - 1e-4, t));
  if (cast) cast.time = cast.from + T;
  else {
    act.reset();
    for (let s = Math.max(0, T - 0.5); s < T; s += 1 / FPS) {
      act.update(s, 1 / FPS);
      combat.update(1 / FPS);
    }
    act.update(T, 1 / FPS);
  }
}
export function step(dt) {
  const before = T;
  if (playing) {
    T += dt * speed;
    if (T >= L) {
      if (loop) {
        const c = cast;
        start();
        void c;
      } else {
        T = L - 1e-4;
        playing = false;
        $("play").setAttribute("aria-pressed", false);
      }
    }
  }
  const d = Math.max(0, T - before);
  world.update(dt);
  const v = feel.update(dt * speed);
  if (cast) {
    cast.time = cast.from + T;
    if (d)
      for (const h of cast.move.hits)
        if (h.at > cast.from + before && h.at <= cast.from + T)
          world.knock(
            new THREE.Vector3(...h.pos)
              .multiplyScalar(size)
              .applyAxisAngle(new THREE.Vector3(0, 1, 0), (yaw * Math.PI) / 180)
              .add(spot),
            h.power,
            h.what || "wood",
          );
  } else act?.update(T, d);
  combat.update(playing ? d : 0);
  backdrop.follow(hero);
  if (cam === "lock" && act) act.aim(camera, T, { calm: combat.reduced });
  else orbit.update();
  feel.shakeCamera(camera);
  stage.render(v);
  feel.restoreCamera(camera);
  $("scrub").value = T / L;
  $("now").textContent = `${String(Math.round(T * FPS)).padStart(3, "0")} / ${Math.round(L * FPS)}`;
}
$("play").onclick = () => {
  playing = !playing;
  if (playing && T >= L - 0.01) start();
  $("play").setAttribute("aria-pressed", playing);
};
const nudge = (k) => {
  playing = false;
  $("play").setAttribute("aria-pressed", false);
  seek(T + k / FPS);
};
$("back").onclick = () => nudge(-1);
$("next").onclick = () => nudge(1);
$("scrub").oninput = (e) => {
  playing = false;
  $("play").setAttribute("aria-pressed", false);
  seek(+e.target.value * L);
};
$("loop").onclick = () => {
  loop = !loop;
  $("loop").setAttribute("aria-pressed", loop);
};
$("yaw").oninput = (e) => {
  yaw = +e.target.value;
  const t = T;
  start();
  seek(t);
};
$("size").oninput = (e) => {
  size = +e.target.value;
  const t = T;
  start();
  seek(t);
};
$("sound").onclick = () => {
  sound.start();
  $("sound").textContent = "Sound is on";
};
$("calm").onclick = () => {
  combat.reduced = feel.reduced = !combat.reduced;
  $("calm").setAttribute("aria-pressed", combat.reduced);
};
$("sheet").onclick = () => {
  if (name === "combo") {
    $("msg").textContent = "Pick a single move first.";
    return;
  }
  const c = combat.sheet(renderer, name, {
    palette: colors,
    phase: phase || undefined,
    frames: 16,
    size: 256,
  });
  c.toBlob((b) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b);
    a.download = `${name}-4x4.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
};
const open = (input, use) => {
  input.onchange = async () => {
    const f = input.files[0];
    if (!f) return;
    $("msg").textContent = "Opening...";
    const u = URL.createObjectURL(f);
    try {
      const m = (await new GLTFLoader().loadAsync(u)).scene;
      use(m);
      $("msg").textContent = `${f.name} is ready. It never left this device.`;
    } catch (e) {
      $("msg").textContent = e.message;
    }
    URL.revokeObjectURL(u);
  };
};
open($("hero"), setHero);
open($("foe"), (m) => {
  const b = new THREE.Box3().setFromObject(m);
  m.scale.setScalar(1.7 / Math.max(0.01, b.max.y - b.min.y));
  m.position.y = -b.min.y * m.scale.y;
  foe.replaceChildren(m);
});
let down;
const ray = new THREE.Raycaster(),
  floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
renderer.domElement.addEventListener("pointerdown", (e) => {
  down = [e.clientX, e.clientY];
});
renderer.domElement.addEventListener("pointerup", (e) => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5 || name === "combo") return;
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(
    new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2),
    camera,
  );
  const p = ray.ray.intersectPlane(floor, new THREE.Vector3());
  if (!p) return;
  const d = p.sub(spot);
  yaw = ((Math.atan2(d.x, d.z) * 180) / Math.PI + 360) % 360;
  $("yaw").value = yaw;
  playing = true;
  $("play").setAttribute("aria-pressed", true);
  start();
});
addEventListener("keydown", (e) => {
  if (/INPUT|BUTTON/.test(document.activeElement.tagName)) return;
  if (e.code === "Space") {
    e.preventDefault();
    $("play").click();
  }
  if (e.key === "ArrowLeft") nudge(-1);
  if (e.key === "ArrowRight") nudge(1);
});
const fit = () => {
  const r = view.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / r.height;
  camera.updateProjectionMatrix();
};
new ResizeObserver(fit).observe(view);
fit();
setHero(kit.mannequin());
combat.warm(renderer, camera);
refresh();
place();
const test = new URLSearchParams(location.search).has("test");
if (!test) {
  let last = performance.now();
  renderer.setAnimationLoop((n) => {
    step(Math.min(0.05, (n - last) / 1000));
    last = n;
  });
} else {
  step(0.01);
  window.T = {
    kit,
    combat,
    renderer,
    step,
    seek,
    foe,
    get cast() {
      return cast;
    },
    get act() {
      return act;
    },
    pick(n, p) {
      name = n;
      phase = p || "";
      start();
      refresh();
      place();
    },
    get time() {
      return T;
    },
  };
}
