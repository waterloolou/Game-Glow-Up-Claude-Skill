// Builds the same parts.json that scripts/blueprint.py checks, straight in Three.js. Plain shapes stand in until you write the real part.
//   const truck = buildParts(plan, { 'front wheel': (p, plan) => mesh });       your function returns a mesh centred on zero, in metres
//   truck.object stands on the floor facing +Z;  truck.part['cab'];  truck.faults lists floating parts;  truck.silhouette(renderer) gives side and front pictures for `blueprint.py`
import * as THREE from "three";

export function buildParts(plan, make = {}, { look } = {}) {
  const [W, L, H] = plan.size,
    all = [],
    part = {},
    faults = [],
    object = new THREE.Group(),
    mats = {};
  object.name = plan.name || "model";
  for (const p of plan.parts) {
    all.push(p);
    if (p.mirror)
      all.push({
        ...p,
        name: p.name + " right",
        from: [W - p.to[0], p.from[1], p.from[2]],
        to: [W - p.from[0], p.to[1], p.to[2]],
        flip: true,
      });
  }
  const names = new Set(all.map((p) => p.name)),
    host = (p) => (p.flip && names.has(p.on + " right") ? p.on + " right" : p.on);
  const at = (x, y, z) => new THREE.Vector3((x - W / 2) / 100, z / 100, (L / 2 - y) / 100); // plan: x right, y back, z up, cm
  const color = (p) =>
    (mats[p.color + p.material] ||=
      look?.(p) ||
      new THREE.MeshStandardMaterial({
        color: p.color || "#b8b2a8",
        metalness: p.material === "metal" ? 1 : 0,
        roughness: { metal: 0.35, rubber: 0.8, glass: 0.05 }[p.material] ?? 0.6,
        transparent: p.material === "glass",
        opacity: p.material === "glass" ? 0.35 : 1,
      }));
  for (const p of all) {
    const s = [p.to[0] - p.from[0], p.to[2] - p.from[2], p.to[1] - p.from[1]].map((v) => v / 100),
      mid = at((p.from[0] + p.to[0]) / 2, (p.from[1] + p.to[1]) / 2, (p.from[2] + p.to[2]) / 2),
      own = make[p.flip ? p.name.slice(0, -6) : p.name];
    let m;
    if (own) {
      m = own(p, plan);
      if (p.flip) m.scale.x *= -1;
    } else {
      let g;
      if (p.outline) {
        const sh = new THREE.Shape(
            p.outline.map(
              ([y, z]) =>
                new THREE.Vector2(
                  (y - (p.from[1] + p.to[1]) / 2) / 100,
                  (z - (p.from[2] + p.to[2]) / 2) / 100,
                ),
            ),
          ),
          b = Math.min(p.round ?? 0.6, (p.to[0] - p.from[0]) / 4) / 100;
        g = new THREE.ExtrudeGeometry(sh, {
          depth: s[0] - 2 * b,
          bevelThickness: b,
          bevelSize: b,
          bevelOffset: -b,
          bevelSegments: 2,
          steps: 1,
        });
        g.translate(0, 0, -(s[0] - 2 * b) / 2);
        g.rotateY(Math.PI / 2);
      } else if (p.shape === "ball") g = new THREE.SphereGeometry(0.5, 32, 20);
      else if (["cylinder", "cone", "tube"].includes(p.shape)) {
        if (p.shape === "tube") {
          const w = (p.wall || 1) / 100 / Math.max(...s);
          g = new THREE.LatheGeometry(
            [
              [0.5 - w, -0.5],
              [0.5, -0.5],
              [0.5, 0.5],
              [0.5 - w, 0.5],
              [0.5 - w, -0.5],
            ].map((v) => new THREE.Vector2(...v)),
            40,
          );
        } else g = new THREE.CylinderGeometry(p.shape === "cone" ? 0.5 * (p.tip || 0) : 0.5, 0.5, 1, 40);
        if (p.axis === "x") g.rotateZ(Math.PI / 2);
        if (p.axis === "y") g.rotateX(-Math.PI / 2);
      } else g = new THREE.BoxGeometry(1, 1, 1);
      if (!p.outline) g.scale(...s);
      m = new THREE.Mesh(g, color(p));
    }
    m.name = p.name;
    m.position.add(mid);
    m.castShadow = m.receiveShadow = true;
    part[p.name] = m;
    object.add(m);
  }
  object.updateMatrixWorld(true);
  const A = new THREE.Box3(),
    B = new THREE.Box3();
  for (const p of all)
    if (p.on) {
      const q = part[host(p)];
      if (!q) {
        faults.push(`${p.name} sits on "${p.on}", which does not exist`);
        continue;
      }
      A.setFromObject(part[p.name]);
      B.setFromObject(q);
      const gap = Math.hypot(
        ...["x", "y", "z"].map((k) => Math.max(0, A.min[k] - B.max[k], B.min[k] - A.max[k])),
      );
      if (gap > 5e-4) faults.push(`${p.name} floats ${(gap * 1000).toFixed(1)} mm from ${q.name}`);
    }
  for (const p of all) if (p.on && part[host(p)]) part[host(p)].attach(part[p.name]); // moving a parent carries its parts
  return {
    object,
    part,
    faults,
    silhouette(renderer, px = 800) {
      const s = new THREE.Scene(),
        out = {},
        parent = object.parent,
        M = [object.position.clone(), object.quaternion.clone(), object.scale.clone()];
      object.position.set(0, 0, 0);
      object.quaternion.identity();
      object.scale.set(1, 1, 1);
      s.add(object);
      s.background = new THREE.Color("#fff");
      s.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0 });
      const c = renderer.domElement,
        old = renderer.getSize(new THREE.Vector2()),
        dpr = renderer.getPixelRatio();
      renderer.setPixelRatio(1);
      for (const [view, w, dir] of [
        ["side", L, [1, 0, 0]],
        ["front", W, [0, 0, 1]],
      ]) {
        const a = (w / 100) * 1.1,
          b = (H / 100) * 1.1,
          cam = new THREE.OrthographicCamera(-a / 2, a / 2, b / 2, -b / 2, 0.001, 100);
        cam.position
          .set(...dir)
          .multiplyScalar(20)
          .setY(H / 200);
        cam.lookAt(0, H / 200, 0);
        renderer.setSize(Math.round(px), Math.round((px * b) / a), false);
        renderer.render(s, cam);
        out[view] = c.toDataURL("image/png");
      }
      renderer.setPixelRatio(dpr);
      renderer.setSize(old.x, old.y, false);
      object.position.copy(M[0]);
      object.quaternion.copy(M[1]);
      object.scale.copy(M[2]);
      if (parent) parent.add(object);
      else s.remove(object);
      return out;
    },
  };
}
