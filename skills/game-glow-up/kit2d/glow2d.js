// The 3D look, translated for canvas games: light, glow, haze, shadows, particles, shake, grade. No library needed.
//   const fx = createFx(canvas);
//   each frame:  fx.begin(dt);  ...draw your game with fx.ctx...;  fx.shadow(x, y, 40);  fx.light(x, y, 180, '#ffb060');  fx.end({ night: 0.6 });
// Drawing only: positions, damage and timers in your game are never touched.
export function createFx(canvas, { seed = 3, cap = 600 } = {}) {
  const ctx = canvas.getContext("2d"),
    mk = (w, h) =>
      Object.assign(document.createElement("canvas"), { width: Math.max(1, w), height: Math.max(1, h) });
  let s = seed;
  const r = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  }; // its own random numbers, so the game's stay the same
  let W = canvas.width,
    H = canvas.height,
    dark = mk(W >> 2, H >> 2),
    vig = null,
    trauma = 0,
    t = 0,
    freeze = 0,
    flash = 0,
    lights = [],
    parts = [],
    glows = [];
  const sprites = new Map();
  const rgba = (hex, a) => {
    const n = parseInt(hex.slice(1).length === 3 ? hex.slice(1).replace(/./g, "$&$&") : hex.slice(1), 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
  };
  const soft = (color, hard = 0) => {
    const k = color + hard;
    if (!sprites.has(k)) {
      const c = mk(128, 128),
        x = c.getContext("2d"),
        g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, rgba(color, 1));
      g.addColorStop(0.25 + hard * 0.4, rgba(color, 0.45 + hard * 0.4));
      g.addColorStop(0.6 + hard * 0.2, rgba(color, 0.12));
      g.addColorStop(1, rgba(color, 0));
      x.fillStyle = g;
      x.fillRect(0, 0, 128, 128);
      if (sprites.size > 80) sprites.clear();
      sprites.set(k, c);
    }
    return sprites.get(k);
  };
  const api = {
    ctx,
    reduced: false,
    begin(dt) {
      if (canvas.width !== W || canvas.height !== H) {
        W = canvas.width;
        H = canvas.height;
        dark = mk(W >> 2, H >> 2);
        vig = null;
      }
      t += dt;
      freeze -= dt;
      trauma = Math.max(0, trauma - dt * 1.8);
      flash = Math.max(0, flash - dt * 4);
      lights = [];
      glows = [];
      const v = freeze > 0 ? dt * 0.05 : dt;
      for (const p of parts) {
        p.t += v;
        p.vx *= 1 - p.drag * v;
        p.vy = p.vy * (1 - p.drag * v) + p.g * v;
        p.x += p.vx * v;
        p.y += p.vy * v;
      }
      parts = parts.filter((p) => p.t < p.life);
      ctx.save();
      const k = trauma * trauma * (api.reduced ? 0.15 : 1) * Math.min(W, H) * 0.035;
      ctx.translate(W / 2 + Math.sin(t * 47) * k, H / 2 + Math.sin(t * 61 + 1) * k);
      ctx.rotate(Math.sin(t * 39) * k * 0.0006);
      ctx.translate(-W / 2, -H / 2);
      return v;
    }, // use the returned time for animation only
    haze(color, y0, y1, a = 0.5) {
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, rgba(color, 0));
      g.addColorStop(1, rgba(color, a));
      ctx.fillStyle = g;
      ctx.fillRect(-60, y0, W + 120, y1 - y0);
    }, // draw between parallax layers: far ones get more
    shadow(x, y, w, a = 0.4) {
      ctx.save();
      ctx.globalAlpha = a;
      ctx.drawImage(soft("#000000", 0.6), x - w / 2, y - w * 0.13, w, w * 0.26);
      ctx.restore();
    },
    light(x, y, radius, color = "#ffd9a0", a = 1) {
      lights.push({ x, y, radius, color, a });
    },
    glow(x, y, radius, color, a = 0.8) {
      glows.push({ x, y, radius, color, a });
    },
    ghost(draw, n = 4, dx = 12, dy = 0) {
      for (let i = n; i > 0; i--) {
        ctx.save();
        ctx.globalAlpha = 0.3 * (1 - i / (n + 1));
        ctx.translate(-dx * i, -dy * i);
        draw(ctx);
        ctx.restore();
      }
    }, // trail behind something fast
    squash(x, y, k, draw) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1 + k, 1 / (1 + k));
      ctx.translate(-x, -y);
      draw(ctx);
      ctx.restore();
    }, // pivot at the feet; k > 0 lands, k < 0 leaps
    reflect(y, h, { a = 0.35, ripple = 3 } = {}) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = a;
      for (let i = 0; i < h; i += 3) {
        const src = y - (i / h) * h * 1.2;
        if (src < 0) break;
        ctx.drawImage(canvas, 0, src, W, 3, Math.sin(i * 0.22 + t * 3) * ripple * (i / h), y + i, W, 3);
      }
      ctx.restore();
    },
    burst(
      x,
      y,
      {
        n = 16,
        color = "#ffc070",
        speed = 260,
        life = 0.45,
        size = 5,
        g = 700,
        glow = true,
        up = 0.3,
        drag = 2,
      } = {},
    ) {
      for (let i = 0; i < n && parts.length < cap; i++) {
        const a = r() * 6.283,
          v = speed * (0.3 + r() * 0.9);
        parts.push({
          x,
          y,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v - speed * up,
          t: 0,
          life: life * (0.5 + r()),
          size: size * (0.5 + r()),
          color,
          g,
          glow,
          drag,
        });
      }
    },
    dust(x, y, n = 6, color = "#b8a88c") {
      api.burst(x, y, { n, color, speed: 60, life: 0.7, size: 16, g: -30, glow: false, drag: 3 });
    },
    hit(x, y, { power = 0.6, color = "#ffd080" } = {}) {
      trauma = Math.min(1, trauma + power * 0.8);
      freeze = Math.max(freeze, (power * 5) / 60);
      flash = Math.max(flash, power * 0.16);
      api.burst(x, y, { n: 8 + power * 26, color, speed: 160 + power * 320 });
      api.dust(x, y, 3 + power * 5);
    },
    end({ night = 0, nightColor = "#0a1030", vignette = 0.35, warm = 0.08, cool = 0.1 } = {}) {
      for (const p of parts) {
        const f = 1 - p.t / p.life;
        ctx.globalAlpha = Math.min(1, f * 1.5) * (p.glow ? 1 : 0.4);
        ctx.globalCompositeOperation = p.glow ? "lighter" : "source-over";
        const z = p.glow ? p.size * 3 * f : p.size * (1.6 - f * 0.6) * 2;
        ctx.drawImage(soft(p.color, p.glow ? 0.4 : 0), p.x - z / 2, p.y - z / 2, z, z);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      const m = ctx.getTransform();
      if (night > 0) {
        const d = dark.getContext("2d");
        d.setTransform(1, 0, 0, 1, 0, 0);
        d.globalCompositeOperation = "source-over";
        d.globalAlpha = 1;
        d.clearRect(0, 0, dark.width, dark.height);
        d.fillStyle = rgba(nightColor, night);
        d.fillRect(0, 0, dark.width, dark.height);
        d.setTransform(m.a / 4, m.b / 4, m.c / 4, m.d / 4, m.e / 4, m.f / 4);
        d.globalCompositeOperation = "destination-out";
        for (const l of lights) {
          d.globalAlpha = l.a;
          d.drawImage(soft("#ffffff", 0.35), l.x - l.radius, l.y - l.radius, l.radius * 2, l.radius * 2);
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(dark, 0, 0, W, H);
        ctx.setTransform(m);
      } // darkness at quarter size, holes where the lamps are
      ctx.globalCompositeOperation = "lighter";
      for (const l of lights) {
        ctx.globalAlpha = 0.28 * l.a * (0.4 + night * 0.6);
        ctx.drawImage(soft(l.color), l.x - l.radius, l.y - l.radius, l.radius * 2, l.radius * 2);
      }
      for (const l of glows) {
        ctx.globalAlpha = l.a;
        ctx.drawImage(soft(l.color), l.x - l.radius, l.y - l.radius, l.radius * 2, l.radius * 2);
      }
      ctx.restore();
      ctx.save();
      ctx.globalCompositeOperation = "soft-light";
      if (warm) {
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, `rgba(255,214,150,${warm * 3})`);
        g.addColorStop(1, `rgba(40,60,120,${cool * 3})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
      ctx.globalCompositeOperation = "source-over";
      if (vignette) {
        if (!vig) {
          vig = mk(W >> 2, H >> 2);
          const x = vig.getContext("2d"),
            g = x.createRadialGradient(
              vig.width / 2,
              vig.height / 2,
              vig.height * 0.35,
              vig.width / 2,
              vig.height / 2,
              vig.width * 0.62,
            );
          g.addColorStop(0, "rgba(0,0,0,0)");
          g.addColorStop(1, "rgba(0,0,0,1)");
          x.fillStyle = g;
          x.fillRect(0, 0, vig.width, vig.height);
        }
        ctx.globalAlpha = vignette;
        ctx.drawImage(vig, 0, 0, W, H);
      }
      if (flash && !api.reduced) {
        ctx.globalAlpha = flash;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, W, H);
      }
      ctx.restore();
    },
  };
  return api;
}
