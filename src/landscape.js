// Small, integer-coordinate illustrations shared by the two in-game panels.
function round(c, x, y, r, color) {
  c.fillStyle = color;
  for (let i = -r; i <= r; i++) {
    const d = Math.floor(Math.sqrt((r + 0.15) ** 2 - i * i));
    c.fillRect(x - d, y + i, 2 * d + 1, 1);
  }
}

function shine(c, x, y, size = 1) {
  c.fillRect(x - size, y, 1 + size * 2, 1);
  c.fillRect(x, y - size, 1, 1 + size * 2);
}

function orb(c, x, y, night, background) {
  if (night) {
    round(c, x, y, 7, '#91afd7');
    round(c, x, y - 1, 6, '#fff9ca');
    round(c, x + 3, y - 3, 5, background);
    c.fillStyle = '#ffe69a';
    shine(c, x + 5, y - 5);
    c.fillRect(x + 7, y, 1, 1);
  } else {
    c.fillStyle = '#ffc450';
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      c.fillRect(x + Math.round(Math.cos(a) * 9) - 1, y + Math.round(Math.sin(a) * 9) - 1, 2, 2);
    }
    round(c, x, y, 6, '#f69435');
    round(c, x, y - 1, 5, '#ffcf4b');
    round(c, x - 1, y - 2, 3, '#fff5a4');
  }
}

function cloud(c, x, y, top, base) {
  c.fillStyle = base;
  c.fillRect(x + 2, y + 6, 15, 4);
  c.fillRect(x, y + 5, 19, 3);
  c.fillRect(x + 1, y + 3, 17, 3);
  c.fillRect(x + 5, y + 1, 9, 4);
  c.fillStyle = top;
  c.fillRect(x + 6, y, 7, 2);
  c.fillRect(x + 4, y + 2, 11, 3);
  c.fillRect(x + 2, y + 4, 15, 2);
  c.fillRect(x + 1, y + 6, 16, 1);
  c.fillRect(x + 4, y + 7, 10, 1);
}

export function symbol(c, s) {
  c.clearRect(0, 0, 24, 24);
  const wet = s.rain > 0 || s.snow > 0 || s.hail > 0 || s.storm > 0;
  const mist = s.fog > 0.25 || s.dust > 0.2;
  const partly = s.cloud >= 0.17 && s.cloud < 0.76;
  if (!wet && (s.cloud < 0.76 || mist))
    orb(c, partly || mist ? 10 : 12, partly || mist ? 10 : 12, !s.sunUp, '#303e59');
  if (mist && !wet) {
    c.fillStyle = s.dust > 0.2 ? '#f2cc89' : '#cfdfec';
    for (let i = 0; i < 3; i++) c.fillRect(i === 1 ? 5 : 1, 12 + i * 4, 18, 2);
  } else if (wet || s.cloud >= 0.17) {
    cloud(c, 3, wet ? 2 : partly ? 10 : 6, wet ? '#b2c8e1' : '#effbfe', wet ? '#7186b0' : '#95b8dd');
  }
  if (s.rain > 0) {
    c.fillStyle = s.ice ? '#c4ecff' : '#65cbff';
    for (const x of [6, 12, 18]) {
      c.fillRect(x, 14, 2, 3);
      c.fillRect(x - 1, 17, 2, 2);
    }
  }
  if (s.snow > 0 || s.hail > 0) {
    c.fillStyle = '#efffff';
    for (const [x, y] of [
      [6, 16],
      [12, 20],
      [18, 16],
    ]) {
      if (s.hail > 0) c.fillRect(x, y, 3, 3);
      else shine(c, x, y, 2);
    }
  }
  if (s.storm > 0) {
    c.fillStyle = '#ffd451';
    for (let i = 0; i < 6; i++) c.fillRect(10 + (i % 3) - Math.floor(i / 3) * 3, 19 - i * 2, 5, 2);
    c.fillRect(9, 21, 2, 2);
  } else if (!wet && s.gale > 0) {
    c.fillStyle = '#b8f4ff';
    c.fillRect(1, 15, 15, 2);
    c.fillRect(5, 19, 17, 2);
    c.fillRect(16, 13, 2, 4);
    c.fillRect(20, 17, 2, 3);
  }
  if (!s.available) {
    c.fillStyle = '#303e59';
    c.fillRect(13, 13, 11, 11);
    c.fillStyle = '#ffde95';
    for (const x of [14, 18, 22]) c.fillRect(x, 19, 2, 2);
  }
}

const day = [
  '#63bde5',
  '#9fdef1',
  '#d2f2f1',
  '#94c8cd',
  '#558da6',
  '#326683',
  '#236175',
  '#327b75',
  '#88be70',
  '#c8e57c',
];
const dusk = [
  '#656196',
  '#ce8699',
  '#ffd09a',
  '#ae7f94',
  '#775983',
  '#494574',
  '#393a63',
  '#503d64',
  '#966377',
  '#df9776',
];
const dark = [
  '#132447',
  '#2b437b',
  '#7889b1',
  '#455689',
  '#344571',
  '#25365c',
  '#132543',
  '#1a3352',
  '#284365',
  '#426986',
];
const gray = [
  '#526888',
  '#869fb5',
  '#bed2d8',
  '#8499b0',
  '#617d94',
  '#425e7d',
  '#244459',
  '#35626b',
  '#658878',
  '#89ac8a',
];
const snowy = [
  '#5084b6',
  '#8cc0e3',
  '#e1f5fa',
  '#bcd9eb',
  '#86b1ce',
  '#527fa6',
  '#27527a',
  '#497d9d',
  '#aad0e7',
  '#e7f6ff',
];

export function landscape(c, s) {
  const palette = !s
    ? day
    : s.daylight < 0.16
      ? dark
      : s.glow > 0.45
        ? dusk
        : s.snow > 0 || s.ice
          ? snowy
          : s.cloud > 0.65 || s.fog > 0.35
            ? gray
            : day;
  const [top, mid, horizon, far, ridge, water, pine, tree, land, grass] = palette;
  const rect = (x, y, w, h, color) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  const grad = c.createLinearGradient(0, 0, 0, 53);
  grad.addColorStop(0, top);
  grad.addColorStop(0.56, mid);
  grad.addColorStop(1, horizon);
  rect(0, 0, 180, 78, grad);
  const openSky = s && s.cloud < 0.76 && s.fog < 0.35 && s.dust < 0.3;
  if (openSky && !s.sunUp) {
    c.fillStyle = '#fff7c1';
    for (let i = 0; i < 29; i++) {
      const x = (i * 83 + 11) % 180,
        y = 2 + ((i * i * 7 + i * 23) % 28);
      if (i % 7 === 0) shine(c, x, y);
      else c.fillRect(x, y, 1, 1);
    }
  }
  if (openSky) {
    const p = s.orbit;
    const x = Math.round(14 + p * 152),
      y = Math.round(36 - 22 * Math.sin(p * Math.PI));
    if (s.sunUp) {
      round(c, x, y, 11, '#fff6b344');
      round(c, x, y, 8, '#fff0a1');
      round(c, x, y, 6, '#ffffce');
    } else {
      round(c, x, y, 7, '#f7f2c7');
      round(c, x - 3, y - 2, 2, '#e7dfb2');
      round(c, x + 2, y + 3, 1, '#e7dfb2');
    }
  }
  for (const [x, y] of [
    [-7, 10],
    [23, 20],
    [132, 7],
    [162, 17],
    [64, 8],
    [109, 25],
    [95, 4],
    [41, 2],
  ].slice(0, s ? Math.ceil(s.cloud * 8) : 4)) {
    cloud(c, x, y, palette === dark ? '#495d8c' : '#effbff', palette === dark ? '#364775' : '#bbdfec');
    rect(x - 6, y + 8, 29, 2, palette === dark ? '#364775' : '#d2eefa');
  }
  for (let x = 0; x < 180; x += 2) {
    const a = Math.round(32 + Math.sin(x / 13) * 4 + Math.cos(x / 9) * 3 + Math.sin(x / 3) * 1.6);
    const b = Math.round(41 + Math.sin(x / 17) * 5 + Math.cos(x / 6) * 2 + Math.sin(x / 2) * 1.3);
    rect(x, a, 2, 50 - a, far);
    if (a < 30) rect(x, a, 2, 30 - a, palette === dark ? '#7482a1' : horizon);
    rect(x, b, 2, 51 - b, ridge);
  }
  rect(0, 50, 180, 28, water);
  for (let i = 0; i < 42; i++) rect((i * 73) % 177, 51 + ((i * 19) % 19), 2 + (i % 5), 1, far);
  function fir(x, y, h) {
    rect(x - 1, y - h, 2, h, pine);
    for (let i = 0; i < 3; i++) {
      const r = 3 + i * 2;
      for (let k = 0; k < r; k++) {
        const dy = y - h + i * 5 + 2 * k;
        rect(x - k, dy, k * 2 + 1, 2, pine);
        rect(x - k, dy, k + 1, 1, tree);
        if (palette === snowy && k % 2 === 0) rect(x - k, dy, k * 2 + 1, 1, grass);
      }
    }
  }
  for (const [x, y, h] of [
    [11, 56, 27],
    [1, 58, 32],
    [26, 57, 22],
    [157, 54, 21],
    [171, 56, 29],
    [179, 61, 29],
  ])
    fir(x, y, h);
  for (let x = 0; x < 180; x += 3) {
    const y = s
      ? Math.floor(64 - Math.abs(x - 90) * 0.12 + Math.sin(x / 7))
      : Math.floor(56 - 0.058 * Math.abs(x - 90) + Math.sin(x / 9));
    rect(x, y, 3, 80 - y, land);
    rect(x, y - 1, 3, 2, grass);
    if (x % 9 === 0) rect(x + 1, y - 3, 1, 3, grass);
  }
  for (let i = 0; i < 42; i++) {
    const x = (i * 59) % 179,
      y = 61 + ((i * 7) % 18);
    rect(x, y, 3, 1, i % 4 ? grass : tree);
    if (!s && i % 4 === 0) {
      rect(x + 1, y - 4, 1, 4, tree);
      rect(x, y - 4, 3, 2, i % 3 ? '#fff1af' : '#f68369');
    }
  }
  if (!s) {
    rect(61, 65, 58, 4, '#4b8973');
    rect(57, 62, 66, 5, '#4b8973');
    rect(62, 57, 56, 9, '#476682');
    rect(59, 59, 62, 5, '#476682');
    rect(61, 55, 58, 8, '#90abbc');
    rect(64, 54, 52, 11, '#90abbc');
    rect(64, 53, 52, 9, '#dce9e5');
    rect(61, 55, 58, 5, '#dce9e5');
    rect(66, 53, 48, 1, '#fff9df');
    rect(61, 55, 3, 2, '#fff9df');
    rect(74, 57, 32, 4, '#99afbb');
    rect(78, 56, 24, 6, '#99afbb');
    return;
  }
  if (s.rain || s.snow || s.hail) {
    for (let i = 0; i < Math.ceil(105 * (s.rain + s.snow + s.hail)); i++) {
      const x = (i * 67 + 13) % 180,
        y = (i * i * 19 + i * 41 + 3) % 77;
      if (s.snow && (!s.rain || i % 2 === 0)) rect(x, y, 1 + (i % 2), 1 + (i % 2), '#ffffffea');
      else if (s.hail && i % 3 === 0) rect(x, y, 2, 2, '#cff6ff');
      else {
        rect(x, y, 1, 3, '#b7e5ffc9');
        rect(x - 1, y + 3, 1, 2, '#b7e5ffb0');
      }
    }
  }
  if (s.fog || s.dust) rect(0, 0, 180, 78, s.dust ? '#c5ab7959' : '#cddeed50');
}
