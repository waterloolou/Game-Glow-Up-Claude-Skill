// Sounds made in code, so nothing to download. Good for a first version; real recordings are better for hero sounds.
//   const sound = createSound(); addEventListener('pointerdown', () => sound.start(), { once: true });
//   sound.step('grass'); sound.hit(0.8); sound.ambience('forest'); sound.engine.set(rpm0to1);
export function createSound({ volume = 0.7 } = {}) {
  let ctx, out, duck, room, noiseBuf, amb, motor;
  const r = (a, b) => a + Math.random() * (b - a);
  const noise = () => {
    const n = ctx.createBufferSource();
    n.buffer = noiseBuf;
    n.loop = true;
    n.loopStart = Math.random();
    return n;
  };
  const env = (g, peak, attack, decay, t) => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  };
  function burst({
    type = "lowpass",
    freq = 800,
    q = 1,
    peak = 0.3,
    attack = 0.003,
    decay = 0.12,
    to = freq,
    delay = 0,
    dest = out,
    wet = 0.2,
  }) {
    const t = ctx.currentTime + delay,
      n = noise(),
      f = ctx.createBiquadFilter(),
      g = ctx.createGain(),
      k = r(0.9, 1.12);
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq * k, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, to * k), t + attack + decay);
    env(g, peak * r(0.8, 1.1), attack, decay, t);
    n.connect(f).connect(g).connect(dest);
    if (wet) {
      const w = ctx.createGain();
      w.gain.value = wet;
      g.connect(w).connect(room);
    }
    n.start(t);
    n.stop(t + attack + decay + 0.05);
  }
  function tone({
    wave = "sine",
    from = 120,
    to = 50,
    peak = 0.4,
    attack = 0.002,
    decay = 0.2,
    delay = 0,
    wet = 0.1,
  }) {
    const t = ctx.currentTime + delay,
      o = ctx.createOscillator(),
      g = ctx.createGain(),
      k = r(0.95, 1.06);
    o.type = wave;
    o.frequency.setValueAtTime(from * k, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to * k), t + decay);
    env(g, peak, attack, decay, t);
    o.connect(g).connect(out);
    if (wet) {
      const w = ctx.createGain();
      w.gain.value = wet;
      g.connect(w).connect(room);
    }
    o.start(t);
    o.stop(t + attack + decay + 0.05);
  }
  const STEP = {
    grass: [2600, 0.09, 0.1, "bandpass"],
    dirt: [700, 0.16, 0.09, "lowpass"],
    stone: [1900, 0.13, 0.05, "bandpass"],
    wood: [420, 0.24, 0.08, "bandpass"],
    snow: [3400, 0.14, 0.17, "bandpass"],
    water: [1300, 0.2, 0.2, "bandpass"],
    metal: [3100, 0.12, 0.13, "bandpass"],
    sand: [1500, 0.1, 0.14, "bandpass"],
  };
  const safe =
    (f) =>
    (...a) => {
      if (ctx) f(...a);
    };
  const api = {
    get on() {
      return !!ctx;
    },
    start() {
      if (ctx) return ctx.resume();
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const comp = ctx.createDynamicsCompressor();
      out = ctx.createGain();
      out.gain.value = volume;
      duck = ctx.createGain();
      room = ctx.createConvolver();
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      api.room(1.1);
      out.connect(comp);
      duck.connect(out);
      room.connect(out);
      comp.connect(ctx.destination);
    },
    volume(v) {
      volume = v;
      if (out) out.gain.setTargetAtTime(v, ctx.currentTime, 0.03);
    },
    room: safe((seconds = 1) => {
      const n = Math.max(1, ctx.sampleRate * seconds) | 0,
        b = ctx.createBuffer(2, n, ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = b.getChannelData(c);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3 * 0.3;
      }
      room.buffer = b;
    }), // 0.3 small room, 1 street, 3 hall or cave
    step: safe((ground = "dirt", weight = 1) => {
      const [f, p, d, type] = STEP[ground] || STEP.dirt;
      tone({ from: 95, to: 48, peak: 0.13 * weight, decay: 0.07, wet: 0.05 });
      burst({ type, freq: f, q: 1.1, peak: p * weight, decay: d, to: f * 0.7 });
      burst({ type: "highpass", freq: 4500, peak: 0.025 * weight, decay: 0.06, delay: 0.05, wet: 0 });
    }), // heel, ground, cloth
    hit: safe((power = 0.6, kind = "flesh") => {
      duck.gain.cancelScheduledValues(ctx.currentTime);
      duck.gain.setValueAtTime(1 - power * 0.6, ctx.currentTime);
      duck.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.5);
      burst({ type: "highpass", freq: 2500, peak: 0.3 * power, decay: 0.03 });
      tone({ from: 190, to: 42, peak: 0.6 * power, decay: 0.16 + power * 0.14 });
      burst({ freq: 900, to: 160, peak: 0.34 * power, decay: 0.22, wet: 0.4 });
      if (kind === "metal")
        [1, 2.76, 5.4, 8.9].forEach((k, i) =>
          tone({
            from: 520 * k,
            to: 515 * k,
            peak: (0.09 * power) / (i + 1),
            decay: 0.7 / (i + 1),
            wet: 0.4,
          }),
        );
    }), // sharp start, heavy body, tail
    whoosh: safe((power = 0.5) =>
      burst({ type: "bandpass", freq: 500, to: 2200, q: 1.4, peak: 0.25 * power, attack: 0.09, decay: 0.16 }),
    ),
    click: safe((up = false) => {
      tone({ wave: "triangle", from: up ? 880 : 620, to: up ? 1180 : 540, peak: 0.12, decay: 0.05, wet: 0 });
    }),
    ambience: safe((kind = "forest") => {
      amb?.();
      const g = ctx.createGain(),
        stops = [];
      g.connect(duck);
      g.gain.value = 0;
      g.gain.linearRampToValueAtTime(1, ctx.currentTime + 2);
      const layer = (type, freq, gain, wob, rate) => {
        const n = noise(),
          f = ctx.createBiquadFilter(),
          a = ctx.createGain(),
          l = ctx.createOscillator(),
          lg = ctx.createGain();
        f.type = type;
        f.frequency.value = freq;
        f.Q.value = 0.6;
        a.gain.value = gain;
        l.frequency.value = rate;
        lg.gain.value = gain * wob;
        l.connect(lg).connect(a.gain);
        n.connect(f).connect(a).connect(g);
        n.start();
        l.start();
        stops.push(n, l);
      };
      if (kind === "forest") {
        layer("lowpass", 420, 0.06, 0.6, 0.09);
        layer("bandpass", 3600, 0.012, 0.7, 0.13);
      }
      if (kind === "sea") {
        layer("lowpass", 500, 0.12, 0.8, 0.11);
        layer("highpass", 2400, 0.02, 0.9, 0.11);
      }
      if (kind === "city") {
        layer("lowpass", 170, 0.16, 0.3, 0.05);
        layer("bandpass", 700, 0.012, 0.5, 0.07);
      }
      if (kind === "rain") {
        layer("highpass", 1600, 0.05, 0.12, 0.2);
        layer("lowpass", 500, 0.05, 0.2, 0.1);
      }
      if (kind === "cave" || kind === "ship") {
        layer("lowpass", 110, 0.22, 0.3, 0.04);
      }
      let timer;
      if (kind === "forest") {
        const bird = () => {
          const f = r(2400, 4300),
            n = 2 + ((Math.random() * 4) | 0);
          for (let i = 0; i < n; i++)
            tone({
              from: f * r(0.9, 1.1),
              to: f * r(0.8, 1.35),
              peak: r(0.006, 0.022),
              attack: 0.02,
              decay: r(0.05, 0.12),
              delay: i * r(0.1, 0.17),
              wet: 0.6,
            });
          timer = setTimeout(bird, r(1500, 7000));
        };
        timer = setTimeout(bird, 1500);
      }
      amb = () => {
        clearTimeout(timer);
        stops.forEach((s) => s.stop());
        g.disconnect();
      };
    }),
    engine: {
      set: safe((level) => {
        if (!motor) {
          const g = ctx.createGain(),
            f = ctx.createBiquadFilter();
          f.type = "lowpass";
          g.gain.value = 0;
          const os = [1, 0.5, 1.5, 2.01].map((k, i) => {
            const o = ctx.createOscillator(),
              a = ctx.createGain();
            o.type = i === 1 ? "square" : "sawtooth";
            a.gain.value = [0.5, 0.35, 0.18, 0.12][i];
            o.connect(a).connect(f);
            o.start();
            return [o, k];
          });
          f.connect(g).connect(duck);
          motor = { g, f, os };
        }
        const t = ctx.currentTime,
          b = 48 + level * 150;
        motor.os.forEach(([o, k]) => o.frequency.setTargetAtTime(b * k, t, 0.06));
        motor.f.frequency.setTargetAtTime(260 + level * 2600, t, 0.08);
        motor.g.gain.setTargetAtTime(0.05 + level * 0.09, t, 0.08);
      }),
      stop: safe(() => motor?.g.gain.setTargetAtTime(0, ctx.currentTime, 0.1)),
    },
  };
  return api;
}
