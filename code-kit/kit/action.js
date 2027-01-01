// Plays a combo.js plan on any rigged person, with a weapon that changes shape, ink outlines, trails and bursts.
//   const hero = createActor(model) (or createActor(mannequin()) until you have one);   Mixamo, VRoid/VRM, Unreal and Rigify bone names are found by themselves
//   const act = createAction({ scene, actor: hero, show: plan(EXAMPLE), palette: '#e85bd8', combat });
//   each frame: act.update(seconds, dt);  act.aim(camera, seconds);        or call update(t) with any time to scrub
import * as THREE from "three";
import { clamp } from "./util.js";
import { createTrail, pal } from "./combat.js";
const V = (...a) => new THREE.Vector3(...a),
  Q = () => new THREE.Quaternion();

const BONES = {
  // endings of bone names, lower case, without spaces, dots, dashes or underscores
  hips: ["hips", "pelvis", "jbipchips", "defspine"],
  spine: ["spine", "spine01", "spine1", "jbipcspine"],
  chest: ["spine2", "upperchest", "spine03", "chest", "spine1", "jbipcupperchest", "jbipcchest", "spine02"],
  neck: ["neck", "neck01", "jbipcneck"],
  head: ["head", "jbipchead"],
  armR: ["rightarm", "upperarmr", "rightupperarm", "jbiprupperarm", "defupperarmr"],
  foreR: ["rightforearm", "lowerarmr", "rightlowerarm", "jbiprlowerarm", "forearmr", "defforearmr"],
  handR: ["righthand", "handr", "jbiprhand", "defhandr"],
  legR: ["rightupleg", "thighr", "rightupperleg", "jbiprupperleg", "defthighr"],
  shinR: ["rightleg", "calfr", "rightlowerleg", "shinr", "jbiprlowerleg", "defshinr"],
  footR: ["rightfoot", "footr", "jbiprfoot", "deffootr"],
};
for (const k of ["arm", "fore", "hand", "leg", "shin", "foot"])
  BONES[k + "L"] = BONES[k + "R"].map((n) =>
    n.replace("right", "left").replace("jbipr", "jbipl").replace(/r$/, "l").replace("upperarl", "upperarm"),
  );
export function findBones(root) {
  const all = {};
  root.traverse((o) => {
    const n = o.name
      .toLowerCase()
      .replace(/^.*[:|]/, "")
      .replace(/^mixamorig\d*/, "")
      .replace(/[\s._-]/g, "");
    all[n] ??= o;
  });
  const out = {},
    miss = [];
  for (const k in BONES) {
    const hit =
      BONES[k].find((n) => all[n]) ||
      Object.keys(all).find((a) => BONES[k].some((n) => n.length > 4 && a.endsWith(n)));
    if (hit) out[k] = all[hit];
    else miss.push(k);
  }
  if (out.chest === out.spine) delete out.chest;
  const need = miss.filter((k) => !["spine", "chest", "neck"].includes(k));
  if (need.length)
    throw new Error(
      `These bones were not found: ${need.join(", ")}. Pass them yourself: createActor(model, { bones: { ${need[0]}: object } })`,
    );
  return out;
}

export function createActor(root, { bones = findBones(root), facing = V(0, 0, 1) } = {}) {
  root.updateMatrixWorld(true);
  const rest = {},
    P = (o) => o.getWorldPosition(V()),
    inv = root.matrixWorld.clone().invert(),
    at = (o) => P(o).applyMatrix4(inv);
  root.traverse((o) => {
    rest[o.uuid] = [o.position.clone(), o.quaternion.clone()];
  }); // everything is measured in the rest pose, in the model's own space
  const R = at(bones.armR),
    L = at(bones.armL),
    hip = at(bones.hips),
    head = at(bones.head),
    foot = Math.min(at(bones.footR).y, at(bones.footL).y),
    right = R.clone().sub(L).setY(0).normalize(),
    fwd = V(0, 1, 0).cross(right).normalize();
  if (fwd.dot(facing) < 0 && Math.abs(fwd.dot(facing)) > 0.7) fwd.negate();
  right.crossVectors(fwd, V(0, 1, 0));
  const arm = at(bones.foreR).distanceTo(R) + at(bones.handR).distanceTo(at(bones.foreR)),
    leg = at(bones.shinR).distanceTo(at(bones.legR)) + at(bones.footR).distanceTo(at(bones.shinR)),
    tall = (head.y - foot) * 1.14,
    rootQ = Q(),
    W = (o) => o.getWorldQuaternion(Q()),
    frame = new THREE.Matrix4().makeBasis(right.clone().negate(), V(0, 1, 0), fwd),
    basis = Q().setFromRotationMatrix(frame); // basis turns "left, up, forward" into the model's space
  root.traverse((o) => {
    if (!/index|middle|ring|pinky|little|thumb/i.test(o.name) || !o.parent || !rest[o.uuid] || o.isMesh)
      return;
    const c = o.children.find((x) => x.isBone || x.type === "Object3D"),
      d = c ? at(c).sub(at(o)).normalize() : null;
    if (!d || !isFinite(d.x)) return;
    const a = d.cross(V(0, -1, 0));
    if (a.length() < 0.2) return;
    const q = W(root).invert().multiply(W(o));
    rest[o.uuid][1] = rest[o.uuid][1].clone().multiply(
      q
        .clone()
        .invert()
        .multiply(Q().setFromAxisAngle(a.normalize(), /thumb/i.test(o.name) ? 0.45 : 1.15))
        .multiply(q),
    );
  }); // fingers close round the grip; palms face down in the rest pose
  const restQ = {};
  for (const k in bones) restQ[k] = W(root).invert().multiply(W(bones[k]));
  const setWorld = (o, q) => {
      o.parent.updateWorldMatrix(true, false);
      o.quaternion.copy(W(o.parent).invert().multiply(q));
      o.updateWorldMatrix(false, false);
    },
    turn = (o, from, to) =>
      setWorld(o, Q().setFromUnitVectors(from.normalize(), to.normalize()).multiply(W(o)));
  function limb(a, b, c, goal, pole) {
    for (const o of [a, b, c]) o.updateWorldMatrix(true, false);
    const A = P(a),
      l1 = P(b).distanceTo(A),
      l2 = P(c).distanceTo(P(b)),
      d = goal.clone().sub(A),
      D = clamp(d.length(), Math.abs(l1 - l2) + 1e-4, (l1 + l2) * 0.999);
    d.normalize();
    const k = (l1 * l1 + D * D - l2 * l2) / (2 * D),
      h = Math.sqrt(Math.max(0, l1 * l1 - k * k)),
      n = pole.clone().addScaledVector(d, -pole.dot(d)).normalize(),
      mid = A.clone().addScaledVector(d, k).addScaledVector(n, h),
      end = A.clone().addScaledVector(d, D);
    turn(a, P(b).sub(P(a)), mid.sub(P(a)));
    b.updateWorldMatrix(true, false);
    c.updateWorldMatrix(true, false);
    turn(b, P(c).sub(P(b)), end.sub(P(b)));
    c.updateWorldMatrix(true, false);
  }
  const api = {
    root,
    bones,
    tall,
    arm,
    leg,
    right,
    fwd,
    // s is one moment from show.at(). place is where the combo starts, yaw which way it goes.
    pose(s, { place = V(), yaw = 0 } = {}) {
      root.traverse((o) => {
        const r = rest[o.uuid];
        if (r) {
          o.position.copy(r[0]);
          o.quaternion.copy(r[1]);
        }
      });
      const scale = root.getWorldScale(V()).x,
        face = Q().setFromAxisAngle(V(0, 1, 0), yaw + s.spin),
        base = Q()
          .setFromUnitVectors(V(0, 0, 1), fwd)
          .invert(),
        H = tall * scale,
        lg = leg * scale,
        ar = arm * scale;
      const out = V(0, 0, s.z * H)
        .applyAxisAngle(V(0, 1, 0), yaw)
        .add(place);
      root.parent ? root.position.copy(root.parent.worldToLocal(out.clone())) : root.position.copy(out);
      root.quaternion.copy(face.clone().multiply(base));
      root.position.y -= foot * scale * 0;
      root.updateMatrixWorld(true);
      const to = (v, q = face) => V(-v[0], v[1], v[2]).applyQuaternion(q),
        euler = (e, q) => q.clone().multiply(Q().setFromEuler(new THREE.Euler(e[0], e[1], e[2], "YXZ"))),
        up = out.clone().add(V(0, s.y * H, 0)),
        ground = foot * scale + out.y;
      const spinQ = Q().setFromAxisAngle(V(1, 0, 0), s.flip),
        bodyQ = euler(s.body, face.clone().multiply(spinQ)),
        chestQ = euler(s.chest, bodyQ),
        delta = (q) =>
          q.clone().multiply(
            W(root)
              .clone()
              .multiply(Q().setFromUnitVectors(V(0, 0, 1), fwd))
              .invert(),
          ); // how far a part has turned from standing straight
      const hipAt = up
          .clone()
          .setY(up.y + (hip.y - foot) * scale + foot * scale)
          .add(to(s.hips).multiplyScalar(lg)),
        set = (k, q) => bones[k] && setWorld(bones[k], delta(q).multiply(W(root)).multiply(restQ[k]));
      bones.hips.position.copy(bones.hips.parent.worldToLocal(hipAt.clone()));
      set("hips", euler([s.body[0] * 0.45, s.body[1], s.body[2]], face.clone().multiply(spinQ)));
      const half = bodyQ.clone().slerp(chestQ, 0.5);
      set("spine", bones.chest ? half : chestQ);
      set("chest", chestQ);
      const look = euler(
        [clamp(s.body[0] + s.chest[0], -0.5, 0.5) * 0.25, clamp(s.body[1] + s.chest[1], -1, 1) * 0.15, 0],
        face.clone().multiply(spinQ),
      );
      set("neck", chestQ.clone().slerp(look, 0.5));
      set("head", look);
      root.updateMatrixWorld(true);
      const flipAt = (v) => V(-v[0], v[1], v[2]).applyQuaternion(face.clone().multiply(spinQ));
      for (const d of ["R", "L"]) {
        const side = d === "R" ? 1 : -1,
          hx = P(bones.hips),
          base_ =
            s.flip % 6.2832 > 0.01 || s.air
              ? hx
                  .clone()
                  .add(flipAt([0, (-(hip.y - foot) * scale) / lg - s.hips[1], 0]).multiplyScalar(lg))
                  .add(flipAt(s["F" + d]).multiplyScalar(lg))
              : V(out.x, ground + s.y * H, out.z).add(to(s["F" + d]).multiplyScalar(lg));
        const toe = flipAt([side * 0.25, 0.1, 1]);
        limb(bones["leg" + d], bones["shin" + d], bones["foot" + d], base_, toe);
        const flat = W(root).multiply(restQ["foot" + d]),
          fl = s.air
            ? Q()
                .setFromAxisAngle(to([1, 0, 0]), 0.5)
                .multiply(spinQ.clone())
            : Q();
        setWorld(
          bones["foot" + d],
          (s.air
            ? face
                .clone()
                .multiply(spinQ)
                .multiply(Q().setFromAxisAngle(V(1, 0, 0), 0.5))
                .multiply(face.clone().invert())
            : fl
          ).multiply(flat),
        );
      }
      const air = face.clone().multiply(spinQ);
      for (const d of ["R", "L"]) {
        const side = d === "R" ? 1 : -1,
          sh = P(bones["arm" + d]),
          goal = sh.clone().add(V(-s[d][0], s[d][1], s[d][2]).applyQuaternion(air).multiplyScalar(ar)),
          pole = V(-side * 0.55, -0.75, -0.5).applyQuaternion(air);
        limb(bones["arm" + d], bones["fore" + d], bones["hand" + d], goal, pole);
      }
      const grip = (d, dir) => {
        const h = bones["hand" + d];
        h.updateWorldMatrix(true, false);
        const a = P(h)
            .sub(P(bones["fore" + d]))
            .normalize(),
          want = V(-dir[0], dir[1], dir[2]).applyQuaternion(air).normalize();
        return { at: P(h).addScaledVector(a, ar * 0.13), dir: want, arm: a };
      };
      root.updateMatrixWorld(true);
      return {
        R: grip("R", s.blade),
        L: grip("L", s.blade2),
        chest: P(bones.chest || bones.spine || bones.hips),
        at: out,
        H,
        yaw: yaw + s.spin,
      };
    },
  };
  return api;
}

// A plain jointed figure to work with until the real character is ready. Mixamo bone names.
export function mannequin({ tall = 1.7, color = "#e9e6e0", dark = "#23232a" } = {}) {
  const g = new THREE.Group(),
    m = [color, dark].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 })),
    B = {},
    k = tall / 1.7,
    bone = (n, p, x, y, z) => {
      const o = new THREE.Bone();
      o.name = "mixamorig:" + n;
      o.position.set(x * k, y * k, z * k);
      (B[p] || g).add(o);
      B[n] = o;
      return o;
    },
    put = (n, geo, c, x = 0, y = 0, z = 0) => {
      const q = new THREE.Mesh(geo, m[c]);
      q.position.set(x * k, y * k, z * k);
      q.castShadow = true;
      B[n].add(q);
      return q;
    },
    cap = (r, l) => new THREE.CapsuleGeometry(r * k, Math.max(0.001, l - r * 1.2) * k, 6, 16);
  bone("Hips", "", 0, 0.94, 0);
  bone("Spine", "Hips", 0, 0.12, 0);
  bone("Spine2", "Spine", 0, 0.18, 0);
  bone("Neck", "Spine2", 0, 0.22, 0);
  bone("Head", "Neck", 0, 0.09, 0);
  put("Hips", new THREE.SphereGeometry(0.135 * k, 24, 16), 1).scale.set(1.1, 0.85, 0.85);
  put("Spine", cap(0.1, 0.24), 0, 0, 0.06).scale.z = 0.8;
  put("Spine2", new THREE.SphereGeometry(0.16 * k, 24, 16), 0, 0, 0.08).scale.set(1.08, 1.05, 0.75);
  put("Neck", cap(0.045, 0.14), 1, 0, 0.03);
  put("Head", new THREE.SphereGeometry(0.115 * k, 28, 20), 0, 0, 0.1, 0.01).scale.set(0.88, 1.15, 1);
  put("Head", new THREE.BoxGeometry(0.15 * k, 0.028 * k, 0.05 * k), 1, 0, 0.11, 0.1);
  for (const [s, x] of [
    ["Right", -1],
    ["Left", 1],
  ]) {
    bone(s + "Arm", "Spine2", x * 0.19, 0.16, 0);
    bone(s + "ForeArm", s + "Arm", x * 0.27, 0, 0);
    bone(s + "Hand", s + "ForeArm", x * 0.25, 0, 0);
    for (const [n, r, l, c] of [
      ["Arm", 0.05, 0.27, 0],
      ["ForeArm", 0.042, 0.25, 1],
    ]) {
      put(s + n, cap(r, l), c, (x * l) / 2).rotation.z = Math.PI / 2;
    }
    put(s + "Hand", new THREE.SphereGeometry(0.05 * k, 16, 12), 0, x * 0.045).scale.set(1.2, 0.6, 0.9);
    bone(s + "UpLeg", "Hips", x * 0.095, -0.05, 0);
    bone(s + "Leg", s + "UpLeg", 0, -0.42, 0);
    bone(s + "Foot", s + "Leg", 0, -0.4, 0);
    put(s + "UpLeg", cap(0.07, 0.42), 0, 0, -0.21);
    put(s + "Leg", cap(0.055, 0.4), 1, 0, -0.2);
    put(s + "Foot", new THREE.BoxGeometry(0.095 * k, 0.07 * k, 0.24 * k), 1, 0, -0.035, 0.05);
  }
  return g;
}

// Blade outlines along the length: [height, half width, half thickness], all with the same number of points, so one can turn into another. Add your own shapes.
export const BLADES = {
  slim: [
    [0, 0.012, 0.01],
    [0.03, 0.055, 0.02],
    [0.05, 0.02, 0.01],
    [0.3, 0.021, 0.007],
    [0.7, 0.019, 0.006],
    [0.98, 0.014, 0.004],
    [1.04, 0.001, 0.001],
  ],
  great: [
    [0, 0.03, 0.02],
    [0.04, 0.16, 0.045],
    [0.08, 0.13, 0.03],
    [0.4, 0.15, 0.026],
    [1, 0.16, 0.022],
    [1.42, 0.15, 0.016],
    [1.66, 0.002, 0.001],
  ],
  twin: [
    [0, 0.012, 0.01],
    [0.02, 0.06, 0.018],
    [0.035, 0.03, 0.01],
    [0.12, 0.034, 0.009],
    [0.24, 0.026, 0.007],
    [0.34, 0.014, 0.004],
    [0.4, 0.001, 0.001],
  ],
};
const BEND = { slim: 0.055, great: 0, twin: 0.02 };
export function createBlade({ palette = "dusk", tall = 1.7, shapes = BLADES, off = false } = {}) {
  // morph targets, so engines and exporters understand it
  const names = Object.keys(shapes),
    N = 28,
    S = 8,
    fine = (sh) =>
      Array.from({ length: N }, (_, i) => {
        const x = (i / (N - 1)) * (sh.length - 1),
          a = Math.min(sh.length - 2, x | 0),
          k = x - a;
        return sh[a].map((v, j) => v + (sh[a + 1][j] - v) * k);
      }),
    points = (n) => {
      const F = fine(shapes[n]),
        top = F.at(-1)[0],
        P = [];
      for (const [y, w, d] of F)
        for (let j = 0; j < S; j++) {
          const a = (j / S) * Math.PI * 2,
            c = Math.cos(a),
            s = Math.sin(a),
            r = 1 / (Math.abs(c) + Math.abs(s));
          P.push(c * r * w * tall * 0.6, (y + 0.0) * tall * 0.6, s * r * d * tall * 0.6 + 0);
          P[P.length - 3] += (BEND[n] || 0) * (y / top) ** 2 * tall * 0.6;
        }
      return P;
    }; // a diamond section, with a slight curve for thin blades
  const I = [],
    U = [];
  for (let i = 0; i < N; i++)
    for (let j = 0; j < S; j++) {
      U.push(j / S, i / (N - 1));
      if (i < N - 1) {
        const a = i * S + j,
          b = i * S + ((j + 1) % S);
        I.push(a, b, a + S, b, b + S, a + S);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(points(names[0]), 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  g.morphAttributes.position = names.slice(1).map((n) => {
    const a = new THREE.Float32BufferAttribute(points(n), 3);
    a.name = n;
    return a;
  });
  const C = pal(palette).map((h) => new THREE.Color(h)),
    u = {
      A: { value: C[0] },
      B: { value: C[1] },
      time: { value: 0 },
      heat: { value: 0 },
      show: { value: 1 },
    },
    mat = new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader:
        "varying vec2 vUv; varying vec3 vN, vE; varying float vX;\n#include <morphtarget_pars_vertex>\nvoid main(){ vUv = uv; vec3 objectNormal = normal; vec3 transformed = position;\n#include <morphinstance_vertex>\n#include <morphtarget_vertex>\n vX = cos(uv.x * 6.2832); vec4 w = modelMatrix * vec4(transformed, 1.); vN = normalize(mat3(modelMatrix) * normal); vE = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader:
        "varying vec2 vUv; varying vec3 vN, vE; varying float vX; uniform vec3 A, B; uniform float time, heat, show; float h(float x){ return fract(sin(x * 91.7) * 4375.5); } float n(float x){ float i = floor(x), f = fract(x); return mix(h(i), h(i + 1.), f * f * (3. - 2. * f)); } void main(){ float edge = smoothstep(.55, 1., abs(vX)), rim = pow(1. - abs(dot(normalize(vN), normalize(vE))), 1.6), flow = n(vUv.y * 9. - time * 5.) * n(vUv.y * 23. - time * 9. + vX), a = (.3 + .5 * edge + .3 * rim + .4 * flow + heat * .6) * show; vec3 c = mix(A * (.75 + flow * .8), B * 1.5, clamp(pow(edge, 3.) * .8 + heat * .5 + flow * .2, 0., 1.)); gl_FragColor = vec4(c * min(a, 1.4), min(a, 1.) * .55); if (show < .01) discard; }",
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
  const mesh = new THREE.Mesh(g, mat),
    base = new THREE.Object3D(),
    tip = new THREE.Object3D(),
    ends = Object.fromEntries(names.map((n) => [n, shapes[n].at(-1)[0] * tall * 0.6]));
  mesh.name = "blade";
  mesh.frustumCulled = false;
  mesh.userData.keep = true;
  mesh.renderOrder = 3;
  mesh.add(base, tip);
  mesh.morphTargetInfluences ||= names.slice(1).map(() => 0);
  mesh.visible = !off;
  return {
    mesh,
    base,
    tip,
    uniforms: u,
    set(w, { time = 0, heat = 0, show = 1 } = {}) {
      names.slice(1).forEach((n, i) => {
        mesh.morphTargetInfluences[i] = w[n] || 0;
      });
      const len = names.reduce((a, n) => a + (w[n] || 0) * ends[n], 0);
      tip.position.y = len * 0.97;
      base.position.y = len * 0.35;
      u.time.value = time;
      u.heat.value = heat;
      u.show.value = show;
      mesh.visible = show > 0.01;
    },
  };
}

// Flat color steps, a cool shade side and an ink line that keeps its width on screen. Works on rigged and plain meshes.
//   const ink = toon(model, { line: 2.2 });   ink.undo();
export function toon(root, { steps = 3, line = 2, ink = "#16131c", shade = "#8d86b8", rim = 0.25 } = {}) {
  const grad = new THREE.DataTexture(
    new Uint8Array(steps).map((_, i) => (255 * (i + 1)) / steps),
    steps,
    1,
    THREE.RedFormat,
  );
  grad.minFilter = grad.magFilter = THREE.NearestFilter;
  grad.needsUpdate = true;
  const old = [],
    hulls = [],
    size = { value: new THREE.Vector2(1280, 720) },
    meshes = [];
  root.traverse((o) => o.isMesh && !o.userData.keep && !o.userData.ink && meshes.push(o));
  for (const o of meshes) {
    old.push([o, o.material]);
    const conv = (m) => {
      if (m.transparent && m.opacity < 0.9) return m;
      const t = new THREE.MeshToonMaterial({
        color: m.color,
        map: m.map,
        normalMap: m.normalMap,
        alphaMap: m.alphaMap,
        alphaTest: m.alphaTest,
        side: m.side,
        gradientMap: grad,
        emissive: m.emissive,
        emissiveMap: m.emissiveMap,
      });
      t.name = m.name;
      t.onBeforeCompile = (s) => {
        s.uniforms.shadeC = { value: new THREE.Color(shade) };
        s.fragmentShader =
          "uniform vec3 shadeC;\n" +
          s.fragmentShader.replace(
            "#include <opaque_fragment>",
            `float l_ = clamp(dot(reflectedLight.directDiffuse, vec3(.333)) / max(dot(diffuseColor.rgb, vec3(.333)), .02), 0., 1.); outgoingLight = mix(outgoingLight * 1., outgoingLight * mix(shadeC * 1.35, vec3(1.), smoothstep(.15, .5, l_)), 1.); outgoingLight += diffuseColor.rgb * step(.72, 1. - abs(dot(normalize(vViewPosition), normal))) * ${rim.toFixed(2)} * smoothstep(.1, .5, l_);\n#include <opaque_fragment>`,
          );
      };
      return t;
    };
    o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
    const m = new THREE.MeshBasicMaterial({ color: ink, side: THREE.BackSide, toneMapped: false });
    m.onBeforeCompile = (s) => {
      s.uniforms.px = size;
      s.vertexShader =
        "uniform vec2 px;\n" +
        s.vertexShader
          .replace("#include <common>", "#include <common>\n#ifndef USE_SKINNING\n#endif")
          .replace(
            "#include <project_vertex>",
            `#include <project_vertex>\n vec3 n_ = normal;\n#ifdef USE_SKINNING\n mat4 sk_ = skinWeight.x * getBoneMatrix(skinIndex.x) + skinWeight.y * getBoneMatrix(skinIndex.y) + skinWeight.z * getBoneMatrix(skinIndex.z) + skinWeight.w * getBoneMatrix(skinIndex.w); n_ = (bindMatrixInverse * sk_ * bindMatrix * vec4(n_, 0.)).xyz;\n#endif\n vec4 c_ = projectionMatrix * vec4(normalize(normalMatrix * n_), 0.); gl_Position.xy += normalize(c_.xy + 1e-5) * ${line.toFixed(2)} * 2. / px * gl_Position.w * clamp(6. / gl_Position.w, .35, 1.);`,
          );
    }; // pushed out in screen pixels, a little thinner far away
    let h;
    if (o.isSkinnedMesh) {
      h = new THREE.SkinnedMesh(o.geometry, m);
      h.bind(o.skeleton, o.bindMatrix);
      h.morphTargetInfluences = o.morphTargetInfluences;
      h.morphTargetDictionary = o.morphTargetDictionary;
    } else h = new THREE.Mesh(o.geometry, m);
    h.userData.ink = h.userData.keep = true;
    h.frustumCulled = o.frustumCulled;
    h.castShadow = false;
    h.onBeforeRender = (r) => r.getDrawingBufferSize(size.value);
    o.add(h);
    if (o.isSkinnedMesh) {
      h.position.set(0, 0, 0);
    }
    hulls.push(h);
  }
  return {
    hulls,
    undo() {
      old.forEach(([o, m]) => {
        o.material = m;
      });
      hulls.forEach((h) => {
        h.removeFromParent();
        h.material.dispose();
      });
    },
  };
}

// Plain studio for showing a character: dark gradient behind, nothing on the floor but a soft contact shadow.
export function studio(scene, { top = "#17171b", bottom = "#4a4a52", radius = 0.7, dark = 0.62 } = {}) {
  const u = { A: { value: new THREE.Color(top) }, B: { value: new THREE.Color(bottom) } },
    sky = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: u,
        depthTest: false,
        depthWrite: false,
        vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 1., 1.); }",
        fragmentShader:
          "varying vec2 v; uniform vec3 A, B; void main(){ float d = fract(sin(dot(gl_FragCoord.xy, vec2(12.9, 78.2))) * 43758.5) / 255.; gl_FragColor = vec4(mix(B, A, smoothstep(0., .9, v.y)) + d, 1.); }",
      }),
    );
  sky.frustumCulled = false;
  sky.renderOrder = -20;
  sky.userData.keep = true;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d"),
    g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, `rgba(0,0,0,${dark})`);
  g.addColorStop(0.45, `rgba(0,0,0,${dark * 0.5})`);
  g.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const blob = (r) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          map: new THREE.CanvasTexture(c),
          transparent: true,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      m.scale.setScalar(r);
      m.renderOrder = -1;
      m.userData.keep = true;
      scene.add(m);
      return m;
    },
    body = blob(radius),
    feet = [blob(radius * 0.38), blob(radius * 0.38)];
  scene.add(sky);
  return {
    sky,
    follow(actor, floor = 0) {
      const p = V();
      actor.bones.hips.getWorldPosition(p);
      const h = Math.max(0, p.y - floor - actor.leg * 0.8);
      body.position.set(p.x, floor + 0.004, p.z);
      body.material.opacity = 0.8 / (1 + h * 1.6);
      body.scale.setScalar(radius * (1 + h * 0.35));
      ["footR", "footL"].forEach((k, i) => {
        actor.bones[k].getWorldPosition(p);
        const d = Math.max(0, p.y - floor - 0.1);
        feet[i].position.set(p.x, floor + 0.006 + i * 0.001, p.z);
        feet[i].material.opacity = Math.exp(-d * 9);
      });
    },
  };
} // fades and widens as the feet leave the floor

export function createAction({
  scene,
  actor,
  show,
  palette = "dusk",
  combat,
  place = V(),
  yaw = 0,
  flash = true,
  onEvent,
} = {}) {
  const P = pal(palette),
    R = createBlade({ palette: P, tall: actor.tall }),
    L = createBlade({ palette: P, tall: actor.tall, off: true }),
    trail = [R, L].map((b) => {
      scene.add(b.mesh);
      return createTrail({ scene, base: b.base, tip: b.tip, palette: P, life: 0.3 });
    });
  let was = null,
    fresh = true;
  const up = V(0, 1, 0),
    casts = [];
  const BURST = (n, k1) => [
      { kind: "sparks", name: "sparkle", at: 0, life: 0.65, n, k1 },
      { kind: "shell", name: "pop", at: 0, life: 0.16, size: k1 * 0.13 },
    ],
    SLAM = [
      { kind: "shell", name: "flash", at: 0, life: 0.24, size: 0.9 },
      { kind: "ring", name: "ring", at: 0, life: 0.7, pos: [0, 0.02, 0], size: 3, k1: 1 },
      { kind: "sparks", name: "sparks", at: 0, life: 0.9, n: 90, k1: 3 },
      { kind: "smoke", name: "dust", at: 0.02, life: 0.9, n: 12, k1: 1.7 },
      { kind: "gash", name: "crack", at: 0, life: 1.6, size: [2.2, 1, 2.2], yaw: 0.6 },
    ],
    PILLAR = [
      { kind: "beam", name: "pillar", at: 0, life: 1, size: [0.42, 7, 0.42], k2: 1.5 },
      { kind: "pillar", name: "flames", at: 0.1, life: 0.9, size: [0.8, 1.9, 0.8] },
      { kind: "ring", name: "ring", at: 0.15, life: 0.8, pos: [0, 0.02, 0], size: 3.4, k1: 1.2 },
    ];
  const fx = (layers, at, hits = [], k = actor.tall / 1.7) =>
    combat &&
    casts.push(
      combat.cast(
        { length: Math.max(...layers.map((l) => l.at + l.life)), layers, hits, phases: [] },
        { at, palette: P, yaw, scale: k, seed: casts.length + 2 },
      ),
    );
  const api = {
    blades: [R, L],
    trail,
    last: null,
    impact: 0,
    update(t, dt = 0) {
      const s = show.at(t),
        g = actor.pose(s, { place, yaw }),
        twin = s.shape.twin;
      for (const [b, h, d] of [
        [R, g.R, 1],
        [L, g.L, twin],
      ]) {
        b.mesh.position.copy(h.at);
        const y = h.dir,
          side = h.arm.clone().cross(y);
        if (side.lengthSq() < 1e-4) side.set(1, 0, 0).cross(y);
        side.normalize();
        b.mesh.quaternion.setFromRotationMatrix(
          new THREE.Matrix4().makeBasis(side.clone().cross(y).negate(), y, side),
        );
        b.set(s.shape, { time: t, heat: s.changing * 0.9 + (s.frozen ? 0.15 : 0), show: d });
        b.mesh.updateMatrixWorld(true);
      } // the edge faces the way the arm swings
      trail[0].on = s.fast > 0.02 || s.frozen > 0;
      trail[1].on = trail[0].on && twin > 0.5;
      if (dt > 0) for (const q of trail) q.update(s.frozen ? dt * 0.05 : dt);
      if (was !== null && t > was && t - was < 0.5)
        for (const e of show.events)
          if (e.show > was && e.show <= t) {
            const tip = R.tip.getWorldPosition(V()),
              lowTip = tip.clone().setY(place.y + 0.02),
              front = g.at
                .clone()
                .addScaledVector(V(0, 0, 1).applyAxisAngle(up, yaw), g.H * 0.55)
                .setY(place.y + 0.02),
              what = e.type;
            if (what === "hit")
              fx(BURST(24 + 40 * e.power, 0.8 + e.power), R.base.getWorldPosition(V()).lerp(tip, 0.75), [
                { at: 0, pos: [0, 0, 0], power: e.power * 0.6, what: "metal" },
              ]);
            if (what === "slam")
              fx(SLAM, e.move === "plunge" ? lowTip : front, [
                { at: 0, pos: [0, 0, 0], power: e.power, what: "stone" },
              ]);
            if (what === "pillar") fx(PILLAR, lowTip);
            if (what === "change")
              fx(
                [
                  ...BURST(70, 1.3),
                  { kind: "sparks", name: "gather", at: 0, life: 0.4, n: 40, k1: 1.2, k2: 1 },
                ],
                R.base.getWorldPosition(V()),
              );
            if (what === "dash")
              fx(
                [
                  {
                    kind: "streak",
                    name: "dash",
                    at: 0,
                    life: 0.4,
                    pos: [0, actor.tall * 0.5, -0.4],
                    size: [0.7, 1.2, show.at(e.show + 0.45).z * g.H - g.at.z + 1],
                  },
                ],
                g.at,
              );
            onEvent?.(e, tip);
          }
      const hit = show.events.find((e) => e.stop && t >= e.show && t < e.show + Math.min(0.05, e.stop));
      api.impact = flash && hit ? hit.power : 0;
      was = t;
      api.last = { s, g };
      return api.last;
    },
    aim(camera, t, { target, ...o } = {}) {
      const H = actor.tall * actor.root.getWorldScale(V()).y,
        c = show.camera(t, {
          ...(target
            ? { target: target.clone().sub(place).applyAxisAngle(up, -yaw).divideScalar(H).toArray() }
            : {}),
          ...o,
        }),
        w = (a) =>
          V(...a)
            .multiplyScalar(H)
            .applyAxisAngle(up, yaw)
            .add(place);
      camera.position.copy(w(c.eye));
      camera.up.set(0, 1, 0);
      camera.lookAt(w(c.look));
      camera.rotateZ(c.roll);
      if (Math.abs(camera.fov - c.fov) > 0.01) {
        camera.fov = c.fov;
        camera.updateProjectionMatrix();
      }
      return c;
    },
    reset() {
      was = null;
      for (const q of trail) q.update(9);
      casts.splice(0).forEach((c) => c.stop());
    },
  };
  return api;
}
