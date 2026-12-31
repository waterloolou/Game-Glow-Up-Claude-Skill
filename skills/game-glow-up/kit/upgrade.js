// Upgrades a finished scene made of boxes in one call. Nothing moves, so the game plays the same.
//   const change = upgrade(scene, { look: stage.look });   change.undo();
// Skips anything with userData.keep = true, custom shaders, transparent things and materials that already have textures.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { fitUV, surface } from "./surface.js";

const NAMES = [
  [/grass|lawn|field/, "grass", 2.5],
  [/road|street|asphalt|track/, "asphalt", 3],
  [/snow|ice/, "snow", 3],
  [/sand|beach|desert/, "sand", 3],
  [/dirt|mud|soil|path/, "dirt", 2.5],
  [/roof/, "roof", 2],
  [/brick|chimney/, "brick", 1.6],
  [/tile|bath|kitchen/, "tiles", 1.6],
  [/rock|cliff|boulder/, "rock", 2.5],
  [/castle|stone|ruin|dungeon/, "stone", 2.5],
  [/trunk|bark|log/, "bark", 1],
  [/wood|crate|plank|door|fence|table|chair|barrel|floor/, "wood", 1.4],
  [/rust|pipe/, "rust", 1.5],
  [/metal|steel|robot|gun|sword|armou?r|ship|machine/, "metal", 1.2],
  [/cloth|shirt|flag|curtain|bed|sofa|carpet/, "fabric", 0.6],
  [/wall|house|building/, "plaster", 3],
  [/concrete|platform|pillar|bunker/, "concrete", 2.5],
  [/ground|terrain/, "dirt", 3],
];
export function guess(name) {
  const n = name.toLowerCase();
  for (const [re, kind, m] of NAMES) if (re.test(n)) return [kind, m];
  return null;
}

export function upgrade(root, { look, bevel = 0.02, kinds = {}, log = false } = {}) {
  const undo = [],
    report = [],
    s = new THREE.Vector3();
  root.updateMatrixWorld(true);
  const list = [];
  root.traverse((o) => {
    if (o.isMesh && !o.isSkinnedMesh) list.push(o);
  });
  for (const o of list) {
    let skip = false;
    for (let p = o; p; p = p.parent) if (p.userData.keep) skip = true;
    const m = o.material;
    if (skip || Array.isArray(m) || m.isShaderMaterial || m.transparent || m.map) {
      if (!skip) o.castShadow = o.receiveShadow = !m.transparent;
      continue;
    }
    if (m.emissive && m.emissiveIntensity * Math.max(m.emissive.r, m.emissive.g, m.emissive.b) > 0.2)
      continue;
    const before = { g: o.geometry, m, c: o.castShadow, r: o.receiveShadow };
    undo.push(() => {
      o.geometry = before.g;
      o.material = before.m;
      o.castShadow = before.c;
      o.receiveShadow = before.r;
    });
    o.getWorldScale(s);
    const label = `${o.name} ${m.name}`,
      found = kinds[o.name] ? [kinds[o.name], 2] : guess(label),
      P = o.geometry.parameters || {},
      type = o.geometry.type;
    let g = o.geometry;
    if (!look?.flat && !o.isInstancedMesh) {
      if (type === "BoxGeometry" && Math.abs(s.x - s.y) < 1e-3 && Math.abs(s.y - s.z) < 1e-3) {
        const min = Math.min(P.width, P.height, P.depth);
        g = new RoundedBoxGeometry(P.width, P.height, P.depth, 2, Math.min(bevel / s.x, min * 0.12));
      } else if (type === "SphereGeometry" && P.widthSegments < 32)
        g = new THREE.SphereGeometry(P.radius, 40, 24, P.phiStart, P.phiLength, P.thetaStart, P.thetaLength);
      else if (type === "CylinderGeometry" && P.radialSegments >= 8 && P.radialSegments < 32)
        g = new THREE.CylinderGeometry(
          P.radiusTop,
          P.radiusBottom,
          P.height,
          32,
          P.heightSegments,
          P.openEnded,
          P.thetaStart,
          P.thetaLength,
        );
    }
    const color = m.color?.clone() ?? new THREE.Color(0xffffff);
    if (found) {
      const [kind, metres] = found,
        nm = surface(kind, { look, side: m.side });
      const avg = {
        grass: "#4b5432",
        asphalt: "#5a5a57",
        snow: "#dfe5eb",
        sand: "#c3a97f",
        dirt: "#66503a",
        roof: "#74493a",
        brick: "#865142",
        tiles: "#b8b4a9",
        rock: "#767168",
        stone: "#827d72",
        bark: "#50443a",
        wood: "#7a5a3b",
        rust: "#7c6452",
        metal: "#a0a0a0",
        fabric: "#c0c0c0",
        plaster: "#cdc6b5",
        concrete: "#918f89",
      }[kind];
      const a = new THREE.Color(avg);
      nm.color
        .setRGB(Math.min(1.6, color.r / a.r), Math.min(1.6, color.g / a.g), Math.min(1.6, color.b / a.b))
        .lerp(new THREE.Color(1, 1, 1), 0.55); // keep a hint of the original color
      g = fitUV(g === o.geometry ? g.clone() : g, metres, s);
      o.material = nm;
      report.push(`${o.name || type}: ${kind}`);
    } else if (!m.isMeshStandardMaterial) {
      o.material = new THREE.MeshStandardMaterial({
        color,
        side: m.side,
        roughness: 0.75,
        metalness: 0,
        vertexColors: m.vertexColors,
        name: m.name,
      });
      report.push(`${o.name || type}: plain (give it a name such as "wood" for a surface)`);
    }
    o.geometry = g;
    o.castShadow = o.receiveShadow = true;
  }
  if (log) console.table(report);
  return {
    report,
    undo() {
      undo.forEach((f) => f());
    },
  };
}
