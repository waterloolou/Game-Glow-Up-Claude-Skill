# Game Glow Up

Your game works, but it looks like boxes. This Claude skill fixes that.

It looks at pictures of your game, names what looks fake, and fixes it one technique at a time: light, surfaces, weather, animals, hit effects and more. Your controls, rules and speeds stay the same.

![The demo village before](images/before.jpg)
![The same village after, made with the code kit](images/after.jpg)

## What is in this repo

| Folder | What it is |
|---|---|
| [`game-glow-up/`](game-glow-up) | The Claude plugin: written instructions, no code to run |
| [`code-kit/`](code-kit) | Optional code for your own game: Three.js, canvas and PyGame, plus a few command-line tools |

The two work separately. The pictures above were made with the code kit, tested on Three.js r160 and r188.

## New in 1.1

- Combat effects, with a [workbench page](code-kit/demo/combat.html) to try, recolor and slow them down. Serve `code-kit/` and open `/demo/combat.html`
- Fight scenes from one list of moves, in the browser and in Blender
- Models planned in centimetres and checked against your pictures
- Falling things that bounce, sound and shake like their material
- Clean pixel art from 3D

## Help

Report bugs and security problems on the [issues page](https://github.com/waterloolou/Game-Glow-Up-Claude-Skill/issues).

## License

MIT. Three.js and the other libraries keep their own licenses.
