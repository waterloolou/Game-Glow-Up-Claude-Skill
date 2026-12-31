// Surfaces painted in code: matching color, bump and roughness, nothing to download or license.
//   mesh.material = surface('brick', { look: stage.look });  fitUV(mesh.geometry, 2)   // repeats every 2 metres
import * as THREE from "three";
import { cells, clamp, fbm, lerp, noise, smooth } from "./util.js";

const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
const fleck = (u, v, s) => noise(u * 256, v * 256, s, 256);
// Each recipe: (u, v) -> [height 0..1, [r, g, b] 0..255, roughness]. All of them tile.
const RECIPES = {
  ground(u, v) {
    const a = fbm(u * 6, v * 6, 5, 1, 6),
      g = fbm(u * 40, v * 40, 4, 4, 40),
      p = cells(u * 40 + g * 1.6, v * 40 + a * 1.6, 2, 0),
      s = smooth(0.3, 0.08, p[0]) * (p[2] > 0.88 ? 1 : 0) * smooth(0.02, 0.06, Math.min(u, v, 1 - u, 1 - v));
    return [
      a * 0.5 + g * 0.4 + s * 0.25,
      mix([112, 111, 109], [204, 202, 196], a * 0.45 + g * 0.5 + fleck(u, v, 3) * 0.25 - 0.1 + s * 0.15),
      0.96 - s * 0.12,
    ];
  },
  grass(u, v) {
    const a = fbm(u * 8, v * 8, 4, 5, 8),
      b = fbm(u * 90, v * 24, 3, 6, 0);
    return [
      a * 0.4 + fleck(u, v, 7) * 0.6,
      mix([52, 62, 30], [98, 104, 52], clamp(a * 0.7 + fleck(u, v, 8) * 0.5 - 0.1)),
      0.95,
    ];
  },
  dirt(u, v) {
    const a = fbm(u * 5, v * 5, 6, 11, 5),
      p = cells(u * 16, v * 16, 12, 16),
      s = smooth(0.4, 0.15, p[0]) * (p[2] > 0.6 ? 1 : 0);
    return [
      a * 0.7 + s * 0.3,
      mix(mix([74, 56, 40], [122, 98, 72], a), [130, 122, 110], s * 0.7),
      0.96 - s * 0.2,
    ];
  },
  sand(u, v) {
    const w = 0.5 + 0.5 * Math.sin((v * 14 + fbm(u * 3, v * 3, 3, 21, 3) * 1.6) * Math.PI * 2);
    return [
      w * 0.5 + fleck(u, v, 22) * 0.3,
      mix([176, 148, 108], [212, 188, 146], w * 0.5 + fleck(u, v, 23) * 0.5),
      0.93,
    ];
  },
  snow(u, v) {
    const a = fbm(u * 4, v * 4, 5, 31, 4);
    return [
      a,
      mix([205, 214, 226], [238, 241, 244], a + fleck(u, v, 32) * 0.2),
      0.62 + fleck(u, v, 33) * 0.3,
    ];
  },
  rock(u, v) {
    const a = fbm(u * 4, v * 4, 6, 41, 4),
      c = cells(u * 5 + a, v * 5 + a, 42, 0),
      crack = smooth(0.09, 0, c[1] - c[0]);
    const b = 1 - Math.abs(2 * fbm(u * 7, v * 7, 5, 43, 7) - 1);
    return [
      clamp(b * 0.8 + a * 0.3 - crack * 0.15),
      mix(mix([88, 84, 78], [146, 140, 130], b), [66, 72, 48], smooth(0.56, 0.7, a) * 0.6),
      0.9,
    ];
  },
  asphalt(u, v) {
    const p = cells(u * 90, v * 90, 51, 90),
      a = fbm(u * 4, v * 4, 4, 52, 4),
      k = cells(u * 3, v * 3, 53, 3),
      cr = smooth(0.018, 0, k[1] - k[0]) * smooth(0.45, 0.6, a);
    return [
      clamp(0.8 - p[0] * 0.7 - cr),
      mix(mix([58, 58, 57], [104, 102, 98], p[2] * 0.6 + a * 0.3), [30, 30, 30], cr * 0.8),
      0.86 + p[0] * 0.12 - smooth(0.55, 0.7, a) * 0.18,
    ];
  },
  concrete(u, v) {
    const a = fbm(u * 4, v * 4, 6, 61, 4),
      p = cells(u * 30, v * 30, 62, 30),
      hole = p[2] > 0.86 ? smooth(0.22, 0.1, p[0]) : 0,
      st = fbm(u * 14, v * 2, 4, 63, 0);
    return [
      clamp(0.7 + (a - 0.5) * 0.3 - hole * 0.6),
      mix([118, 116, 111], [166, 163, 156], a * 0.8 + fleck(u, v, 64) * 0.25),
      0.88 - a * 0.1,
    ];
  },
  brick(u, v) {
    const rows = 12,
      cols = 5,
      y = v * rows,
      r = Math.floor(y),
      x = u * cols + (r % 2) * 0.5,
      col = ((Math.floor(x) % cols) + cols) % cols,
      fx = x - Math.floor(x),
      fy = y - r;
    const wob = (fbm(u * 24, v * 24, 3, 71, 24) - 0.5) * 0.06,
      e = Math.min(Math.min(fx, 1 - fx) * 2.2, Math.min(fy, 1 - fy)) + wob,
      b = smooth(0.05, 0.13, e),
      id = noise(col * 7.3, r * 5.1, 72),
      a = fbm(u * 20, v * 20, 4, 73, 20);
    return [
      b * (0.7 + a * 0.3),
      mix([150, 143, 132], mix(mix([112, 58, 44], [156, 88, 64], id), [84, 56, 50], a * 0.6), b),
      lerp(0.96, 0.84, b),
    ];
  },
  stone(u, v) {
    const c = cells(u * 6, v * 6, 81, 6),
      e = c[1] - c[0],
      b = smooth(0.04, 0.22, e),
      a = fbm(u * 16, v * 16, 5, 82, 16);
    return [
      b * (0.65 + a * 0.35),
      mix([64, 58, 50], mix(mix([110, 106, 98], [158, 150, 136], c[2]), [96, 98, 78], a * 0.5), b),
      lerp(0.97, 0.82, b),
    ];
  },
  tiles(u, v) {
    const n = 4,
      fx = (u * n) % 1,
      fy = (v * n) % 1,
      e = Math.min(fx, 1 - fx, fy, 1 - fy),
      b = smooth(0.012, 0.03, e),
      a = fbm(u * 8, v * 8, 4, 91, 8),
      id = noise(Math.floor(u * n) * 3.1, Math.floor(v * n) * 4.7, 92);
    return [
      b,
      mix([90, 86, 80], mix([176, 172, 162], [196, 192, 182], id * 0.6 + a * 0.4), b),
      lerp(0.9, 0.22 + a * 0.3, b),
    ];
  },
  wood(u, v) {
    const n = 6,
      x = u * n,
      i = Math.floor(x),
      fx = x - i,
      gap = smooth(0.012, 0.035, Math.min(fx, 1 - fx)),
      id = noise(i * 9.7, 3, 101),
      g = fbm(u * 60, v * 4 + id * 20, 4, 102, 0),
      rg = 0.5 + 0.5 * Math.sin((fx * 5 + fbm(u * 6, v * 3 + id * 9, 3, 103, 0) * 6) * 6.28);
    return [
      gap * (0.7 + g * 0.3),
      mix([40, 28, 18], mix(mix([116, 82, 52], [152, 112, 74], id), [88, 60, 38], g * 0.6 + rg * 0.25), gap),
      0.66 + g * 0.24,
    ];
  },
  bark(u, v) {
    const a = fbm(u * 5, v * 2, 3, 111, 0),
      r = 1 - Math.abs(2 * noise(u * 14 + a * 3, v * 5 + a, 112) - 1),
      f = fbm(u * 40, v * 14, 3, 113, 0),
      h = clamp(r * 0.8 + f * 0.25);
    return [h, mix(mix([46, 37, 29], [112, 95, 76], h), [84, 92, 60], smooth(0.55, 0.7, a) * 0.35), 0.95];
  },
  metal(u, v) {
    const a = fbm(u * 5, v * 5, 5, 121, 5),
      s = noise(u * 4, v * 260, 122),
      sc = smooth(0.93, 0.99, noise(u * 6 + v * 40, v * 6 - u * 38, 123));
    return [
      0.6 + s * 0.12 - sc * 0.3,
      mix([138, 138, 140], [178, 177, 174], a * 0.6 + s * 0.3 + sc * 0.3),
      0.28 + a * 0.32 + s * 0.08,
      1,
    ];
  },
  rust(u, v) {
    const a = fbm(u * 5, v * 5, 6, 131, 5),
      k = smooth(0.42, 0.56, a),
      b = fbm(u * 30, v * 30, 3, 132, 30);
    return [
      0.4 + k * b * 0.6,
      mix([132, 132, 130], mix([82, 42, 24], [148, 84, 44], b), k),
      lerp(0.38, 0.95, k),
      1 - k,
    ];
  },
  fabric(u, v) {
    const n = 64,
      w = Math.sin(u * n * 6.2832),
      h = Math.sin(v * n * 6.2832),
      over = (Math.floor(u * n * 2) + Math.floor(v * n * 2)) % 2,
      a = fbm(u * 6, v * 6, 4, 141, 6);
    return [
      0.5 + 0.25 * (over ? Math.abs(w) : Math.abs(h)),
      mix([168, 168, 168], [212, 212, 212], a * 0.6 + fleck(u, v, 142) * 0.4),
      0.92,
    ];
  },
  plaster(u, v) {
    const a = fbm(u * 5, v * 5, 6, 151, 5),
      b = fbm(u * 30, v * 30, 3, 152, 30);
    return [a * 0.5 + b * 0.5, mix([190, 182, 166], [218, 211, 196], a * 0.8 + b * 0.2), 0.9];
  },
  roof(u, v) {
    const n = 8,
      y = v * n,
      r = Math.floor(y),
      x = u * n + (r % 2) * 0.5,
      fx = x - Math.floor(x),
      fy = y - r,
      id = noise((((Math.floor(x) % n) + n) % n) * 3.3, r * 7.7, 161),
      a = fbm(u * 24, v * 24, 3, 162, 24),
      side = smooth(0.02, 0.07, Math.min(fx, 1 - fx));
    return [
      clamp((1 - fy) * 0.8 + 0.15) * side,
      mix(mix([98, 50, 38], [146, 80, 56], id), [80, 78, 56], a * 0.45),
      0.86,
    ];
  },
};
export const SURFACES = Object.keys(RECIPES);
const BUMP = {
  rock: 3,
  bark: 3.4,
  brick: 2.2,
  stone: 3,
  dirt: 2,
  ground: 1.8,
  sand: 1.4,
  roof: 2.4,
  wood: 1,
  metal: 0.25,
  tiles: 0.8,
  fabric: 0.6,
  plaster: 0.6,
  concrete: 0.9,
  asphalt: 1.1,
  snow: 0.8,
};

const cache = new Map();
function paint(kind, size) {
  const key = kind + size;
  if (cache.has(key)) return cache.get(key);
  const f = RECIPES[kind];
  if (!f) throw new Error(`Unknown surface "${kind}". Use: ${SURFACES.join(", ")}`);
  const n = size * size,
    H = new Float32Array(n),
    col = new Uint8Array(n * 4),
    nor = new Uint8Array(n * 4),
    orm = new Uint8Array(n * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x,
        [h, rgb, r, m = 0] = f(x / size, y / size);
      H[i] = h;
      for (let k = 0; k < 3; k++) col[i * 4 + k] = clamp(rgb[k], 0, 255);
      col[i * 4 + 3] = 255;
      orm[i * 4] = 255;
      orm[i * 4 + 1] = clamp(r) * 255;
      orm[i * 4 + 2] = m * 255;
      orm[i * 4 + 3] = 255;
    }
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)],
    k = ((BUMP[kind] ?? 1.5) * size) / 256;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * k,
        dy = (at(x, y - 1) - at(x, y + 1)) * k,
        l = Math.hypot(dx, dy, 1),
        i = (y * size + x) * 4;
      nor[i] = ((dx / l) * 0.5 + 0.5) * 255;
      nor[i + 1] = ((dy / l) * 0.5 + 0.5) * 255;
      nor[i + 2] = ((1 / l) * 0.5 + 0.5) * 255;
      nor[i + 3] = 255;
    }
  const tex = (d, srgb) => {
    const t = new THREE.DataTexture(d, size, size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const out = { map: tex(col, true), normalMap: tex(nor), orm: tex(orm) };
  cache.set(key, out);
  return out;
}

// Large soft patches in world space hide the repeat; `wet` darkens and polishes, most in the low spots.
export function vary(material, { amount = 0.22, wet = 0 } = {}) {
  const U = (material.userData.kit = { amount: { value: amount }, wet: { value: wet }, snow: { value: 0 } });
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (s, r) => {
    prev?.call(material, s, r);
    s.uniforms.kitAmount = U.amount;
    s.uniforms.kitWet = U.wet;
    s.uniforms.kitSnow = U.snow;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 kitW;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 kitP = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
        kitP = instanceMatrix * kitP;
        #endif
        kitW = (modelMatrix * kitP).xyz;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 kitW; uniform float kitAmount, kitWet, kitSnow; float kitPool = 0., kitCover = 0.;
        float kh(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float kn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
          return mix(mix(mix(kh(i),kh(i+vec3(1,0,0)),f.x),mix(kh(i+vec3(0,1,0)),kh(i+vec3(1,1,0)),f.x),f.y),mix(mix(kh(i+vec3(0,0,1)),kh(i+vec3(1,0,1)),f.x),mix(kh(i+vec3(0,1,1)),kh(i+vec3(1,1,1)),f.x),f.y),f.z); }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        float kitN = kn(kitW * .23) * .55 + kn(kitW * .9) * .3 + kn(kitW * 3.1) * .15;
        diffuseColor.rgb *= 1. + (kitN - .5) * 2. * kitAmount;
        kitPool = smoothstep(.58, .72, kn(kitW * .35) * .7 + kn(kitW * 1.3) * .3 + kitWet * .18) * kitWet;
        diffuseColor.rgb *= 1. - kitWet * .38 - kitPool * .2;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        kitCover = kitSnow * smoothstep(.45, .8, abs(normalize(cross(dFdx(kitW), dFdy(kitW))).y) + (kitN - .5) * .7); // snow settles on what faces up
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8, .85, .92) * (.92 + kitN * .16), kitCover);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor * (1. - kitWet * .5), .05, kitPool); roughnessFactor = mix(roughnessFactor, .8, kitCover);",
      )
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, max(kitPool, kitCover * .7)));",
      );
  };
  material.customProgramCacheKey = () => "kit-vary" + (prev ? prev.toString().length : 0);
  return material;
}

export function surface(
  kind,
  { look, size = 512, color, wet = 0, physical = false, variation = 0.22, ...rest } = {},
) {
  const flat = look?.flat || look?.bump === 0,
    t = paint(kind, size),
    M = physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const m = new M({
    map: t.map,
    roughnessMap: t.orm,
    metalnessMap: t.orm,
    metalness: kind === "metal" || kind === "rust" ? 1 : 0,
    roughness: 1,
    ...rest,
  });
  if (!flat) {
    m.normalMap = t.normalMap;
    m.normalScale.setScalar(look?.bump ?? 1);
  }
  if (color) m.color.set(color);
  m.name = kind;
  return flat ? m : vary(m, { amount: variation, wet });
}

// Gives any geometry UVs measured in metres, projected from its six sides.
export function fitUV(g, metres = 2, scale = { x: 1, y: 1, z: 1 }) {
  if (g.index && !g.userData.smoothUV) {
    const n = g.toNonIndexed();
    g.setIndex(null);
    for (const k of Object.keys(n.attributes)) g.setAttribute(k, n.attributes[k]);
  }
  const p = g.attributes.position,
    uv = new Float32Array(p.count * 2),
    a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    d = new THREE.Vector3(),
    v = [a, b, d],
    n = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    v.forEach((q, k) => q.fromBufferAttribute(p, i + k).multiply(scale));
    n.crossVectors(b.clone().sub(a), d.clone().sub(a));
    const x = Math.abs(n.x),
      y = Math.abs(n.y),
      z = Math.abs(n.z);
    v.forEach((q, k) => {
      const j = (i + k) * 2;
      if (y >= x && y >= z) {
        uv[j] = q.x / metres;
        uv[j + 1] = q.z / metres;
      } else if (x >= z) {
        uv[j] = q.z / metres;
        uv[j + 1] = q.y / metres;
      } else {
        uv[j] = q.x / metres;
        uv[j + 1] = q.y / metres;
      }
    });
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}
