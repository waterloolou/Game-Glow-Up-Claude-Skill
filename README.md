# Game Glow Up

Your game works, but it looks like boxes. This Claude skill fixes that.

It looks at pictures of your game, names what looks fake, and fixes it one technique at a time: light, surfaces, weather, animals, hit effects and more. Your controls, rules and speeds stay the same.

![The demo village before](images/before.jpg)
![The same village after](images/after.jpg)

## Try it

- "My Three.js game works, but everything looks like boxes. Fix the graphics and keep the gameplay the same."
- "Add glow, shadows and hit effects to my PyGame platformer."
- "Put a wolf in my forest scene that walks and trots properly."

## What is inside

- **Instructions:** a fault table, techniques in order, eight looks, and target numbers.
- **Three.js code:** light and sky by time of day, painted surfaces, land, trees, water, weather, sound, and a one-call scene upgrade with undo. Tested on Three.js r160 and r188, in WebGL.
- **People and animals:** wolf, tiger, deer, horse and cow with real gaits. People are stand-ins for the middle distance, not close-ups.
- **2D code:** light, glow, shadows and hit effects for canvas and PyGame.
- **Unity, Unreal, Godot and Blender:** written guidance, not tested code.

## What it runs

Nothing runs by itself. There are no hooks, no servers and no background programs. When a task needs it, Claude may run one of these on your computer:

- `capture.mjs` opens your game in Chrome and saves pictures. It needs `puppeteer-core`. For a local folder it starts a web server that only your computer can reach.
- `one-file.mjs` packs a game into one HTML file. It needs `esbuild`.
- `blender_tools.py` prepares a model in Blender.

It collects no data and sends nothing anywhere.

## Help

Report bugs and security problems at https://github.com/waterloolou/Game-Glow-Up-Claude-Skill/issues

## License

MIT. Three.js and the other libraries keep their own licenses.
