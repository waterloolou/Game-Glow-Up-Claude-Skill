// Real 3D drawn as clean pixel art: one art-pixel size, few tones, outlines from the shapes, and no hopping when things move slowly.
//   const art = createPixelArt({ renderer, scene, camera, stage, lines: 180, tones: 6 });     each frame: art.render(player.position);
// Use it instead of stage.render. The stage, if there is one, still gives the sun and sky. An orthographic camera gives the cleanest result; with perspective the picture still works but shimmers a little.
import * as THREE from "three";

export function createPixelArt({
  renderer,
  scene,
  camera,
  stage,
  lines = 180,
  tones = 6,
  outline = 0.55,
  cool = 0.1,
  saturation = 1.2,
}) {
  const size = new THREE.Vector2(),
    rt = new THREE.WebGLRenderTarget(8, 8, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      type: THREE.HalfFloatType,
      depthTexture: new THREE.DepthTexture(8, 8),
    });
  const u = {
    tMap: { value: rt.texture },
    tDepth: { value: rt.depthTexture },
    px: { value: new THREE.Vector2() },
    move: { value: new THREE.Vector2() },
    show: { value: new THREE.Vector2(1, 1) },
    tones: { value: tones },
    outline: { value: outline },
    cool: { value: cool },
    sat: { value: saturation },
    near: { value: 0.1 },
    far: { value: 100 },
    ortho: { value: 1 },
  };
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: u,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }",
      fragmentShader: /* glsl */ `
    varying vec2 vUv; uniform sampler2D tMap, tDepth; uniform vec2 px, move, show; uniform float tones, outline, cool, sat, near, far, ortho;
    float z(vec2 p){ float d = texture2D(tDepth, p).r; return ortho > .5 ? mix(near, far, d) : near * far / (far - d * (far - near)); }
    void main(){ vec2 p = .5 + (vUv - .5) * show + move; p = (floor(p / px) + .5) * px; vec3 c = pow(clamp(texture2D(tMap, p).rgb, 0., 1.), vec3(1. / 2.2));
      float l = max(c.r, max(c.g, c.b)), q = clamp(floor(l * tones + .5) / tones, .0, 1.); c *= max(q, .35 / tones) / max(l, .001);     // brightness in steps, color kept
      c = mix(c, c * vec3(1. - cool, 1. - cool * .4, 1. + cool * .6), 1. - q); float g = dot(c, vec3(.3, .59, .11)); c = mix(vec3(g), c, sat);
      float me = z(p), a = z(p + vec2(px.x, 0.)), b = z(p - vec2(px.x, 0.)), d = z(p + vec2(0., px.y)), e = z(p - vec2(0., px.y)), edge = max(max(a, b), max(d, e)) - me, bend = abs(a + b - 2. * me) + abs(d + e - 2. * me), far_ = me * .004 + .03;
      if (edge > far_ * 4. && bend > far_ * 3.) c *= 1. - outline;     // one art pixel, on the nearer side only, a darker shade of the part itself
      gl_FragColor = vec4(c, 1.); }`,
    }),
  );
  quad.frustumCulled = false;
  const flat = new THREE.Scene();
  flat.add(quad);
  const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    R = new THREE.Vector3(),
    U = new THREE.Vector3(),
    P = new THREE.Vector3(),
    Q = new THREE.Quaternion(),
    was = new THREE.Quaternion(),
    zero = new THREE.Vector3();
  const api = {
    uniforms: u,
    target: rt,
    lines, // change lines or u.tones.value while playing
    render(focus = zero) {
      stage?.aimSun(focus);
      renderer.getDrawingBufferSize(size);
      const big = Math.max(1, Math.round(size.y / api.lines)),
        w = Math.ceil(size.x / big) + 2,
        h = Math.ceil(size.y / big) + 2;
      if (rt.width !== w || rt.height !== h) rt.setSize(w, h); // whole-number enlarging, with one spare pixel all round
      u.px.value.set(1 / w, 1 / h);
      u.show.value.set(size.x / big / w, size.y / big / h);
      u.near.value = camera.near;
      u.far.value = camera.far;
      u.ortho.value = camera.isOrthographicCamera ? 1 : 0;
      u.move.value.set(0, 0);
      P.copy(camera.position);
      const keep = camera.isOrthographicCamera
        ? [camera.left, camera.right, camera.top, camera.bottom]
        : camera.aspect;
      camera.updateMatrixWorld();
      camera.getWorldQuaternion(Q);
      if (camera.isOrthographicCamera) {
        const unit = (camera.top - camera.bottom) / camera.zoom / (size.y / big),
          cx = (camera.left + camera.right) / 2,
          cy = (camera.top + camera.bottom) / 2,
          k = unit * camera.zoom;
        camera.left = cx - (k * w) / 2;
        camera.right = cx + (k * w) / 2;
        camera.top = cy + (k * h) / 2;
        camera.bottom = cy - (k * h) / 2;
        R.set(1, 0, 0).applyQuaternion(Q);
        U.set(0, 1, 0).applyQuaternion(Q);
        const x = P.dot(R) / unit,
          y = P.dot(U) / unit,
          fx = x - Math.round(x),
          fy = y - Math.round(y);
        camera.position.addScaledVector(R, -fx * unit).addScaledVector(U, -fy * unit);
        if (Math.abs(was.dot(Q)) > 1 - 1e-9)
          u.move.value.set(Math.round(fx * big) / big / w, Math.round(fy * big) / big / h);
      } // camera sits on the art grid, the finished picture slides by the rest, in whole screen pixels
      was.copy(Q);
      camera.updateProjectionMatrix();
      const tm = renderer.toneMapping,
        old = renderer.getRenderTarget(),
        shadow = renderer.shadowMap.autoUpdate;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.setRenderTarget(rt);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(old);
      renderer.shadowMap.autoUpdate = false;
      renderer.render(flat, eye);
      renderer.shadowMap.autoUpdate = shadow;
      renderer.toneMapping = tm;
      camera.position.copy(P);
      if (camera.isOrthographicCamera) [camera.left, camera.right, camera.top, camera.bottom] = keep;
      else camera.aspect = keep;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    },
    dispose() {
      rt.dispose();
      quad.material.dispose();
      quad.geometry.dispose();
    },
  };
  return api;
}
