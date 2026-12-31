// Land, grass, trees and rocks. Everything grows from a seed: change it for a new layout, note down the good ones.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { surface } from "./surface.js";
import { clamp, fbm, lerp, noise, random, smooth } from "./util.js";

export const wind = {
  time: { value: 0 },
  strength: { value: 1 },
  direction: { value: new THREE.Vector2(0.8, 0.6) },
}; // shared by all plants
const WIND = /* glsl */ `
  uniform float windTime, windStrength; uniform vec2 windDir;
  vec2 windAt(vec2 p){ float g = sin(dot(p, windDir) * .11 - windTime * 1.1) * .5 + .5; g = g * g; return windDir * windStrength * (.12 + g * .55 + sin(dot(p, vec2(1.7, 2.3)) + windTime * 3.1) * .1); }`;
const bindWind = (s) => {
  s.uniforms.windTime = wind.time;
  s.uniforms.windStrength = wind.strength;
  s.uniforms.windDir = wind.direction;
};

// ---- land: ridged noise, bent, then worn down by simulated rain ----
export function createTerrain({
  size = 240,
  segments = 200,
  height = 26,
  seed = 1,
  flat = 26,
  look,
  rain = 30000,
  shape,
} = {}) {
  const n = segments + 1,
    H = new Float32Array(n * n),
    step = size / segments,
    rnd = random(seed);
  const base =
    shape ||
    ((x, z) => {
      const wx = x + (fbm(x / 60, z / 60, 3, seed) - 0.5) * 50,
        wz = z + (fbm(x / 60 + 9, z / 60, 3, seed + 3) - 0.5) * 50;
      let r = 0,
        a = 0.5;
      for (let o = 0, f = 1 / 70; o < 6; o++, f *= 2, a *= 0.48) {
        const k = 1 - Math.abs(2 * noise(wx * f, wz * f, seed + o) - 1);
        r += k * k * a;
      }
      const away = smooth(flat, flat * 3.2, Math.hypot(x, z));
      return r * height * away + (fbm(x / 22, z / 22, 4, seed + 7) - 0.5) * 1.6;
    });
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) H[j * n + i] = base((i / segments - 0.5) * size, (j / segments - 0.5) * size);
  for (let d = 0; d < rain; d++) {
    // one drop: runs downhill, picks up soil when fast, drops it when slow
    let x = rnd() * (n - 3) + 1,
      y = rnd() * (n - 3) + 1,
      dx = 0,
      dy = 0,
      v = 1,
      water = 1,
      soil = 0;
    for (let k = 0; k < 40; k++) {
      const i = x | 0,
        j = y | 0,
        u = x - i,
        w = y - j,
        o = j * n + i,
        a = H[o],
        b = H[o + 1],
        c = H[o + n],
        e = H[o + n + 1];
      const gx = (b - a) * (1 - w) + (e - c) * w,
        gy = (c - a) * (1 - u) + (e - b) * u,
        h = a * (1 - u) * (1 - w) + b * u * (1 - w) + c * (1 - u) * w + e * u * w;
      dx = dx * 0.1 - gx * 0.9;
      dy = dy * 0.1 - gy * 0.9;
      const l = Math.hypot(dx, dy) || 1;
      dx /= l;
      dy /= l;
      x += dx;
      y += dy;
      if (x < 1 || y < 1 || x > n - 3 || y > n - 3) break;
      const i2 = x | 0,
        j2 = y | 0,
        u2 = x - i2,
        w2 = y - j2,
        p = j2 * n + i2,
        h2 =
          H[p] * (1 - u2) * (1 - w2) +
          H[p + 1] * u2 * (1 - w2) +
          H[p + n] * (1 - u2) * w2 +
          H[p + n + 1] * u2 * w2,
        fall = h2 - h,
        cap = Math.max(-fall, 0.01) * v * water * 5;
      let q =
        fall > 0
          ? Math.min(fall, soil)
          : soil > cap
            ? (soil - cap) * 0.3
            : -Math.min((cap - soil) * 0.3, -fall);
      soil -= q;
      H[o] += q * (1 - u) * (1 - w);
      H[o + 1] += q * u * (1 - w);
      H[o + n] += q * (1 - u) * w;
      H[o + n + 1] += q * u * w;
      v = Math.sqrt(Math.max(0, v * v - fall * 4));
      water *= 0.98;
    }
  }
  const at = (x, z) => {
    const fx = clamp((x / size + 0.5) * segments, 0, segments - 1e-3),
      fz = clamp((z / size + 0.5) * segments, 0, segments - 1e-3),
      i = fx | 0,
      j = fz | 0,
      u = fx - i,
      v = fz - j,
      o = j * n + i; // same triangles as the mesh, so feet touch the ground
    return u + v <= 1
      ? H[o] + (H[o + 1] - H[o]) * u + (H[o + n] - H[o]) * v
      : H[o + n + 1] + (H[o + n] - H[o + n + 1]) * (1 - u) + (H[o + 1] - H[o + n + 1]) * (1 - v);
  };
  const slope = (x, z) =>
    Math.hypot(at(x + step, z) - at(x - step, z), at(x, z + step) - at(x, z - step)) / (2 * step);
  const g = new THREE.PlaneGeometry(size, size, segments, segments);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position,
    col = new Float32Array(p.count * 3),
    uv = g.attributes.uv;
  const C = ["#5f6b36", "#77803f", "#7c6a4c", "#857f74", "#e8edf2"].map((c) => new THREE.Color(c)),
    q = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i),
      y = at(x, z),
      s = slope(x, z),
      k = fbm(x / 9, z / 9, 4, seed + 11);
    p.setY(i, y);
    uv.setXY(i, x / 2.6, z / 2.6);
    q.copy(C[0])
      .lerp(C[1], smooth(0.35, 0.65, k))
      .lerp(C[2], smooth(0.35, 0.7, s + (k - 0.5) * 0.5))
      .lerp(C[3], smooth(0.6, 1, s + (k - 0.5) * 0.3))
      .lerp(C[4], smooth(height * 0.62, height * 0.75, y + k * 3) * smooth(1.3, 0.7, s))
      .multiplyScalar(1.45);
    col.set([q.r, q.g, q.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, surface("ground", { look, vertexColors: true }));
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = "terrain";
  mesh.userData.keep = true;
  return { mesh, at, slope, size };
}

// Grows in clusters with gaps, never in rows.
export function scatter({
  count,
  area,
  seed = 1,
  cluster = 14,
  gap = 0.45,
  spacing = 0,
  allow = () => true,
}) {
  const rnd = random(seed),
    out = [];
  for (let t = 0; t < count * 12 && out.length < count; t++) {
    const x = (rnd() - 0.5) * area,
      z = (rnd() - 0.5) * area;
    if (cluster && fbm(x / cluster, z / cluster, 3, seed + 50) < gap + rnd() * 0.1) continue;
    if (!allow(x, z) || (spacing && out.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < spacing * spacing)))
      continue;
    out.push({ x, z, turn: rnd() * 6.283, size: lerp(0.7, 1.3, rnd() * rnd() + 0.15), tone: rnd() });
  }
  return out;
}

export function createGrass({
  count = 40000,
  area = 60,
  height = 0.38,
  seed = 2,
  at = () => 0,
  allow,
  color = ["#3f4d22", "#77803f"],
} = {}) {
  const g = new THREE.BufferGeometry(),
    w = 0.0075; // one bent blade
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, -w * 0.8, 0.5, 0, w * 0.8, 0.5, 0, 0, 1, 0], 3),
  );
  g.setAttribute("normal", new THREE.Float32BufferAttribute(new Array(5).fill([0, 1, 0]).flat(), 3));
  g.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.5 });
  m.onBeforeCompile = (s) => {
    bindWind(s);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nvarying float vH;${WIND}`)
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = position; vH = position.y; float bend = position.y * position.y;
      vec4 root = instanceMatrix * vec4(0., 0., 0., 1.); vec2 push = windAt((modelMatrix * root).xz); transformed.z += bend * .28;`,
      )
      .replace(
        "#include <project_vertex>",
        "vec4 gp = instanceMatrix * vec4(transformed, 1.); float hh = length(instanceMatrix[1].xyz); gp.xz += push * bend * hh; gp.y -= dot(push, push) * bend * hh * .35; vec4 mvPosition = modelViewMatrix * gp; gl_Position = projectionMatrix * mvPosition;",
      );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vH;")
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\ndiffuseColor.rgb *= mix(.4, 1.1, vH);",
      )
      .replace(
        "#include <normal_fragment_begin>",
        "float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;",
      );
  };
  m.userData.snowTint = [3.2, 3, 5];
  const spots = scatter({ count, area, seed, cluster: 7, gap: 0.36, allow }),
    mesh = new THREE.InstancedMesh(g, m, spots.length),
    M = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    e = new THREE.Euler(),
    a = new THREE.Color(color[0]),
    b = new THREE.Color(color[1]),
    c = new THREE.Color();
  spots.forEach((s, i) => {
    const h =
      height * s.size * (0.45 + s.tone * 0.7) * smooth(0.33, 0.52, fbm(s.x / 7, s.z / 7, 3, seed + 50));
    e.set((s.tone - 0.5) * 0.7, s.turn, 0);
    M.compose(
      new THREE.Vector3(s.x, at(s.x, s.z) - 0.02, s.z),
      q.setFromEuler(e),
      new THREE.Vector3(1 + s.tone, h, h),
    );
    mesh.setMatrixAt(i, M);
    mesh.setColorAt(i, c.lerpColors(a, b, s.tone));
  });
  mesh.receiveShadow = true;
  mesh.name = "kit-grass";
  mesh.userData.keep = true;
  mesh.frustumCulled = false;
  return mesh;
}

function leafTexture(kind, seed) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const x = c.getContext("2d"),
    r = random(seed);
  x.translate(128, 128); // a small twig with many leaves, drawn once and used on every card
  for (let i = 0; i < (kind === "conifer" ? 150 : 46); i++) {
    x.save();
    const k = 0.75 + r() * 0.25,
      light = 0.62 + r() * 0.38;
    x.fillStyle = `rgb(${235 * light * k},${255 * light},${205 * light * k})`;
    if (kind === "conifer") {
      const y = (r() - 0.5) * 230;
      x.translate(0, y);
      x.rotate((r() < 0.5 ? 1 : -1) * (0.9 + r() * 0.5));
      x.fillRect(-2, 0, 4, (100 - y * 0.32) * (0.6 + r() * 0.4));
    } else {
      const a = r() * 6.283,
        d = Math.sqrt(r()) * 96;
      x.translate(Math.cos(a) * d, Math.sin(a) * d);
      x.rotate(r() * 6.283);
      x.beginPath();
      x.moveTo(0, -21);
      x.quadraticCurveTo(15, -4, 0, 21);
      x.quadraticCurveTo(-15, -4, 0, -21);
      x.fill();
    }
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function tube(a, b, ra, rb, sides, g) {
  const h = a.distanceTo(b),
    c = new THREE.CylinderGeometry(rb, ra, h, sides, 1, true);
  c.translate(0, h / 2, 0);
  const uv = c.attributes.uv;
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(ra * 8)), uv.getY(i) * h * 0.8);
  c.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()),
  );
  c.translate(a.x, a.y, a.z);
  g.push(c);
}

export function growTree({ kind = "broadleaf", height = 9, seed = 1 } = {}) {
  const r = random(seed),
    wood = [],
    leaves = [],
    V = (x, y, z) => new THREE.Vector3(x, y, z),
    tips = [];
  if (kind === "conifer") {
    tube(V(0, -0.3, 0), V(0, height, 0), height * 0.028, 0.02, 9, wood);
    for (let y = height * 0.16; y < height * 0.98; y += height * 0.045) {
      const reach = (1 - y / height) * height * 0.27 + 0.25,
        n = 6 + Math.floor(r() * 3),
        o = r() * 6;
      for (let i = 0; i < n; i++) {
        const a = o + (i / n) * 6.283 + r() * 0.3,
          d = reach * (0.75 + r() * 0.4),
          e = V(Math.cos(a) * d, y - d * (0.25 + r() * 0.15), Math.sin(a) * d);
        tube(V(0, y, 0), e, 0.03, 0.008, 4, wood);
        tips.push([V(0, y, 0).lerp(e, 0.62), d * 0.95, a]);
      }
    }
  } else {
    const grow = (p, dir, len, rad, level) => {
      if (level === 0) {
        let a = p,
          up = dir;
        const n = 9;
        for (let k = 0; k < n; k++) {
          const f = k / n,
            b = a.clone().addScaledVector(up, (height * 0.86) / n);
          tube(a, b, rad * (1 - f * 0.85), rad * (1 - ((k + 1) / n) * 0.85), 9, wood);
          if (f > 0.2)
            for (let i = 0; i < 2 + (f < 0.6 ? 1 : 0); i++) {
              const t = k * 2.4 + i * 2.6 + r(),
                out = Math.sin(Math.min(1, (f - 0.1) * 1.25) * Math.PI) * 0.5 + 0.42;
              grow(
                b,
                V(Math.cos(t), 0.35 + f * 0.75, Math.sin(t)).normalize(),
                height * 0.24 * out * (0.8 + r() * 0.4),
                rad * (1 - f) * 0.5 + 0.02,
                2,
              );
            }
          up = up
            .clone()
            .add(V((r() - 0.5) * 0.3, 0.25, (r() - 0.5) * 0.3))
            .normalize();
          a = b;
        }
        tips.push([a, height * 0.13, 0]);
        return;
      }
      let a = p;
      for (let k = 0; k < 3; k++) {
        const b = a.clone().addScaledVector(dir, len / 3);
        tube(a, b, rad * (1 - k * 0.12), rad * (1 - (k + 1) * 0.12), level > 2 ? 4 : 9 - level * 2, wood);
        dir = dir
          .clone()
          .add(V((r() - 0.5) * 0.35, 0.1, (r() - 0.5) * 0.35))
          .normalize();
        a = b;
        if (level >= 2) tips.push([a, height * 0.115 * (0.8 + r() * 0.5), r() * 6]);
      }
      if (level === 4) return;
      const n = level ? 2 + (r() < 0.6 ? 1 : 0) : 4,
        o = r() * 6;
      for (let i = 0; i < n; i++) {
        const t = o + (i / n) * 6.283 + r() * 0.6,
          s = level ? 0.75 : 0.9;
        grow(
          a,
          dir
            .clone()
            .multiplyScalar(0.75)
            .add(V(Math.cos(t) * s, 0.12, Math.sin(t) * s))
            .normalize(),
          len * (0.62 + r() * 0.2),
          rad * 0.6,
          level + 1,
        );
      }
    };
    grow(
      V(0, -0.2, 0),
      V((r() - 0.5) * 0.12, 1, (r() - 0.5) * 0.12).normalize(),
      height * 0.32,
      height * 0.032,
      0,
    );
  }
  const mid = tips.reduce((s, t) => s.add(t[0]), V(0, 0, 0)).divideScalar(tips.length);
  for (const [p, s, a] of tips)
    for (let k = 0; k < 2; k++) {
      const c = new THREE.PlaneGeometry(kind === "conifer" ? s * 0.8 : s, s);
      if (kind === "conifer") {
        c.rotateX(-1.25 + k * 0.5);
        c.rotateY(-a + Math.PI / 2 + Math.PI);
      } else {
        c.rotateX(r() * 3);
        c.rotateY(r() * 6);
      }
      c.translate(p.x, p.y, p.z);
      const q = c.attributes.position,
        n = c.attributes.normal,
        v = V(0, 0, 0); // normals point out of the crown, so the tree is lit as one round mass
      for (let i = 0; i < q.count; i++) {
        v.fromBufferAttribute(q, i).sub(mid);
        if (kind === "conifer") v.y = Math.hypot(v.x, v.z) * 0.5;
        v.normalize();
        n.setXYZ(i, v.x, v.y * 0.8 + 0.2, v.z);
      }
      leaves.push(c);
    }
  return { wood: mergeGeometries(wood), leaves: mergeGeometries(leaves), height };
}

export function createForest({
  spots,
  at = () => 0,
  kind = "broadleaf",
  variants = 3,
  height = 9,
  seed = 1,
  look,
  color = kind === "conifer" ? "#3d5230" : "#5f7a35",
}) {
  const group = new THREE.Group();
  group.name = "kit-forest";
  group.userData.keep = true;
  const bark = surface("bark", { look }),
    leaf = new THREE.MeshStandardMaterial({
      map: leafTexture(kind, seed),
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.8,
      color,
    });
  leaf.onBeforeCompile = (s) => {
    bindWind(s);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>${WIND}`)
      .replace(
        "#include <project_vertex>",
        "vec4 gp = instanceMatrix * vec4(transformed, 1.); vec2 push = windAt((modelMatrix * gp).xz); gp.xz += push * .09 * transformed.y * .2 + vec2(sin(windTime * 5. + gp.y * 9.), cos(windTime * 4.3 + gp.x * 8.)) * .012 * windStrength; vec4 mvPosition = modelViewMatrix * gp; gl_Position = projectionMatrix * mvPosition;",
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <normal_fragment_begin>",
        "float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;",
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        #if NUM_DIR_LIGHTS > 0
        { float back = pow(max(dot(normalize(vViewPosition), -directionalLights[0].direction), 0.), 3.); totalEmissiveRadiance += diffuseColor.rgb * directionalLights[0].color * vec3(1., 1.1, .4) * back * .22; } // sun through the leaves
        #endif`,
      );
  };
  leaf.userData.snowTint = kind === "conifer" ? [2.6, 2, 3.4] : [1.5, 1.3, 2.2];
  const c = new THREE.Color(),
    M = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0);
  for (let v = 0; v < variants; v++) {
    const mine = spots.filter((_, i) => i % variants === v);
    if (!mine.length) continue;
    const t = growTree({ kind, height, seed: seed + v * 101 });
    const W = new THREE.InstancedMesh(t.wood, bark, mine.length),
      L = new THREE.InstancedMesh(t.leaves, leaf, mine.length);
    mine.forEach((s, i) => {
      M.compose(
        new THREE.Vector3(s.x, at(s.x, s.z) - 0.1, s.z),
        q.setFromAxisAngle(up, s.turn),
        new THREE.Vector3(s.size, s.size * (0.9 + s.tone * 0.25), s.size),
      );
      W.setMatrixAt(i, M);
      L.setMatrixAt(i, M);
      L.setColorAt(i, c.setHSL(0.24 - s.tone * 0.07, 0.35, 0.72 + s.tone * 0.2));
    });
    for (const m of [W, L]) {
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      group.add(m);
    }
  }
  return group;
}

export function createRocks({ spots, at = () => 0, seed = 1, size = 0.6, look, variants = 4 }) {
  const group = new THREE.Group(),
    mat = surface("rock", { look }),
    M = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    e = new THREE.Euler();
  group.userData.keep = true;
  for (let v = 0; v < variants; v++) {
    const mine = spots.filter((_, i) => i % variants === v);
    if (!mine.length) continue;
    const g = new THREE.SphereGeometry(1, 28, 20),
      p = g.attributes.position,
      a = new THREE.Vector3(),
      r = random(seed + v * 31),
      cuts = Array.from({ length: 11 }, () => [
        new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(),
        0.55 + r() * 0.3,
      ]);
    for (let i = 0; i < p.count; i++) {
      a.fromBufferAttribute(p, i);
      for (const [n, d] of cuts) {
        const k = a.dot(n) - d;
        if (k > 0) a.addScaledVector(n, -k * 0.92);
      }
      a.multiplyScalar(0.94 + 0.12 * fbm(a.x * 3 + a.z, a.y * 3, 4, seed + v));
      p.setXYZ(i, a.x, a.y * 0.75, a.z);
      g.attributes.uv.setXY(i, (Math.atan2(a.z, a.x) / 3.14) * 1.5 * size, a.y * size);
    }
    g.computeVertexNormals();
    const m = new THREE.InstancedMesh(g, mat, mine.length);
    mine.forEach((s, i) => {
      const k = size * s.size * (0.4 + s.tone * s.tone * 1.6);
      e.set(s.tone * 0.5, s.turn, s.tone * 0.4);
      M.compose(
        new THREE.Vector3(s.x, at(s.x, s.z) + k * 0.15, s.z),
        q.setFromEuler(e),
        new THREE.Vector3(k, k, k),
      );
      m.setMatrixAt(i, M);
    });
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    group.add(m);
  }
  return group;
}
