// Turns a combo into plain numbers for every frame, for action_scene.py or any other program.
//   node bake-combo.mjs combo.json baked.json [--fps 60] [--weapon slim]        combo.json: [{ "move": "slashRight" }, { "move": "dash", "far": 3 }, ...]   leave out the first file for the example
import fs from "node:fs";
import { plan, EXAMPLE, ACTIONS } from "../kit/combo.js";
const a = process.argv.slice(2),
  o = { fps: 60, weapon: "slim" },
  f = [];
for (let i = 0; i < a.length; i++)
  if (a[i].startsWith("--")) o[a[i].slice(2)] = a[++i];
  else f.push(a[i]);
if (!f.length) {
  console.log(
    fs
      .readFileSync(new URL(import.meta.url), "utf8")
      .split("\n")
      .slice(0, 2)
      .join("\n"),
  );
  console.log("Moves:", Object.keys(ACTIONS).join(", "));
  process.exit(1);
}
const list = f.length > 1 ? JSON.parse(fs.readFileSync(f[0], "utf8")) : EXAMPLE,
  show = plan(list, { weapon: o.weapon }),
  fps = +o.fps,
  n = Math.ceil(show.length * fps),
  r = (v) => (Array.isArray(v) ? v.map(r) : typeof v === "number" ? Math.round(v * 1e5) / 1e5 : v),
  keep = [
    "hips",
    "body",
    "chest",
    "R",
    "L",
    "FR",
    "FL",
    "blade",
    "blade2",
    "z",
    "y",
    "air",
    "spin",
    "flip",
    "shape",
    "changing",
    "fast",
    "frozen",
  ];
const pick = (t) => {
  const s = show.at(t);
  return Object.fromEntries(
    keep.map((k) => [
      k,
      typeof s[k] === "object" && !Array.isArray(s[k])
        ? Object.fromEntries(Object.entries(s[k]).map(([q, v]) => [q, r(v)]))
        : r(s[k]),
    ]),
  );
};
fs.writeFileSync(
  f.at(-1),
  JSON.stringify({
    fps,
    length: show.length,
    events: show.events.map((e) => ({ ...e, show: r(e.show), at: r(e.at) })),
    frames: Array.from({ length: n }, (_, i) => ({
      ...pick(i / fps),
      cam: Object.fromEntries(Object.entries(show.camera(i / fps)).map(([k, v]) => [k, r(v)])),
    })),
  }),
);
console.log(`wrote ${n} frames, ${show.length.toFixed(1)} s, ${show.events.length} events`);
