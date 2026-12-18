import { clamp } from './climate.js';

// Six colors per tile keep the grid legible as the light changes, even on
// the night palette. Characters, the wallet and coins keep their own colors.
const noon = [0x98b4c9, 0xc6deeb, 0xb3cfe0, 0xb6d1e2, 0x8fabbf, 0xa9c5d8];
const midnight = [0x26365a, 0x43577e, 0x34476e, 0x374b73, 0x233150, 0x2e4065];
const morning = [0x947e92, 0xe9c6c0, 0xc5a8ac, 0xc9acb0, 0x907487, 0xb496a2];
const evening = [0x81637c, 0xd59b99, 0xb47e87, 0xb7828e, 0x775c7b, 0xa17583];
const wet = [0x4c6481, 0x829cb2, 0x6e899e, 0x708da2, 0x485c7d, 0x5e7893];
const ice = [0xb1c6d9, 0xf2fbff, 0xd4e5f1, 0xdbe9f5, 0xa6bace, 0xbdd3e4];
const dust = [0x907358, 0xd9ba88, 0xbe9f73, 0xc4a57a, 0x85694d, 0xb29670];
const mix = (a, b, k) => a + (b - a) * k;
const mod = (x, n) => ((x % n) + n) % n;
const fadeKeys = ['cloud', 'fog', 'dust', 'rain', 'snow', 'hail', 'storm', 'gale', 'windX', 'windY', 'ice'];
function palette(s) {
  const cloud = clamp(0.49 * s.cloud + 0.35 * s.rain + 0.28 * s.storm);
  const frost = clamp(s.snow * 0.86 + s.ice * 0.3);
  return noon.map((color, i) => {
    const rgb = [16, 8, 0].map((shift) => {
      const channel = (n) => (n >> shift) & 255;
      let v = mix(channel(color), channel(wet[i]), cloud);
      v = mix(v, channel(ice[i]), frost);
      v = mix(v, channel(dust[i]), s.dust);
      v = mix(channel(midnight[i]) * (1 - 0.15 * cloud + 0.4 * frost), v, s.daylight);
      v = mix(v, channel((s.morning ? morning : evening)[i]), s.glow * (0.86 - 0.58 * s.cloud));
      return Math.round(v);
    });
    return 'rgb(' + rgb.join(',') + ')';
  });
}

function wash(s, layer) {
  const night = 1 - s.daylight,
    warm = s.glow * (1 - 0.73 * s.cloud);
  const gradients = [];
  if (warm > 0.01) {
    const angle = s.morning ? '135deg' : '225deg';
    gradients.push(
      'linear-gradient(' +
        angle +
        ',rgba(255,193,110,' +
        warm * 0.44 +
        '),transparent 60%,rgba(50,33,100,' +
        warm * 0.34 +
        '))',
    );
  }
  if (night > 0.01) {
    gradients.push(
      'radial-gradient(circle at 50% 50%,rgba(255,217,148,' +
        0.17 * night +
        ') 0%,transparent 115px,rgba(7,16,57,' +
        0.21 * night +
        ') 52%,rgba(4,11,42,' +
        0.45 * night +
        ') 100%)',
    );
  }
  if (s.fog > 0.01 || s.dust > 0.01) {
    const tint = s.dust > 0.1 ? '206,177,126' : '192,218,227';
    gradients.push(
      'radial-gradient(ellipse at center, transparent,rgba(' +
        tint +
        ',' +
        clamp(s.fog + s.dust) * 0.57 +
        '))',
    );
  }
  layer.style.background = gradients.join(',') || 'none';
}

// One inexpensive, unscaled particle layer over the WebGL world. The view
// can zoom independently; neither motion nor the grid ever needs rebuilding.
export function atmosphere(paintGround) {
  const canvas = document.getElementById('effects'),
    light = document.getElementById('light');
  const c = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coords = Array.from({ length: 1300 }, () => [
    Math.random(),
    Math.random(),
    Math.random(),
    Math.random(),
  ]);
  let w = 0,
    h = 0,
    area = 0,
    drawn = false,
    previous = 0,
    elapsed = 0,
    drift = 0,
    down = 0;
  let state,
    from,
    target,
    changed = 0,
    lastPalette = '',
    lastStyle = '',
    lastLight = -Infinity;

  function setLight(s) {
    const colors = palette(s),
      key = colors.join('');
    if (key !== lastPalette) {
      paintGround(colors);
      lastPalette = key;
    }
    const style = [s.morning, s.daylight, s.glow, s.cloud, s.fog, s.dust]
      .map((n) => Math.round(n * 250))
      .join(',');
    if (style !== lastStyle) {
      wash(s, light);
      lastStyle = style;
    }
  }

  function resize() {
    const scale = Math.max(1.65, Math.min(3, innerWidth / 800));
    w = canvas.width = Math.max(1, Math.round(innerWidth / scale));
    h = canvas.height = Math.max(1, Math.round(innerHeight / scale));
    area = clamp((w * h) / 300000) * 0.8 + Math.min(1.1, (w * h) / 1500000);
    if (state) draw(state);
  }
  resize();
  window.addEventListener('resize', resize);

  // Paint moving cloud shadows and fog banks with soft edges, at a much
  // lower rate than rain or snow. They never become opaque over the hero.
  function banks(s) {
    const mist = Math.max(s.fog, s.dust);
    const shadow = clamp((s.cloud - 0.08) * 1.6) * (1 - 0.72 * s.cloud);
    if (shadow < 0.03 && mist < 0.02) return;
    const color = mist > 0.02 ? (s.dust > 0.1 ? '219,186,132' : '210,230,246') : '27,49,87';
    const count = mist > 0.02 ? 7 : 4;
    c.save();
    c.scale(1, mist > 0.02 ? 0.42 : 0.72);
    for (let i = 0; i < count; i++) {
      const [a, b, z] = coords[i];
      const radius = (0.26 + a * 0.26) * Math.max(360, w);
      const x =
        mod((b + i / count) * (w + radius * 2) + (drift * 0.2 + elapsed * 3) * (0.6 + z), w + radius * 2) -
        radius;
      const y = ((i + z * 0.8) * h) / (count * (mist > 0.02 ? 0.42 : 0.72));
      const g = c.createRadialGradient(x, y, 0, x, y, radius);
      g.addColorStop(0, 'rgba(' + color + ',' + (mist > 0.02 ? 0.33 * mist : 0.19 * shadow) + ')');
      g.addColorStop(1, 'rgba(' + color + ',0)');
      c.fillStyle = g;
      c.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
    }
    c.restore();
  }

  function draw(s) {
    c.clearRect(0, 0, w, h);
    drawn = true;
    banks(s);
    const dim = 1 - s.daylight;
    if (s.gale > 0.02 || s.dust > 0.02) {
      c.fillStyle = s.dust ? '#ebc587' : '#cceaf3';
      c.globalAlpha = 0.24;
      for (let i = 0; i < Math.min(1200, area * (s.dust * 490 + s.gale * 47)); i++) {
        const [a, b, z, k] = coords[i];
        const x = mod(a * w + drift * (1 + z) + elapsed * 15, w);
        const y = mod(b * h + down * (1 + z) * 0.38 + Math.sin(elapsed * 2 + k * 100) * 4, h);
        const length = s.dust ? 1 + 2 * k : 9 + 22 * k;
        c.fillRect(Math.floor(x), Math.floor(y), Math.round(length), 1);
        if (!s.dust) c.fillRect(Math.floor(x + length) - 1, Math.floor(y) - 1, 4, 1);
      }
    }
    if (s.rain > 0.005) {
      const count = Math.min(1200, Math.round(area * s.rain * 790));
      const color = s.ice ? '#cbf5ff' : dim > 0.4 ? '#b1d7ff' : '#e5faff';
      c.strokeStyle = color;
      c.fillStyle = color;
      c.lineWidth = 1;
      const lean = (s.windX * 2.5 + 8) / 300;
      c.globalAlpha = 0.39 + s.ice * 0.2;
      c.beginPath();
      for (let i = 0; i < count; i++) {
        const [a, b, z, k] = coords[i];
        const speed = 230 + 240 * z;
        const x = mod(w * a + (drift * 1.3 + elapsed * 8) * (0.6 + z), w + 14) - 7;
        const y = mod(h * b + elapsed * speed + down * 0.24, h + 18) - 12;
        const length = (2 + z * 5) * (0.7 + 0.6 * s.rain);
        c.moveTo(x, y);
        c.lineTo(x + length * lean, y + length);
        // Short-lived splashes have their own ground position and lifetime.
        const t = mod(k + elapsed * 1.7, 1);
        if (t < 0.17) {
          const u = Math.floor(b * w),
            v = Math.floor(a * h);
          const r = 1 + Math.floor(t * 20);
          c.fillRect(u - r, v, 2, 1);
          c.fillRect(u + r, v, 2, 1);
          if (t < 0.06) c.fillRect(u, v - 2, 1, 1);
        }
      }
      c.stroke();
    }
    if (s.snow > 0.005) {
      c.fillStyle = '#f7fcff';
      for (let i = 0; i < Math.min(1200, area * s.snow * 995); i++) {
        const [a, b, z, k] = coords[i];
        const sway = Math.sin(elapsed * (1.3 + k) + a * 25) * (4 + z * 6);
        const x = Math.floor(mod(w * a + drift * (0.54 + z * 0.85) + sway, w + 6)) - 3;
        const y = Math.floor(mod(h * b + elapsed * (15 + z * 37) + down * 0.16, h + 8)) - 4;
        const size = z > 0.6 ? 2 : 1;
        c.globalAlpha = 0.34 + z * 0.65;
        c.fillRect(x, y, size, size);
        if (z > 0.91) {
          c.fillRect(x - 1, y + 1, 4, 1);
          c.fillRect(x, y - 1, 1, 4);
        }
      }
    }
    if (s.hail > 0.005) {
      c.fillStyle = '#dbfaff';
      c.globalAlpha = 0.95;
      for (let i = 0; i < Math.min(1150, s.hail * 390 * area); i++) {
        const [a, b, z, k] = coords[i + 50];
        const t = mod(k + elapsed * (1.6 + z), 1);
        const x = Math.floor(mod(w * a + drift * 0.53, w));
        const bounce = t < 0.82 ? 190 * (0.82 - t) : 8 * Math.sin(((t - 0.82) * Math.PI) / 0.18);
        const y = Math.floor(mod(h * b - bounce, h));
        c.fillRect(x, y, 2, 2);
        c.fillRect(x + 1, y - 1, 1, 1);
      }
    }
    if (s.storm > 0.02 && !reduced) {
      // A single soft sheet of light, spaced well apart even in a heavy storm.
      const t = elapsed % 12.7;
      if (t > 6 && t < 6.48) {
        c.globalAlpha = 0.22 * s.storm * Math.sin(((t - 6) * Math.PI) / 0.48);
        c.fillStyle = '#e5edff';
        c.fillRect(0, 0, w, h);
      }
    }
    c.globalAlpha = 1;
  }

  function set(s, transition) {
    if (transition && state && !reduced) {
      from = { ...state };
      changed = performance.now();
    }
    target = s;
    if (!from) {
      state = s;
      setLight(s);
      if (reduced) draw(s);
    }
  }
  function tick(now) {
    if (reduced || !state) return;
    const fast = from || state.rain || state.snow || state.hail || state.gale || state.dust;
    if (now - previous < (fast ? 15 : 85)) return;
    const dt = Math.min(0.08, Math.max(0, (now - previous) / 1000));
    previous = now;
    if (from) {
      const f = clamp((now - changed) / 4200),
        k = f * f * (3 - 2 * f);
      state = { ...target };
      for (const key of fadeKeys) state[key] = mix(Number(from[key]), Number(target[key]), k);
      if (f >= 1) {
        from = null;
        state = target;
      }
      if (!from || now - lastLight > 125) {
        setLight(state);
        lastLight = now;
      }
    }
    if (!from && !fast && state.cloud <= 0.08 && !state.fog) {
      if (drawn) {
        c.clearRect(0, 0, w, h);
        drawn = false;
      }
      return;
    }
    elapsed += dt;
    drift += state.windX * dt * 2.0;
    down += state.windY * dt * 2.0;
    draw(state);
  }
  return { set, tick };
}
