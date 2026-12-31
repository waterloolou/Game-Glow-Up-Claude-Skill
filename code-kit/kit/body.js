// Builds one smooth, bendable body from a list of bones: each bone is a rounded shape, and they melt together.
// Used by living.js for people and animals; also good for your own creatures.
//   bones: [{ name, parent, from:[x,y,z], to:[x,y,z], r:[start, end], color, fur, melt }]
import * as THREE from "three";

export function buildBody(bones, { cell = 0.02, carve = [], sharp = false } = {}) {
  const B = bones.map((b) => ({
    ...b,
    a: new THREE.Vector3(...b.from),
    b: new THREE.Vector3(...b.to),
    melt: b.melt ?? 0.04,
    sq: b.squash ?? [1, 1, 1],
  }));
  const solid = B.filter((b) => b.r),
    byName = Object.fromEntries(B.map((b, i) => [b.name, i]));
  for (const b of solid) {
    b.d = b.b.clone().sub(b.a);
    b.len2 = Math.max(b.d.lengthSq(), 1e-9);
  }
  const one = (b, x, y, z) => {
    // rounded cone, optionally flattened
    const [sx, sy, sz] = b.sq,
      px = (x - b.a.x) / sx,
      py = (y - b.a.y) / sy,
      pz = (z - b.a.z) / sz,
      dx = b.d.x / sx,
      dy = b.d.y / sy,
      dz = b.d.z / sz;
    const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz + 1e-9)));
    return (
      (Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - (b.r[0] + (b.r[1] - b.r[0]) * t)) *
      Math.min(sx, sy, sz)
    );
  };
  const field = (x, y, z) => {
    let d = 1;
    for (const b of solid) {
      const e = one(b, x, y, z),
        k = b.melt,
        h = Math.max(k - Math.abs(d - e), 0) / k;
      d = Math.min(d, e) - h * h * k * 0.25;
    }
    for (const s of holes) {
      const e = s.r - Math.hypot(x - s.at[0], y - s.at[1], z - s.at[2]),
        k = s.melt,
        h = Math.max(k - Math.abs(d - e), 0) / k;
      d = Math.max(d, e) + h * h * k * 0.25;
    }
    return d;
  };
  let holes = [];
  const front = (x, y, from = 0.4) => {
    let z = from;
    for (let i = 0; i < 60; i++) {
      const d = field(x, y, z);
      if (d < 1e-4) break;
      z -= d * 0.9;
    }
    return z;
  }; // where the surface is, seen from the front
  holes = carve.map((s) => {
    const z = s.at[2] ?? front(s.at[0], s.at[1]) - s.inset;
    s.at[2] = z;
    return { melt: 0.006, ...s };
  }); // sockets for eyes
  const box = new THREE.Box3();
  for (const b of solid) {
    const m = Math.max(...b.r) * Math.max(...b.sq) + cell * 2;
    box
      .expandByPoint(b.a.clone().addScalar(m))
      .expandByPoint(b.a.clone().addScalar(-m))
      .expandByPoint(b.b.clone().addScalar(m))
      .expandByPoint(b.b.clone().addScalar(-m));
  }
  const nx = Math.ceil((box.max.x - box.min.x) / cell) + 1,
    ny = Math.ceil((box.max.y - box.min.y) / cell) + 1,
    nz = Math.ceil((box.max.z - box.min.z) / cell) + 1,
    F = new Float32Array(nx * ny * nz).fill(1);
  const reach = cell * 3; // coarse check first, so empty space costs little
  for (let k = 0; k < nz; k += 4)
    for (let j = 0; j < ny; j += 4)
      for (let i = 0; i < nx; i += 4) {
        const c = field(
          box.min.x + (i + 1.5) * cell,
          box.min.y + (j + 1.5) * cell,
          box.min.z + (k + 1.5) * cell,
        );
        const far = Math.abs(c) > cell * 4 + reach;
        for (let c2 = k; c2 < Math.min(nz, k + 4); c2++)
          for (let b2 = j; b2 < Math.min(ny, j + 4); b2++)
            for (let a2 = i; a2 < Math.min(nx, i + 4); a2++)
              F[(c2 * ny + b2) * nx + a2] = far
                ? c
                : field(box.min.x + a2 * cell, box.min.y + b2 * cell, box.min.z + c2 * cell);
      }
  // surface nets: one point per crossed cell, one square per crossed edge
  const id = new Int32Array(nx * ny * nz).fill(-1),
    pos = [],
    idx = [],
    C = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1],
    E = [
      [0, 1],
      [2, 3],
      [4, 5],
      [6, 7],
      [0, 2],
      [1, 3],
      [4, 6],
      [5, 7],
      [0, 4],
      [1, 5],
      [2, 6],
      [3, 7],
    ];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const o = (k * ny + j) * nx + i;
        let mask = 0;
        for (let q = 0; q < 8; q++) if (F[o + C[q]] < 0) mask |= 1 << q;
        if (!mask || mask === 255) continue;
        let x = 0,
          y = 0,
          z = 0,
          n = 0;
        for (const [p, q] of E) {
          const a = F[o + C[p]],
            b = F[o + C[q]];
          if (a < 0 === b < 0) continue;
          const t = a / (a - b);
          x += (p & 1) + t * ((q & 1) - (p & 1));
          y += ((p >> 1) & 1) + t * (((q >> 1) & 1) - ((p >> 1) & 1));
          z += (p >> 2) + t * ((q >> 2) - (p >> 2));
          n++;
        }
        id[o] = pos.length / 3;
        pos.push(
          box.min.x + (i + x / n) * cell,
          box.min.y + (j + y / n) * cell,
          box.min.z + (k + z / n) * cell,
        );
      }
  const quad = (a, b, c, d, flip) => {
    if (Math.min(a, b, c, d) < 0) return;
    flip ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const o = (k * ny + j) * nx + i,
          s = F[o] < 0,
          X = 1,
          Y = nx,
          Z = nx * ny;
        if (s !== F[o + X] < 0) quad(id[o - Y - Z], id[o - Z], id[o], id[o - Y], !s);
        if (s !== F[o + Y] < 0) quad(id[o - X - Z], id[o - X], id[o], id[o - Z], !s);
        if (s !== F[o + Z] < 0) quad(id[o - X - Y], id[o - Y], id[o], id[o - X], !s);
      }
  const n = pos.length / 3,
    nor = new Float32Array(n * 3),
    col = new Float32Array(n * 3),
    si = new Uint16Array(n * 4),
    sw = new Float32Array(n * 4),
    fur = new Float32Array(n),
    flow = new Float32Array(n * 3),
    v = new THREE.Vector3(),
    c = new THREE.Color(),
    tmp = new THREE.Color(),
    h = cell * 0.5;
  const colors = B.map((b) => new THREE.Color(b.color ?? "#999"));
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3],
      y = pos[i * 3 + 1],
      z = pos[i * 3 + 2];
    v.set(
      field(x + h, y, z) - field(x - h, y, z),
      field(x, y + h, z) - field(x, y - h, z),
      field(x, y, z + h) - field(x, y, z - h),
    ).normalize();
    nor.set([v.x, v.y, v.z], i * 3);
    const w = [];
    for (let q = 0; q < B.length; q++)
      if (B[q].r) {
        const e = Math.max(one(B[q], x, y, z), 0) + B[q].r[0] * 0.12 + 0.004;
        w.push([q, 1 / e ** 4]);
      }
    w.sort((p, q) => q[1] - p[1]);
    const top = w.slice(0, 4),
      sum = top.reduce((s, p) => s + p[1], 0);
    c.setRGB(0, 0, 0);
    v.set(0, 0, 0);
    const main = B[top[0][0]].side;
    let ok = 0,
      cok = 0; // a left leg never pulls the right one
    top.forEach(([q, k], j) => {
      const b = B[q],
        good = !(main && b.side && b.side !== main);
      const g = good ? k / sum : 0,
        cg = sharp ? g ** 4 : g;
      ok += g;
      cok += cg;
      si[i * 4 + j] = byName[b.bone ?? b.name];
      sw[i * 4 + j] = g;
      tmp.copy(colors[q]);
      c.r += tmp.r * cg;
      c.g += tmp.g * cg;
      c.b += tmp.b * cg;
      fur[i] += (b.fur ?? 0) * cg;
      v.addScaledVector(b.d, (g * (b.comb ?? 1)) / Math.sqrt(b.len2));
    });
    for (let j = 0; j < 4; j++) sw[i * 4 + j] /= ok;
    fur[i] /= cok;
    col.set([c.r / cok, c.g / cok, c.b / cok], i * 3);
    v.normalize();
    flow.set([v.x, v.y, v.z], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(idx);
  const put = (k, a, s) => g.setAttribute(k, new THREE.BufferAttribute(a, s));
  put("position", new Float32Array(pos), 3);
  put("normal", nor, 3);
  put("color", col, 3);
  put("skinIndex", si, 4);
  put("skinWeight", sw, 4);
  put("aRest", new Float32Array(pos), 3);
  put("aFur", fur, 1);
  put("aFlow", flow, 3);
  // bones start unrotated, so "rest" is simply an offset from the parent
  const J = B.map((b) => {
    const o = new THREE.Bone();
    o.name = b.name;
    o.userData.rest = b.a.clone();
    o.userData.tip = b.b.clone();
    return o;
  });
  let root;
  B.forEach((b, i) => {
    const p = b.parent ? byName[b.parent] : -1;
    if (p < 0) {
      root = J[i];
      J[i].position.copy(b.a);
    } else {
      J[p].add(J[i]);
      J[i].position.copy(b.a).sub(B[p].a);
    }
    J[i].userData.home = J[i].position.clone();
  });
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(J);
  return { geometry: g, field, front, bones: Object.fromEntries(J.map((o) => [o.name, o])), root, skeleton };
}

const _q = new THREE.Quaternion(),
  _p = new THREE.Quaternion(),
  _a = new THREE.Vector3(),
  _b = new THREE.Vector3(),
  _c = new THREE.Vector3(),
  _d = new THREE.Vector3(),
  _e = new THREE.Vector3();
// Turn a bone so that it points from its joint to a world position.
export function aim(bone, target) {
  bone.parent.getWorldQuaternion(_p);
  bone.getWorldPosition(_a);
  _b.copy(target).sub(_a).normalize().applyQuaternion(_p.invert());
  _c.copy(bone.userData.tip).sub(bone.userData.rest).normalize();
  bone.quaternion.setFromUnitVectors(_c, _b);
  bone.updateWorldMatrix(false, false);
}
// Two bones reach for a point; `pole` is the world direction the joint bends toward.
export function reach(upper, lower, target, pole) {
  upper.updateWorldMatrix(true, false);
  const root = upper.getWorldPosition(_d),
    s = upper.getWorldScale(_e).x;
  const l1 = upper.userData.tip.distanceTo(upper.userData.rest) * s,
    l2 = lower.userData.tip.distanceTo(lower.userData.rest) * s,
    to = _a.copy(target).sub(root),
    d = Math.min(Math.max(to.length(), Math.abs(l1 - l2) + 1e-3), l1 + l2 - 1e-3);
  to.normalize();
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d),
    h = Math.sqrt(Math.max(0, l1 * l1 - x * x)),
    bend = _b.copy(pole).addScaledVector(to, -pole.dot(to)).normalize();
  const knee = root.clone().addScaledVector(to, x).addScaledVector(bend, h),
    end = root.clone().addScaledVector(to, d);
  aim(upper, knee);
  aim(lower, end);
  return end;
}
