"""The same 2D effects for PyGame: lights, glow, shadows, particles, shake, squash and a final grade.

    fx = Fx(screen)
    each frame:  vdt = fx.begin(dt)      # draw your game on fx.canvas instead of the screen
                 fx.shadow(x, feet_y, 40); fx.light(x, y, 180, (255, 176, 96)); fx.end(night=0.6)

Drawing only. It keeps its own random numbers, so a seeded game plays out exactly the same.
Run this file directly to check it.
"""

import math
import random

import pygame


class Fx:
    def __init__(self, screen, seed=3, cap=500):
        self.screen, self.canvas = screen, pygame.Surface(screen.get_size())
        self.rng, self.cap, self.parts, self.cache = random.Random(seed), cap, [], {}
        self.trauma = self.freeze = self.flash = self.time = 0.0
        self.lights, self.glows, self.reduced, self._vig = [], [], False, None

    # ---- sprites are painted once per size and color, then reused ----
    def _soft(self, radius, color, black_ok=False):
        radius = max(2, min(600, int(radius) // 4 * 4 or 2))
        key = (radius, tuple(c // 16 * 16 for c in color), black_ok)
        if key not in self.cache:
            if len(self.cache) > 160:
                self.cache.clear()
            small = pygame.Surface((64, 64), pygame.SRCALPHA)
            for y in range(64):
                for x in range(64):
                    f = max(0.0, 1 - math.hypot(x - 31.5, y - 31.5) / 32)
                    f = f * f * (3 - 2 * f)
                    small.set_at(
                        (x, y), (*color, int(255 * f)) if black_ok else (*(int(c * f) for c in color), 255)
                    )
            self.cache[key] = pygame.transform.smoothscale(small, (radius * 2, radius * 2))
        return self.cache[key]

    def begin(self, dt):
        self.time += dt
        self.freeze -= dt
        self.trauma = max(0, self.trauma - dt * 1.8)
        self.flash = max(0, self.flash - dt * 4)
        self.lights, self.glows = [], []
        v = dt * 0.05 if self.freeze > 0 else dt
        for p in self.parts:
            p["t"] += v
            k = max(0, 1 - p["drag"] * v)
            p["vx"] *= k
            p["vy"] = p["vy"] * k + p["g"] * v
            p["x"] += p["vx"] * v
            p["y"] += p["vy"] * v
        self.parts = [p for p in self.parts if p["t"] < p["life"]]
        return v  # slowed during a freeze: use it for animation only, never for rules or movement

    def shadow(self, x, y, width, strength=110):
        s = pygame.transform.smoothscale(
            self._soft(width / 2, (0, 0, 0), True), (int(width), max(2, int(width * 0.26)))
        )
        s.set_alpha(strength)
        self.canvas.blit(s, s.get_rect(center=(x, y)))

    def light(self, x, y, radius, color=(255, 217, 160)):
        self.lights.append((x, y, radius, color))

    def glow(self, x, y, radius, color):
        self.glows.append((x, y, radius, color))

    def squash(self, sprite, feet, k):
        """Draws a sprite standing at `feet`. k > 0 for landing, k < 0 for leaping."""
        w, h = sprite.get_size()
        s = pygame.transform.smoothscale(sprite, (max(1, int(w * (1 + k))), max(1, int(h / (1 + k)))))
        self.canvas.blit(s, s.get_rect(midbottom=feet))

    def burst(
        self,
        x,
        y,
        n=16,
        color=(255, 192, 112),
        speed=260,
        life=0.45,
        size=5,
        g=700,
        glow=True,
        up=0.3,
        drag=2,
    ):
        for _ in range(min(int(n), self.cap - len(self.parts))):
            a, v = self.rng.random() * math.tau, speed * (0.3 + self.rng.random() * 0.9)
            self.parts.append(
                dict(
                    x=x,
                    y=y,
                    vx=math.cos(a) * v,
                    vy=math.sin(a) * v - speed * up,
                    t=0,
                    life=life * (0.5 + self.rng.random()),
                    size=size * (0.5 + self.rng.random()),
                    color=color,
                    g=g,
                    glow=glow,
                    drag=drag,
                )
            )

    def dust(self, x, y, n=6, color=(184, 168, 140)):
        self.burst(x, y, n, color, 60, 0.7, 14, -30, False, drag=3)

    def hit(self, x, y, power=0.6, color=(255, 208, 128)):
        self.trauma = min(1, self.trauma + power * 0.8)
        self.freeze = max(self.freeze, power * 5 / 60)
        self.flash = max(self.flash, power * 0.16)
        self.burst(x, y, 8 + power * 26, color, 160 + power * 320)
        self.dust(x, y, 3 + int(power * 5))

    def end(self, night=0.0, night_color=(16, 22, 52), vignette=0.35):
        c, (w, h) = self.canvas, self.canvas.get_size()
        for p in self.parts:
            f = 1 - p["t"] / p["life"]
            if p["glow"]:
                s = self._soft(max(3, p["size"] * 2.4 * f), p["color"])
                c.blit(s, s.get_rect(center=(p["x"], p["y"])), special_flags=pygame.BLEND_RGB_ADD)
            else:
                s = self._soft(p["size"] * (1.6 - f * 0.6), p["color"], True)
                s.set_alpha(int(100 * min(1, f * 1.5)))
                c.blit(s, s.get_rect(center=(p["x"], p["y"])))
        if night > 0:  # a small light map multiplied over the picture
            base = tuple(int(255 + (v - 255) * night) for v in night_color)
            m = pygame.Surface((w // 4, h // 4))
            m.fill(base)
            for x, y, r, col in self.lights:
                s = self._soft(r / 4, col)
                m.blit(s, s.get_rect(center=(x / 4, y / 4)), special_flags=pygame.BLEND_RGB_MAX)
            c.blit(pygame.transform.smoothscale(m, (w, h)), (0, 0), special_flags=pygame.BLEND_RGB_MULT)
        for x, y, r, col in self.glows:
            s = self._soft(r, col)
            c.blit(s, s.get_rect(center=(x, y)), special_flags=pygame.BLEND_RGB_ADD)
        if vignette:
            if self._vig is None or self._vig[0] != (w, h, vignette):
                m = pygame.Surface((64, 36))
                for y in range(36):
                    for x in range(64):
                        d = math.hypot((x - 31.5) / 32, (y - 17.5) / 18) / 1.414
                        k = int(255 * (1 - vignette * max(0, d - 0.45) / 0.55))
                        m.set_at((x, y), (k, k, k))
                self._vig = ((w, h, vignette), pygame.transform.smoothscale(m, (w, h)))
            c.blit(self._vig[1], (0, 0), special_flags=pygame.BLEND_RGB_MULT)
        if self.flash and not self.reduced:
            v = int(255 * self.flash)
            c.fill((v, v, v), special_flags=pygame.BLEND_RGB_ADD)
        k = self.trauma**2 * (0.15 if self.reduced else 1) * min(w, h) * 0.035
        self.screen.fill((0, 0, 0))
        self.screen.blit(c, (math.sin(self.time * 47) * k, math.sin(self.time * 61 + 1) * k))


if __name__ == "__main__":
    import os

    os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
    pygame.init()
    scr = pygame.display.set_mode((640, 360))
    fx = Fx(scr)
    random.seed(1)
    want = random.Random(1).random()
    for i in range(30):
        v = fx.begin(1 / 60)
        fx.canvas.fill((120, 130, 140))
        fx.shadow(320, 300, 60)
        fx.light(320, 200, 120)
        if i == 5:
            fx.hit(320, 200, 1)
            assert fx.begin(1 / 60) < 1 / 60 and fx.parts
        fx.end(night=0.8)
    assert random.random() == want, "the game's own random numbers must not change"
    a, b = scr.get_at((320, 200)), scr.get_at((20, 20))
    assert sum(a[:3]) > sum(b[:3]) + 60, "the lamp must light its surroundings"
    print("ok")
