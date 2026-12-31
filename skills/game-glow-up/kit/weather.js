// Rain, snow, leaves and dust around the camera, and what they do to the rest of the scene.
//   const sky = createWeather({ scene, stage, kind: 'rain', amount: 0.8 }); each frame: sky.update(dt, camera, groundY)
import * as THREE from "three";
import { wind } from "./nature.js";

const KINDS = {
  rain: {
    n: 7000,
    box: [26, 16, 26],
    fall: 13,
    drift: 0.12,
    size: [0.0065, 0.5],
    color: "#c4d2dd",
    alpha: 0.42,
    wet: 1,
    clouds: 1,
    haze: 2.4,
  },
  snow: {
    n: 6000,
    box: [24, 14, 24],
    fall: 1.1,
    drift: 1,
    size: [0.022, 0.022],
    color: "#ffffff",
    alpha: 0.85,
    wet: 0,
    clouds: 0.95,
    haze: 2.6,
  },
  dust: {
    n: 900,
    box: [14, 7, 14],
    fall: 0.05,
    drift: 0.35,
    size: [0.007, 0.007],
    color: "#ffe7bf",
    alpha: 0.5,
    wet: 0,
    clouds: null,
    haze: 1.1,
  },
  sandstorm: {
    n: 6000,
    box: [22, 10, 22],
    fall: 0.6,
    drift: 7,
    size: [0.05, 0.014],
    color: "#d9b98a",
    alpha: 0.28,
    wet: 0,
    clouds: 0.9,
    haze: 6,
  },
  leaves: {
    n: 160,
    box: [22, 9, 22],
    fall: 0.7,
    drift: 1,
    size: [0.05, 0.075],
    color: "#b5702a",
    alpha: 1,
    wet: 0,
    clouds: null,
    haze: 1,
  },
};
export function createWeather({ scene, stage, kind = "rain", amount = 1 }) {
  const K = KINDS[kind];
  if (!K) throw new Error(`Unknown weather "${kind}". Use: ${Object.keys(KINDS).join(", ")}`);
  const n = Math.round(K.n * amount),
    g = new THREE.InstancedBufferGeometry(),
    P = new THREE.PlaneGeometry(1, 1),
    seed = new Float32Array(n * 4).map(() => Math.random());
  g.index = P.index;
  g.setAttribute("position", P.attributes.position);
  g.setAttribute("seed", new THREE.InstancedBufferAttribute(seed, 4));
  g.instanceCount = n;
  const U = {
    t: { value: 0 },
    box: { value: new THREE.Vector3(...K.box) },
    eye: { value: new THREE.Vector3() },
    wind: wind.direction,
    color: { value: new THREE.Color(K.color) },
    light: { value: 1 },
    floorY: { value: -1e4 },
  };
  const m = new THREE.ShaderMaterial({
    uniforms: U,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    vertexShader:
      `attribute vec4 seed; uniform float t, floorY; uniform vec3 box, eye; uniform vec2 wind; varying vec2 q; varying float a;
      void main(){ q = position.xy; vec3 v = vec3(wind.x * ${(K.drift * (kind === "rain" ? 13 : 1)).toFixed(3)}, -${K.fall.toFixed(3)} * (.75 + seed.w * .5), wind.y * ${(K.drift * (kind === "rain" ? 13 : 1)).toFixed(3)});
        vec3 p = seed.xyz * box + v * t; ${kind === "rain" ? "" : "p += vec3(sin(t * 1.3 + seed.w * 40.), sin(t * .9 + seed.x * 30.), cos(t * 1.1 + seed.y * 40.)) * .22;"}
        p = mod(p - eye + box * .5, box) - box * .5 + eye; vec4 c = viewMatrix * vec4(p, 1.);
        ${kind === "rain" || kind === "sandstorm" ? "vec2 d = normalize((viewMatrix * vec4(v, 0.)).xy + 1e-4); vec2 o = d * position.y * SY + vec2(-d.y, d.x) * position.x * SX * (1. + -c.z * .12);" : kind === "leaves" ? "float s = t * (2. + seed.w * 3.) + seed.x * 40.; vec2 o = mat2(cos(s), -sin(s), sin(s), cos(s)) * vec2(position.x * SX * abs(cos(s * .7)), position.y * SY);" : "vec2 o = position.xy * vec2(SX, SY) * (.6 + seed.w);"}
        c.xy += o; a = smoothstep(.4, 1.6, -c.z) * (1. - smoothstep(box.x * .32, box.x * .5, length(p - eye))) * step(floorY, p.y); gl_Position = projectionMatrix * c; }`
        .replaceAll("SX", K.size[0].toFixed(4))
        .replaceAll("SY", K.size[1].toFixed(4)),
    fragmentShader: `uniform vec3 color; uniform float light; varying vec2 q; varying float a; void main(){ float d = ${kind === "rain" ? "1. - smoothstep(.1, .5, abs(q.x))" : kind === "leaves" ? "step(length(q * vec2(1.9, 1.)), .5)" : "1. - smoothstep(.15, .5, length(q))"}; if (d * a < .01) discard; gl_FragColor = vec4(color * light, d * a * ${K.alpha.toFixed(2)}); }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  mesh.userData.keep = true;
  scene.add(mesh);
  const haze = stage.look.haze,
    clouds = stage.clouds;
  scene.fog.density = haze * (1 + (K.haze - 1) * amount);
  if (K.clouds !== null) stage.clouds = Math.max(clouds, K.clouds * amount); // the whole scene changes, not only the air
  const cover = (on) =>
    scene.traverse((o) => {
      const d = o.material?.userData;
      if (!d) return;
      if (d.kit) {
        d.kit.wet.value = K.wet && on ? 0.8 * amount : 0;
        d.kit.snow.value = kind === "snow" && on ? amount : 0;
      }
      if (kind === "snow" && d.snowTint) {
        d.plain ??= o.material.color.clone();
        o.material.color.copy(d.plain);
        if (on) o.material.color.multiply(new THREE.Color(...d.snowTint));
      }
    });
  cover(true);
  return {
    mesh,
    kind,
    update(dt, camera, floorY = -1e4) {
      U.t.value += dt;
      U.eye.value.copy(camera.position);
      U.floorY.value = floorY;
      U.light.value = 0.15 + 0.7 * Math.min(1, stage.sun.intensity / 3 + stage.fill.intensity * 0.5);
    },
    stop() {
      scene.remove(mesh);
      g.dispose();
      m.dispose();
      scene.fog.density = haze;
      stage.clouds = clouds;
      cover(false);
    },
  };
}
