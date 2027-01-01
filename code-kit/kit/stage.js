// Light, sky, reflections, haze and the camera look, all from one hour of the day and one style.
//   const stage = createStage({ renderer, scene, camera, style: 'realistic', hour: 17 });
//   each frame: stage.render(dt, player.position)      instead of renderer.render(scene, camera)
import * as THREE from "three";
import { style as getStyle } from "./styles.js";
import { clamp, lerp, smooth } from "./util.js";

const QUALITY = {
  low: { samples: 0, ao: false, bloomLevels: 3, shadow: 1024, dpr: 1 },
  medium: { samples: 4, ao: true, bloomLevels: 4, shadow: 2048, dpr: 1.5 },
  high: { samples: 4, ao: true, bloomLevels: 5, shadow: 4096, dpr: 2 },
};

const c = (hex) => new THREE.Color(hex);
// sun height (sin of angle) -> colors
const HOURS = [
  { h: -0.35, zenith: c("#060a18"), horizon: c("#101a30"), sun: c("#8fa8d8"), power: 0.3, sky: 0.9 },
  { h: -0.06, zenith: c("#16254a"), horizon: c("#6a5668"), sun: c("#ff9a66"), power: 0.2, sky: 0.8 },
  { h: 0.1, zenith: c("#3a5f96"), horizon: c("#e0a77a"), sun: c("#ffb070"), power: 0.75, sky: 0.8 },
  { h: 0.4, zenith: c("#3f76bd"), horizon: c("#b9cfe0"), sun: c("#ffe2bd"), power: 1, sky: 1 },
  { h: 1, zenith: c("#2f6bbd"), horizon: c("#b5d2ea"), sun: c("#fff6e6"), power: 1.05, sky: 1.05 },
];

const SKY_FRAG = /* glsl */ `
  varying vec3 vDir; uniform vec3 zenith, horizon, ground, sunDir, sunColor; uniform float clouds, stars, time, disc;
  float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x), mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x), f.y); }
  float f2(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*n2(p); p=p*2.03+7.1; a*=.5; } return s; }
  void main(){
    vec3 d = normalize(vDir); float up = max(d.y, 0.), s = max(dot(d, sunDir), 0.);
    vec3 col = mix(horizon, zenith, pow(up, .45));
    col += sunColor * (pow(s, 8.) * .12 + pow(s, 90.) * .35) * smoothstep(-.12, .1, sunDir.y);
    if (stars > .01 && d.y > 0.) { vec3 g = floor(d * 420.); float r = h2(g.xy + g.z * 13.7); col += 1.4 * stars * step(.9985, r) * vec3(.7,.8,1.) * (.3 + h2(g.yz)) * smoothstep(0.,.25,d.y); }
    if (clouds > .01 && d.y > .015) {
      vec2 p = d.xz / (d.y + .12) * 1.3 + time * .004; float k = f2(p), lit = f2(p + sunDir.xz * .22);
      float m = smoothstep(1. - clouds * .72, 1.12 - clouds * .5, k + .18) * smoothstep(.015, .2, d.y);
      vec3 cc = mix(horizon * 1.05 + sunColor * .28, mix(zenith, horizon, .55) * .72, clamp((lit - .28) * 1.7, 0., 1.));
      col = mix(col, cc, m * .9);
    }
    col += sunColor * disc * smoothstep(.99965, .99985, dot(d, sunDir));
    col = mix(col, ground, (1. - smoothstep(-.18, 0., d.y)));
    gl_FragColor = vec4(col, 1.);
  }`;

const QUAD_VERT = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }";
const AO_FRAG = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 invProj, proj; uniform vec2 px; uniform float radius;
  vec3 pos(vec2 uv){ uv = (floor(uv / px) + .5) * px; float d = texture2D(tDepth, uv).r; vec4 p = invProj * vec4(vec3(uv, d) * 2. - 1., 1.); return p.xyz / p.w; }
  void main(){
    vec2 vUv_ = (floor(vUv / px) + .5) * px; if (texture2D(tDepth, vUv_).r > .99999) { gl_FragColor = vec4(1.); return; }
    vec3 p = pos(vUv_);
    vec3 l = p - pos(vUv_ - vec2(px.x,0.)), r = pos(vUv_ + vec2(px.x,0.)) - p, b = p - pos(vUv_ - vec2(0.,px.y)), t = pos(vUv_ + vec2(0.,px.y)) - p;
    vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
    float a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2831, occ = 0.;
    float rad = min(radius * proj[1][1] * .5 / -p.z, .12);
    for (int i = 0; i < 12; i++) {
      float f = (float(i) + .5) / 12.; a += 2.3999632;
      vec2 o = vec2(cos(a), sin(a)) * f * rad; o.x *= px.x / px.y;
      vec3 v = pos(vUv_ + o) - p; float d2 = dot(v, v);
      occ += max(dot(v, n) - .012 * -p.z * .15 - .008, 0.) / (sqrt(d2) + .001) * (1. - smoothstep(0., radius * 1.6, sqrt(d2)));
    }
    gl_FragColor = vec4(vec3(mix(1., pow(clamp(1. - occ / 12. * 2.4, 0., 1.), 1.3), (1. - smoothstep(40., 90., -p.z)))), 1.);
  }`;
const AO_BLUR = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tMap, tDepth; uniform vec2 px; uniform float near, far;
  float z(vec2 u){ float d = texture2D(tDepth, u).r; return near * far / (far - d * (far - near)); }
  void main(){ float c = z(vUv), s = 0., w = 0.;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec2 u = vUv + vec2(x, y) * px; float k = 1. / (.02 + abs(z(u) - c) / c * 8.); s += texture2D(tMap, u).r * k; w += k; }
    gl_FragColor = vec4(vec3(s / w), 1.); }`;
const DOWN = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tMap; uniform vec2 px; uniform float from, first;
  vec3 t(vec2 o){ return min(texture2D(tMap, vUv + o * px).rgb, vec3(40.)); }
  void main(){ vec3 c = t(vec2(0.)) * .25 + (t(vec2(-1.)) + t(vec2(1.)) + t(vec2(-1.,1.)) + t(vec2(1.,-1.))) * .125 + (t(vec2(2.,0.)) + t(vec2(-2.,0.)) + t(vec2(0.,2.)) + t(vec2(0.,-2.))) * .0625;
    if (first > .5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(from, from * 1.6, l); c /= 1. + max(c.r, max(c.g, c.b)) * .08; }
    gl_FragColor = vec4(c, 1.); }`;
const UP = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tMap; uniform vec2 px;
  void main(){ vec3 c = vec3(0.); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture2D(tMap, vUv + vec2(x, y) * px).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.);
    gl_FragColor = vec4(c / 16., 1.); }`;
const FINAL = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tMap, tAO, tBloom, tDepth; uniform vec2 px, heading; uniform vec3 shadowTint, lightTint, flashColor;
  uniform float exposure, contrast, saturation, bloom, vignette, grain, lens, ao, outline, bands, pixels, speed, flash, time, near, far, heroRadius;
  float z(vec2 u){ float d = texture2D(tDepth, u).r; return near * far / (far - d * (far - near)); }
  vec3 film(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
  void main(){
    vec2 uv = vUv, q = uv - .5;
    uv = .5 + q * (1. - lens * .5 + lens * 2. * dot(q, q));
    if (pixels > 0.) { vec2 g = vec2(pixels * px.y / px.x, pixels); uv = (floor(uv * g) + .5) / g; }
    vec3 col;
    if (speed > .01) {
      float away = smoothstep(heroRadius, heroRadius + .35, length((uv - heading) * vec2(px.y / px.x, 1.))); vec2 step_ = (heading - uv) * speed * away * .012; col = vec3(0.);
      float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
      for (int i = 0; i < 8; i++) col += texture2D(tMap, uv + step_ * (float(i) + j)).rgb; col /= 8.;
    } else col = texture2D(tMap, uv).rgb;
    col *= mix(1., texture2D(tAO, uv).r, ao);
    col += texture2D(tBloom, uv).rgb * bloom;
    col = film(col * exposure * .82);
    float l = dot(col, vec3(.2126, .7152, .0722));
    col *= mix(shadowTint, lightTint, smoothstep(.1, .75, l));
    col = mix(vec3(l), col, saturation);
    col = pow(max(col, 0.), vec3(1. / 2.2));
    col = (col - .5) * contrast + .5;
    if (bands > 0.) { float m = max(max(col.r, max(col.g, col.b)), .001), k = bands < 9. ? (floor(m * bands) + smoothstep(.35, .65, fract(m * bands))) / bands : floor(m * bands + .5) / bands; col *= max(k, .12) / m; }
    if (outline > 0.) { float c = z(uv), e = 0.; vec2 o = px * outline * 1.2;
      e = abs(z(uv + vec2(o.x,0.)) + z(uv - vec2(o.x,0.)) - 2. * c) + abs(z(uv + vec2(0.,o.y)) + z(uv - vec2(0.,o.y)) - 2. * c);
      col *= 1. - smoothstep(.05, .11, e / c) * (1. - smoothstep(60., 150., c)) * .85; }
    col *= 1. - vignette * smoothstep(.25, .85, length(q * vec2(1.1, 1.)));
    col += (fract(sin(dot(gl_FragCoord.xy + mod(time, 10.) * 61., vec2(12.9898, 78.233))) * 43758.5453) - .5) * max(grain, .004);
    col = mix(col, flashColor, flash);
    gl_FragColor = vec4(clamp(col, 0., 1.), 1.);
  }`;

export function createStage({
  renderer,
  scene,
  camera,
  style = "realistic",
  hour = 15,
  clouds = 0.45,
  quality = "high",
  shadowArea = 40,
  sunAngle = 0.7,
}) {
  let S = getStyle(style),
    Q = QUALITY[quality],
    t = 0,
    builtHour = null,
    bloomChain = [];
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, Q.dpr));

  const u = (v) => ({ value: v });
  const skyU = {
    zenith: u(c("#fff")),
    horizon: u(c("#fff")),
    ground: u(c("#3a352c")),
    sunDir: u(new THREE.Vector3()),
    sunColor: u(c("#fff")),
    clouds: u(clouds),
    stars: u(0),
    time: u(0),
    disc: u(12),
  };
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    uniforms: skyU,
    fragmentShader: SKY_FRAG,
    vertexShader:
      "varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; gl_Position.z *= .999999; }",
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.name = "kit-sky";
  sky.userData.keep = true;
  scene.add(sky);
  scene.background = null;

  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 3;
  Object.assign(sun.shadow.camera, {
    left: -shadowArea,
    right: shadowArea,
    top: shadowArea,
    bottom: -shadowArea,
    near: 1,
    far: 260,
  });
  const fill = new THREE.HemisphereLight(0xffffff, 0x3a352c, 0.5);
  scene.add(sun, sun.target, fill);
  scene.fog = new THREE.FogExp2(0xffffff, S.haze);

  const pmrem = new THREE.PMREMGenerator(renderer),
    envScene = new THREE.Scene(),
    envSky = sky.clone();
  envScene.add(envSky);
  let env = null;
  const dir = new THREE.Vector3(),
    low = new THREE.Vector3(),
    horizonNow = c("#fff");

  function setHour(h) {
    hour = h;
    const a = ((h - 6) / 12) * Math.PI,
      e = Math.sin(a) * 0.95;
    dir.set(Math.cos(a) * Math.cos(sunAngle) + 0.001, e, Math.sin(sunAngle) * 0.8 + 0.1).normalize();
    let i = 0;
    while (i < HOURS.length - 2 && dir.y > HOURS[i + 1].h) i++;
    const A = HOURS[i],
      B = HOURS[i + 1],
      k = clamp((dir.y - A.h) / (B.h - A.h)),
      night = smooth(0.02, -0.2, dir.y);
    const overcast = smooth(0.7, 1, skyU.clouds.value),
      grey = lerp(A.power, B.power, k);
    skyU.zenith.value.lerpColors(A.zenith, B.zenith, k);
    skyU.horizon.value.lerpColors(A.horizon, B.horizon, k);
    if (overcast) {
      const g = new THREE.Color(0.62, 0.66, 0.7).multiplyScalar(0.15 + 0.75 * grey);
      skyU.zenith.value.lerp(g.clone().multiplyScalar(0.8), overcast);
      skyU.horizon.value.lerp(g, overcast);
    }
    skyU.sunDir.value.copy(dir);
    skyU.sunColor.value.lerpColors(A.sun, B.sun, k).multiplyScalar(1 - overcast * 0.9);
    skyU.stars.value = night * (1 - overcast);
    skyU.disc.value = 12 * (1 - night) * (1 - overcast);
    low.copy(dir);
    if (low.y < 0.12) low.y = night > 0.5 ? 0.6 : 0.12;
    low.normalize(); // at night the same light plays the moon
    sun.color.lerpColors(A.sun, B.sun, k);
    sun.intensity = S.sun * grey * (1 - overcast * 0.8);
    sun.shadow.radius = 3 + overcast * 6;
    fill.color.copy(skyU.zenith.value).lerp(skyU.horizon.value, 0.5);
    fill.groundColor.copy(skyU.ground.value);
    fill.intensity = S.fill * lerp(A.sky, B.sky, k);
    horizonNow.copy(skyU.horizon.value);
    scene.fog.color.copy(horizonNow).lerp(skyU.sunColor.value, 0.06);
    skyU.ground.value.copy(horizonNow).multiplyScalar(0.55);
    const d = skyU.disc.value;
    skyU.disc.value = 0;
    const old = env; // the sun is already a light; keep it out of the reflections
    env = pmrem.fromScene(envScene, 0.02);
    skyU.disc.value = d;
    old?.dispose();
    scene.environment = env.texture;
    if ("environmentIntensity" in scene) scene.environmentIntensity = 0.85;
    builtHour = h;
  }

  // ---- picture ----
  const quadScene = new THREE.Scene(),
    quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  quadScene.add(quad);
  const mat = (fragmentShader, uniforms, extra) =>
    new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      ...extra,
    });
  const pass = (m, target) => {
    quad.material = m;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  };
  const half = { type: THREE.HalfFloatType, depthBuffer: false };
  let rt, aoA, aoB;
  const size = new THREE.Vector2(),
    white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  white.needsUpdate = true;
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  black.needsUpdate = true;
  const aoM = mat(AO_FRAG, {
    tDepth: u(null),
    invProj: u(new THREE.Matrix4()),
    proj: u(new THREE.Matrix4()),
    px: u(new THREE.Vector2()),
    radius: u(0.7),
  });
  const aoBlur = mat(AO_BLUR, {
    tMap: u(null),
    tDepth: u(null),
    px: u(new THREE.Vector2()),
    near: u(0.1),
    far: u(100),
  });
  const down = mat(DOWN, { tMap: u(null), px: u(new THREE.Vector2()), from: u(1), first: u(0) });
  const up = mat(
    UP,
    { tMap: u(null), px: u(new THREE.Vector2()) },
    { blending: THREE.AdditiveBlending, transparent: true },
  );
  const F = {
    tMap: u(null),
    tAO: u(white),
    tBloom: u(black),
    tDepth: u(null),
    px: u(new THREE.Vector2()),
    heading: u(new THREE.Vector2(0.5, 0.5)),
    shadowTint: u(new THREE.Vector3()),
    lightTint: u(new THREE.Vector3()),
    flashColor: u(c("#fff")),
  };
  for (const k of [
    "exposure",
    "contrast",
    "saturation",
    "bloom",
    "vignette",
    "grain",
    "lens",
    "ao",
    "outline",
    "bands",
    "pixels",
    "speed",
    "flash",
    "time",
    "near",
    "far",
  ])
    F[k] = u(0);
  F.heroRadius = u(0.18);
  const final = mat(FINAL, F);

  function resize() {
    renderer.getDrawingBufferSize(size);
    const w = Math.max(2, size.x),
      h = Math.max(2, size.y);
    for (const r of [rt, aoA, aoB, ...bloomChain]) r?.dispose();
    rt?.depthTexture?.dispose();
    rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: Q.samples });
    rt.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    aoA = new THREE.WebGLRenderTarget(w >> 1 || 1, h >> 1 || 1, { depthBuffer: false });
    aoB = aoA.clone();
    bloomChain = Array.from(
      { length: Q.bloomLevels },
      (_, i) => new THREE.WebGLRenderTarget(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1)), half),
    );
  }

  const right = new THREE.Vector3(),
    upv = new THREE.Vector3(),
    at = new THREE.Vector3(),
    zero = new THREE.Vector3();
  function aimSun(focus) {
    // move the shadow box in whole shadow pixels, or the edges crawl
    const texel = (2 * shadowArea) / Q.shadow;
    right.crossVectors(low, Math.abs(low.y) > 0.99 ? at.set(1, 0, 0) : at.set(0, 1, 0)).normalize();
    upv.crossVectors(right, low);
    const a = Math.round(focus.dot(right) / texel) * texel,
      b = Math.round(focus.dot(upv) / texel) * texel,
      d = focus.dot(low);
    at.set(0, 0, 0).addScaledVector(right, a).addScaledVector(upv, b).addScaledVector(low, d);
    sun.target.position.copy(at);
    sun.position.copy(at).addScaledVector(low, 120);
  }

  const stage = {
    sun,
    fill,
    sky,
    look: S,
    sunDirection: dir,
    horizon: horizonNow,
    skyUniforms: skyU,
    speed: 0,
    flash: 0,
    heading: F.heading.value,
    enabled: true,
    aimSun,
    get hour() {
      return hour;
    },
    set hour(h) {
      setHour(h);
    },
    get clouds() {
      return skyU.clouds.value;
    },
    set clouds(v) {
      skyU.clouds.value = v;
      setHour(hour);
    },
    get quality() {
      return Object.keys(QUALITY).find((k) => QUALITY[k] === Q);
    },
    set quality(q) {
      Q = QUALITY[q];
      sun.shadow.mapSize.set(Q.shadow, Q.shadow);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, Q.dpr));
      size.set(0, 0);
      rt?.dispose();
      rt = null;
    },
    setStyle(s) {
      S = stage.look = getStyle(s);
      scene.fog.density = S.haze;
      setHour(hour);
      return S;
    },
    render(dt = 1 / 60, focus = zero) {
      t += dt;
      skyU.time.value = t;
      aimSun(focus);
      if (!stage.enabled) {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }
      renderer.getDrawingBufferSize(at);
      if (!rt || rt.width !== at.x || rt.height !== at.y) resize();
      const auto = renderer.info.autoReset;
      renderer.info.autoReset = false;
      renderer.info.reset(); // count the whole frame, not just the last pass
      renderer.setRenderTarget(rt);
      renderer.clear();
      renderer.render(scene, camera);
      const depth = rt.depthTexture;
      if (Q.ao && S.ao > 0) {
        aoM.uniforms.tDepth.value = depth;
        aoM.uniforms.invProj.value.copy(camera.projectionMatrixInverse);
        aoM.uniforms.proj.value.copy(camera.projectionMatrix);
        aoM.uniforms.px.value.set(1 / rt.width, 1 / rt.height);
        pass(aoM, aoA);
        Object.assign(aoBlur.uniforms.tMap, { value: aoA.texture });
        aoBlur.uniforms.tDepth.value = depth;
        aoBlur.uniforms.near.value = camera.near;
        aoBlur.uniforms.far.value = camera.far;
        aoBlur.uniforms.px.value.set(1 / aoA.width, 1 / aoA.height);
        pass(aoBlur, aoB);
        F.tAO.value = aoB.texture;
      } else F.tAO.value = white;
      if (S.bloom > 0) {
        let src = rt;
        down.uniforms.from.value = S.bloomFrom;
        bloomChain.forEach((b, i) => {
          down.uniforms.tMap.value = src.texture;
          down.uniforms.first.value = i ? 0 : 1;
          down.uniforms.px.value.set(1 / src.width, 1 / src.height);
          pass(down, b);
          src = b;
        });
        const auto2 = renderer.autoClear;
        renderer.autoClear = false;
        for (let i = bloomChain.length - 1; i > 0; i--) {
          up.uniforms.tMap.value = bloomChain[i].texture;
          up.uniforms.px.value.set(1 / bloomChain[i].width, 1 / bloomChain[i].height);
          pass(up, bloomChain[i - 1]);
        }
        renderer.autoClear = auto2;
        F.tBloom.value = bloomChain[0].texture;
      } else F.tBloom.value = black;
      for (const k of [
        "exposure",
        "contrast",
        "saturation",
        "bloom",
        "vignette",
        "grain",
        "lens",
        "ao",
        "outline",
        "bands",
        "pixels",
      ])
        F[k].value = S[k];
      F.shadowTint.value.fromArray(S.shadowTint);
      F.lightTint.value.fromArray(S.lightTint);
      F.tMap.value = rt.texture;
      F.tDepth.value = depth;
      F.px.value.set(1 / rt.width, 1 / rt.height);
      F.time.value = t;
      F.near.value = camera.near;
      F.far.value = camera.far;
      F.speed.value = stage.speed;
      F.flash.value = stage.flash;
      pass(final, null);
      renderer.info.autoReset = auto;
    },
    dispose() {
      for (const r of [rt, aoA, aoB, ...bloomChain, env]) r?.dispose();
      pmrem.dispose();
      scene.remove(sky, sun, sun.target, fill);
    },
  };
  sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  setHour(hour);
  return stage;
}
