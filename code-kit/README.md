# The code kit

Original code, free to use in any project (MIT). `kit/` is for Three.js, `kit2d/` for canvas and PyGame, `scripts/` for the command line. Tested on Three.js r160 and the current version, in WebGL. It does not use WebGPU.

Copy `kit/` into your project and import from it. This folder is not part of the Claude plugin.

## Upgrade a finished Three.js game

```js
import { createStage, upgrade, createMeter, createFeel } from './kit/index.js';
const stage = createStage({ renderer, scene, camera, style: 'realistic', hour: 16, quality: 'high' });
const change = upgrade(scene, { look: stage.look, log: true });   // change.undo() brings the old look back
const meter = createMeter({ renderer, stage });                    // F3 shows fps, quality steps down by itself
// every frame, instead of renderer.render(scene, camera):
stage.render(dt, player.position); meter.tick();
```

1. Remove the game's own lights, fog and background first, or everything is lit twice.
2. Name meshes or materials by what they are ("wood crate", "stone wall", "road"). `upgrade` picks surfaces by name. Override with `kinds: { meshName: 'rust' }`.
3. `mesh.userData.keep = true` leaves something alone.
4. `renderer.setSize` is all that is needed on resize.
5. If the game already has an `EffectComposer`, replace it. `stage.render` is a full picture chain.

## What is in it

| File | Use |
|---|---|
| `stage.js` | sun, sky, clouds, stars, reflections, haze from one `hour`; ambient shade, glow, film curve, grade, outlines, pixels, speed blur (`stage.speed`, 0 to 1). `stage.hour`, `stage.clouds`, `stage.quality`, `stage.setStyle()` can change while playing |
| `styles.js` | eight looks. Mix: `style({ base: 'cinematic', bloom: 0.4 })` |
| `surface.js` | 17 painted surfaces with color, bump and roughness: `surface('brick', { look: stage.look, color, wet })`. `fitUV(geometry, metres)` gives even texture size |
| `upgrade.js` | boxes to rounded shapes, plain colors to surfaces, shadows on |
| `nature.js` | `createTerrain` (with rain erosion, `land.at(x, z)` is the ground height), `scatter`, `createGrass`, `createForest`, `createRocks`, shared `wind` (add time to `wind.time.value`) |
| `water.js` | sea or lake, `heightAt`, `float(boat, length, width)`. Pass `bottom: land.at` for shores and foam |
| `weather.js` | rain, snow, dust, sandstorm, leaves; also wets or whitens the scene. `stop()` undoes it |
| `living.js`, `body.js` | animals and people; `buildBody(bones)` for your own creatures |
| `feel.js` | `hit`, `puff`, shake, freeze, `spring`, `chaseCamera`, `jumpHelper` |
| `sound.js` | steps by ground, hits, whoosh, engine, ambience, room echo, all made in code |
| `check.js` | `readPicture`, `createMeter` (F3), `createPanel` (F4, copies settings) |

## Rules that prevent trouble

- `feel.update(dt)` returns slowed time during a hit. Use it for animation and particles only. Movement, damage, timers and network keep the real `dt`.
- Order: `feel.shakeCamera(camera)`, `stage.render(...)`, `feel.restoreCamera(camera)`. Then shake never leaks into the game.
- In online games all of this is local. Do not send any of it.
- Set `feel.reduced = true` from a "reduce shake and flashing" setting.
- Animals and people move themselves: give `speed` (metres a second) and `turn`. To follow a game object instead, set `object.position` and `state.yaw` each frame and pass the measured speed. Feet re-plant by themselves after a teleport.
- Fur costs one draw per layer (22). Call `setDetail(0.4)` in the middle distance and `setDetail(0)` far away. Use it for a few animals, not a herd.
- At a gallop a leg can fall short of its planted spot by up to about 20 cm. It is hard to see at speed, but do not film it in slow motion.
- Painting surfaces and growing land takes a moment. Do it during loading.
- `createWater` and `createWeather` need the `stage`.

## 2D

- Canvas: `createFx(canvas)` in `kit2d/glow2d.js`. PyGame: `Fx(screen)` in `kit2d/glow2d.py`. Both give lamps in the dark, glow, soft shadows, particles, hit effects, squash and a grade; the canvas one also has haze, trails and reflections.
- They keep their own random numbers, so a seeded game plays out the same.
- PyGame: draw on `fx.canvas`, not the screen. New glow sizes are painted on first use, so keep radii steady.

## Scripts

| Command | Does |
|---|---|
| `node capture.mjs game --at 2,5 --keys "w:1500"` | pictures and console errors of a browser game |
| `node one-file.mjs game/index.html game.html` | one HTML file that opens with a double click |
| `blender -b -P blender_tools.py -- in.glb out.glb --tris 8000 --size 1.8 --lods 3 --collider` | scale, pivot, normals, simpler versions, collision shape; `--bake high.glb` keeps fine detail, `--preview look.png --clay` checks shape |

