// Sea or lake. The same wave function moves the picture and floats the boats.
//   const sea = createWater({ stage, size: 400 }); scene.add(sea.mesh); sea.update(dt); sea.float(boat, 4, 2)
import * as THREE from "three";

export function createWater({
  stage,
  size = 300,
  segments = 200,
  waves = 1,
  deep = "#0b3440",
  shallow = "#3f8f8a",
  bottom,
  seed = 0,
} = {}) {
  const W = [
    [1, 0.2, 17, 0.32],
    [0.6, 0.8, 9.5, 0.17],
    [-0.3, 1, 5.3, 0.085],
    [0.9, -0.5, 3.1, 0.045],
  ].map(([x, z, L, a], i) => {
    const l = Math.hypot(x, z),
      k = 6.2832 / L;
    return { x: x / l, z: z / l, k, a: a * waves, w: Math.sqrt(9.81 * k), p: seed + i * 1.7 };
  });
  const U = {
    t: { value: 0 },
    deep: { value: new THREE.Color(deep) },
    shallow: { value: new THREE.Color(shallow) },
    zenith: stage.skyUniforms.zenith,
    horizon: stage.skyUniforms.horizon,
    sunDir: stage.skyUniforms.sunDir,
    sunColor: stage.skyUniforms.sunColor,
    fogColor: { value: stage.horizon },
    haze: { value: stage.look.haze },
  };
  const g = new THREE.PlaneGeometry(size, size, segments, segments);
  g.rotateX(-Math.PI / 2);
  const depth = new Float32Array(g.attributes.position.count).fill(20);
  if (bottom)
    for (let i = 0; i < depth.length; i++)
      depth[i] = -bottom(g.attributes.position.getX(i), g.attributes.position.getZ(i));
  g.setAttribute("aDepth", new THREE.BufferAttribute(depth, 1));
  const f = (n) => n.toFixed(5);
  const m = new THREE.ShaderMaterial({
    uniforms: U,
    transparent: !!bottom,
    toneMapped: false,
    vertexShader: `uniform float t; attribute float aDepth; varying vec3 vP, vN; varying float vD, vCrest;
      void main(){ vec3 p = position; vec2 q = (modelMatrix * vec4(p, 1.)).xz; vec3 n = vec3(0., 1., 0.); vCrest = 0.; float calm = smoothstep(-.2, 2.5, aDepth);
      ${W.map((w) => `{ float a = ${f(w.k)} * dot(vec2(${f(w.x)}, ${f(w.z)}), q) - ${f(w.w)} * t + ${f(w.p)}, s = sin(a), c = cos(a), A = ${f(w.a)} * calm; p.y += A * s; p.xz += vec2(${f(w.x)}, ${f(w.z)}) * A * c * .7; n.xz -= vec2(${f(w.x)}, ${f(w.z)}) * A * ${f(w.k)} * c; vCrest += A * s; }`).join("\n")}
      vD = aDepth; vN = n; vec4 P = modelMatrix * vec4(p, 1.); vP = P.xyz; gl_Position = projectionMatrix * viewMatrix * P; }`,
    fragmentShader: `uniform float t, haze; uniform vec3 deep, shallow, zenith, horizon, sunDir, sunColor, fogColor; varying vec3 vP, vN; varying float vD, vCrest;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      float r(vec2 p){ return n2(p * 1.7 + t * vec2(.5, .3)) + n2(p * 3.6 - t * vec2(.4, .6)) * .5 + n2(p * 8. + t * .9) * .22; }
      void main(){ vec3 V = normalize(cameraPosition - vP); float dist = length(cameraPosition - vP), e = .08, k = .16 / (1. + dist * .07);
        vec3 N = normalize(normalize(vN) + vec3(r(vP.xz) - r(vP.xz + vec2(e, 0.)), 0., r(vP.xz) - r(vP.xz + vec2(0., e))) * k / e * .5);
        float F = .02 + .98 * pow(1. - max(dot(N, V), 0.), 5.); vec3 R = reflect(-V, N); R.y = abs(R.y);
        vec3 sky = mix(horizon, zenith, pow(R.y, .45)); float s = max(dot(R, sunDir), 0.);
        sky += sunColor * (pow(s, 900.) * 22. + pow(s, 60.) * .5) * step(0., sunDir.y);
        float clear = exp(-max(vD, 0.) * .55); float light = .25 + .75 * clamp(sunDir.y * 1.6, 0., 1.);
        vec3 body = mix(deep, shallow, clamp(clear + max(vCrest, 0.) * .5, 0., 1.)) * light * (.6 + sunColor * .6);
        vec3 col = mix(body, sky, F);
        float edge = (1. - smoothstep(.05, .55 + sin(t * .9 + vP.x * .3) * .15, vD)), foam = max(edge, smoothstep(.4, .66, vCrest) * .8 / (1. + dist * .03)) * smoothstep(.42, .75, r(vP.xz * 2.4) * .62);
        col = mix(col, (horizon * .5 + sunColor * .6) * light + .05, foam * .85);
        float fog = 1. - exp(-haze * haze * dist * dist); col = mix(col, fogColor, fog);
        gl_FragColor = vec4(col, ${bottom ? "clamp(1. - clear * .85 + F + foam, 0., 1.)" : "1."}); }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = "kit-water";
  mesh.userData.keep = true;
  const heightAt = (x, z) =>
    W.reduce(
      (y, w) => y + w.a * Math.sin(w.k * (w.x * x + w.z * z) - w.w * U.t.value + w.p),
      mesh.position.y,
    );
  const T = new THREE.Quaternion(),
    E = new THREE.Euler();
  return {
    mesh,
    heightAt,
    update(dt) {
      U.t.value += dt;
      U.haze.value = stage.look.haze;
    },
    float(o, length = 3, width = 1.5, draft = 0) {
      const c = Math.cos(o.rotation.y),
        s = Math.sin(o.rotation.y),
        h = (l, w) => heightAt(o.position.x + s * l + c * w, o.position.z + c * l - s * w),
        a = h(length / 2, 0),
        b = h(-length / 2, 0),
        p = h(0, width / 2),
        q = h(0, -width / 2);
      const y = o.rotation.y;
      o.position.y += ((a + b + p + q) / 4 - draft - o.position.y) * 0.12;
      E.set(-Math.atan2(a - b, length), y, Math.atan2(p - q, width), "YXZ");
      o.rotation.order = "YXZ";
      o.quaternion.slerp(T.setFromEuler(E), 0.1);
      o.rotation.y = y;
    },
  };
}
