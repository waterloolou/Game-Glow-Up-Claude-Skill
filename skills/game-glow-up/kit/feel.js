// Answers to what the player does: shake, freeze, flash, sparks, dust. Draws only; it never moves the game's own objects.
//   const feel = createFeel({ scene, stage });
//   on a hit:    feel.hit(point, { power: 0.6, direction, surface: 'metal' });
//   each frame:  const vdt = feel.update(dt); animate visuals with vdt; feel.shakeCamera(camera); stage.render(vdt); feel.restoreCamera(camera);
import * as THREE from "three";
import { clamp, random } from "./util.js";

const MATERIAL = {
  metal: { color: "#ffc070", n: 26, speed: 7, size: 0.035, life: 0.4, gravity: 9, glow: 6 },
  stone: { color: "#a69e90", n: 18, speed: 3.2, size: 0.07, life: 0.7, gravity: 9, glow: 0 },
  dirt: { color: "#7a6248", n: 18, speed: 2.4, size: 0.11, life: 0.8, gravity: 5, glow: 0 },
  wood: { color: "#b08a5c", n: 16, speed: 3.4, size: 0.05, life: 0.7, gravity: 9, glow: 0 },
  water: { color: "#d8ecf0", n: 26, speed: 3.6, size: 0.06, life: 0.6, gravity: 9, glow: 0.2 },
  snow: { color: "#f2f5f8", n: 20, speed: 2, size: 0.09, life: 0.9, gravity: 3, glow: 0 },
  magic: { color: "#7ad0ff", n: 34, speed: 4.4, size: 0.06, life: 0.8, gravity: -1, glow: 7 },
  dust: { color: "#a89a84", n: 6, speed: 0.7, size: 0.16, life: 0.9, gravity: -0.3, glow: 0 },
};

export function createParticles({ scene, max = 1500 }) {
  // one draw call, slots reused
  const g = new THREE.InstancedBufferGeometry(),
    P = new THREE.PlaneGeometry(1, 1),
    at = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4),
    col = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
  g.index = P.index;
  g.setAttribute("position", P.attributes.position);
  g.setAttribute("uv", P.attributes.uv);
  g.setAttribute("iAt", at);
  g.setAttribute("iColor", col);
  at.usage = col.usage = THREE.DynamicDrawUsage;
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor, // glow adds, dust covers, in the same call
    vertexShader:
      "attribute vec4 iAt, iColor; varying vec2 vUv; varying vec4 vC; void main(){ vUv = uv; vC = iColor; vec4 p = viewMatrix * vec4(iAt.xyz, 1.); p.xy += position.xy * iAt.w; gl_Position = projectionMatrix * p; }",
    fragmentShader:
      "varying vec2 vUv; varying vec4 vC; void main(){ float d = 1. - smoothstep(.1, .5, length(vUv - .5)); float glow = step(1.5, max(vC.r, max(vC.g, vC.b))); gl_FragColor = vec4(vC.rgb * vC.a * d, vC.a * d * (1. - glow)); }",
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.userData.keep = true;
  mesh.renderOrder = 5;
  scene.add(mesh);
  const L = Array.from({ length: max }, () => ({ t: 1, life: 0 }));
  let next = 0;
  const c = new THREE.Color();
  return {
    mesh,
    spawn(o) {
      const p = L[next];
      next = (next + 1) % max;
      Object.assign(p, { t: 0, vx: 0, vy: 0, vz: 0, gravity: 0, drag: 1, grow: 0, glow: 0, alpha: 1 }, o);
      c.set(o.color);
      const k = p.glow || 1;
      p.r = c.r * k;
      p.g = c.g * k;
      p.b = c.b * k;
    },
    update(dt) {
      let n = 0;
      for (const p of L) {
        if (p.t >= p.life) continue;
        p.t += dt;
        const d = Math.exp(-p.drag * dt);
        p.vx *= d;
        p.vz *= d;
        p.vy = p.vy * d - p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        const f = 1 - p.t / p.life;
        if (f <= 0) continue;
        at.setXYZW(n, p.x, p.y, p.z, p.size * (1 + p.grow * (1 - f)) * (p.glow ? f : 1));
        col.setXYZW(n, p.r, p.g, p.b, p.alpha * Math.min(1, f * 1.6));
        n++;
      }
      g.instanceCount = n;
      at.needsUpdate = col.needsUpdate = true;
      mesh.visible = n > 0;
    },
  };
}

export function createFeel({ scene, stage, shake = 1, flashes = true, seed = 4 }) {
  const parts = createParticles({ scene }),
    r = random(seed),
    saved = { p: new THREE.Vector3(), q: new THREE.Quaternion() },
    kick = new THREE.Vector3(),
    q = new THREE.Quaternion(),
    e = new THREE.Euler();
  let trauma = 0,
    freeze = 0,
    t = 0,
    flash = 0,
    shook = false;
  const api = {
    particles: parts,
    reduced: false, // set to true from an accessibility setting
    puff(p, surface = "dust", power = 1) {
      const s = MATERIAL[surface] || MATERIAL.dust,
        n = Math.round(s.n * (0.4 + power));
      for (let i = 0; i < n; i++) {
        const a = r() * 6.283,
          u = r(),
          v = s.speed * (0.3 + r()) * (0.5 + power * 0.7),
          h = Math.sqrt(1 - u * u);
        parts.spawn({
          x: p.x,
          y: p.y,
          z: p.z,
          vx: Math.cos(a) * h * v,
          vy: u * v,
          vz: Math.sin(a) * h * v,
          size: s.size * (0.6 + r() * 0.8),
          life: s.life * (0.5 + r()),
          color: s.color,
          gravity: s.gravity,
          glow: s.glow,
          grow: s.glow ? 0 : 1.6,
          drag: 1.4,
          alpha: s.glow ? 1 : 0.6,
        });
      }
    },
    hit(p, { power = 0.5, direction, surface = "stone", freezeFrames } = {}) {
      trauma = clamp(trauma + power * 0.8);
      freeze = Math.max(freeze, (freezeFrames ?? Math.round(power * 5)) / 60);
      if (direction) kick.addScaledVector(direction, power * 0.18);
      if (power > 0.45) flash = Math.max(flash, power * 0.22);
      api.puff(p, surface, power);
      if (surface !== "dirt" && surface !== "water") api.puff(p, "dust", power * 0.6);
    },
    trauma(v) {
      trauma = clamp(trauma + v);
    },
    update(dt) {
      t += dt;
      trauma = Math.max(0, trauma - dt * 1.7);
      flash = Math.max(0, flash - dt * 3);
      kick.multiplyScalar(Math.exp(-dt * 13));
      if (stage) stage.flash = flashes && !api.reduced ? flash : 0;
      const v = freeze > 0 ? dt * 0.04 : dt;
      freeze -= dt;
      parts.update(v);
      return v;
    }, // the returned time is for pictures only: rules, network and timers keep using real time
    shakeCamera(cam) {
      saved.p.copy(cam.position);
      saved.q.copy(cam.quaternion);
      shook = true;
      const k = trauma * trauma * shake * (api.reduced ? 0.15 : 1),
        w = (a) => Math.sin(t * a) * 0.6 + Math.sin(t * a * 1.73 + 2) * 0.4;
      cam.position.addScaledVector(kick, api.reduced ? 0.2 : 1);
      cam.quaternion.multiply(q.setFromEuler(e.set(w(31) * 0.035 * k, w(27) * 0.035 * k, w(23) * 0.05 * k)));
      cam.updateMatrixWorld();
    },
    restoreCamera(cam) {
      if (shook) {
        cam.position.copy(saved.p);
        cam.quaternion.copy(saved.q);
        shook = false;
      }
    },
  };
  return api;
}

export const spring = (stiff = 120, damp = 14, value = 0) => ({
  value,
  speed: 0,
  step(target, dt) {
    for (let i = 0; i < 2; i++) {
      this.speed += ((stiff * (target - this.value) - damp * this.speed) * dt) / 2;
      this.value += (this.speed * dt) / 2;
    }
    return this.value;
  },
});

// Follows like a held camera: a little late, a little wider when fast, never through the ground.
export function chaseCamera(
  camera,
  { distance = 5, height = 2, lookUp = 1.2, lag = 5, fov = camera.fov, wide = 12, topSpeed = 10, floor } = {},
) {
  const want = new THREE.Vector3(),
    eye = new THREE.Vector3(),
    aim = new THREE.Vector3();
  let first = true;
  return (dt, target, yaw, speed = 0) => {
    const k = clamp(speed / topSpeed);
    want.set(
      target.x - Math.sin(yaw) * distance * (1 + k * 0.15),
      target.y + height,
      target.z - Math.cos(yaw) * distance * (1 + k * 0.15),
    );
    if (first) {
      eye.copy(want);
      aim.copy(target);
      first = false;
    }
    eye.lerp(want, 1 - Math.exp(-lag * dt));
    aim.lerp(want.set(target.x, target.y + lookUp, target.z), 1 - Math.exp(-lag * 2.2 * dt));
    if (floor) eye.y = Math.max(eye.y, floor(eye.x, eye.z) + 0.4);
    camera.position.copy(eye);
    camera.lookAt(aim);
    const f = fov + wide * k;
    if (Math.abs(camera.fov - f) > 0.05) {
      camera.fov += (f - camera.fov) * Math.min(1, dt * 3);
      camera.updateProjectionMatrix();
    }
  };
}

// Forgiving jump: works just after leaving a ledge, and remembers a press just before landing. Changes gameplay, so ask first.
export const jumpHelper = ({ late = 0.1, early = 0.1 } = {}) => {
  let ground = 9,
    press = 9;
  return {
    press() {
      press = 0;
    },
    update(dt, onGround) {
      ground = onGround ? 0 : ground + dt;
      press += dt;
      if (ground <= late && press <= early) {
        ground = press = 9;
        return true;
      }
      return false;
    },
  };
};
