// Numbers for the "look and fix" rounds, an fps readout, automatic quality, and a settings panel.
import * as THREE from "three";
import { STYLES } from "./styles.js";

// Reads the finished picture. Call right after stage.render(). `hero` gets its own reading.
const TARGET = { day: [0.3, 0.56], evening: [0.2, 0.45], night: [0.04, 0.2] };
export function readPicture({ renderer, camera, hero, time = "day" }) {
  const gl = renderer.getContext(),
    W = gl.drawingBufferWidth,
    H = gl.drawingBufferHeight,
    px = new Uint8Array(W * H * 4);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const area = (x0, y0, x1, y1) => {
    const L = [],
      S = [];
    const st = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 40000)));
    for (let y = y0 | 0; y < y1; y += st)
      for (let x = x0 | 0; x < x1; x += st) {
        const i = (y * W + x) * 4,
          a = px[i] / 255,
          b = px[i + 1] / 255,
          c = px[i + 2] / 255,
          mx = Math.max(a, b, c),
          mn = Math.min(a, b, c);
        L.push(0.2126 * a + 0.7152 * b + 0.0722 * c);
        S.push(mx ? (mx - mn) / mx : 0);
      }
    const s = [...L].sort((p, q) => p - q),
      at = (k) => s[Math.min(s.length - 1, Math.floor(k * s.length))] ?? 0;
    return {
      mean: L.reduce((p, q) => p + q, 0) / (L.length || 1),
      dark: at(0.03),
      bright: at(0.97),
      white: L.filter((v) => v > 0.985).length / (L.length || 1),
      color: S.reduce((p, q) => p + q, 0) / (S.length || 1),
    };
  };
  const all = area(0, 0, W, H),
    notes = [],
    [lo, hi] = TARGET[time];
  const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +v.toFixed(3)]));
  if (all.mean < lo) notes.push("Too dark overall: raise exposure or the sun");
  if (all.mean > hi) notes.push("Too bright overall: lower exposure");
  if (all.white > 0.02) notes.push("Large flat white areas: lower exposure or bloom");
  if (all.bright - all.dark < 0.4) notes.push("Milky: less haze or fill light, more contrast");
  if (all.color > 0.62) notes.push("Colors too strong for a realistic look");
  let h;
  if (hero) {
    const b = new THREE.Box3().setFromObject(hero),
      v = new THREE.Vector3(),
      r = [1, 1, 0, 0];
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(camera);
      r[0] = Math.min(r[0], v.x / 2 + 0.5);
      r[1] = Math.min(r[1], v.y / 2 + 0.5);
      r[2] = Math.max(r[2], v.x / 2 + 0.5);
      r[3] = Math.max(r[3], v.y / 2 + 0.5);
    }
    const c = r.map((k) => Math.min(1, Math.max(0, k)));
    h = area(c[0] * W, c[1] * H, c[2] * W, c[3] * H);
    if (h.bright - h.dark < 0.25)
      notes.push("Hero looks flat: add a rim light or stronger sun from the side");
    if (time !== "night" && h.mean < 0.12) notes.push("Hero too dark to read");
  }
  return { ok: !notes.length, picture: round(all), hero: h && round(h), notes };
}

export function createMeter({ renderer, stage, target = 55, auto = true, show = false } = {}) {
  let slow = 0,
    good = 0,
    last = performance.now(),
    acc = 0,
    n = 0,
    wait = 3;
  const order = ["low", "medium", "high"],
    box = document.createElement("pre");
  box.style.cssText =
    "position:fixed;left:8px;top:8px;margin:0;padding:6px 9px;font:12px/1.4 ui-monospace,monospace;color:#fff;background:#000a;border-radius:6px;z-index:99;pointer-events:none;display:" +
    (show ? "block" : "none");
  document.body.append(box);
  addEventListener("keydown", (e) => {
    if (e.key === "F3") {
      e.preventDefault();
      box.style.display = box.style.display === "none" ? "block" : "none";
    }
  });
  const m = {
    fps: 0,
    tick() {
      const now = performance.now();
      acc += now - last;
      last = now;
      n++;
      if (acc < 1000) return;
      m.fps = (n * 1000) / acc;
      acc = n = 0;
      const i = renderer.info;
      box.textContent = `${m.fps.toFixed(0)} fps  ${stage?.quality ?? ""}\n${i.render.calls} draw calls\n${(i.render.triangles / 1e6).toFixed(2)}M triangles\n${i.memory.textures} textures`;
      if (!auto || !stage || document.hidden) return;
      if (wait-- > 0) return;
      if (m.fps < target * 0.85) {
        good = 0;
        if (++slow >= 3) {
          const k = order.indexOf(stage.quality);
          if (k > 0) {
            stage.quality = order[k - 1];
            wait = 4;
          }
          slow = 0;
        }
      } else slow = 0;
    },
  };
  return m; // only ever steps down, so quality cannot flicker
}

export function createPanel(stage) {
  // F4 opens it; "Copy" gives the numbers to paste back to Claude
  const d = document.createElement("div");
  d.style.cssText =
    "position:fixed;right:8px;top:8px;width:230px;max-height:92vh;overflow:auto;padding:10px;font:12px system-ui;color:#eee;background:#151515e8;border-radius:8px;z-index:99;display:none";
  const row = (label, el) => {
    const l = document.createElement("label");
    l.style.cssText = "display:grid;grid-template-columns:78px 1fr;gap:6px;align-items:center;margin:4px 0";
    l.append(label, el);
    d.append(l);
    return el;
  };
  const sel = document.createElement("select");
  Object.keys(STYLES).forEach((s) => sel.append(new Option(s, s)));
  sel.value = stage.look.name ?? "realistic";
  row("Style", sel);
  const sl = [];
  const slider = (label, min, max, get, set) => {
    const i = Object.assign(document.createElement("input"), {
      type: "range",
      min,
      max,
      step: (max - min) / 200,
    });
    i.oninput = () => set(+i.value);
    i.style.width = "100%";
    sl.push(() => {
      i.value = get();
    });
    row(label, i);
  };
  slider(
    "Hour",
    4,
    21,
    () => stage.hour,
    (v) => {
      stage.hour = v;
    },
  );
  slider(
    "Clouds",
    0,
    1,
    () => stage.clouds,
    (v) => {
      stage.clouds = v;
    },
  );
  const L = (k, a, b, after) =>
    slider(
      k,
      a,
      b,
      () => stage.look[k],
      (v) => {
        stage.look[k] = v;
        after?.();
      },
    );
  const relight = () => {
    stage.hour = stage.hour;
  };
  L("exposure", 0.3, 2);
  L("contrast", 0.8, 1.5);
  L("saturation", 0, 1.8);
  L("sun", 0, 8, relight);
  L("fill", 0, 2, relight);
  L("bloom", 0, 1);
  L("vignette", 0, 1);
  L("grain", 0, 0.12);
  L("lens", 0, 0.12);
  L("ao", 0, 1);
  L("outline", 0, 2);
  const sync = () => sl.forEach((f) => f());
  sel.onchange = () => {
    stage.setStyle(sel.value);
    sync();
  };
  const b = Object.assign(document.createElement("button"), { textContent: "Copy settings" });
  b.style.cssText = "width:100%;margin-top:6px;padding:6px";
  b.onclick = () =>
    navigator.clipboard.writeText(
      JSON.stringify(
        { hour: +stage.hour.toFixed(2), clouds: +stage.clouds.toFixed(2), style: stage.look },
        null,
        1,
      ),
    );
  d.append(b);
  document.body.append(d);
  sync();
  addEventListener("keydown", (e) => {
    if (e.key === "F4") {
      e.preventDefault();
      d.style.display = d.style.display === "none" ? "block" : "none";
      sync();
    }
  });
  return d;
}
