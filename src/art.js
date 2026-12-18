import walker from '../assets/$Rover.png';
import money from '../assets/px.png';

export const TILE = 48;

const typeface = {
  0: [14, 17, 17, 17, 17, 17, 14],
  1: [4, 12, 4, 4, 4, 4, 14],
  2: [14, 17, 1, 6, 8, 16, 31],
  3: [30, 1, 1, 14, 1, 1, 30],
  4: [2, 6, 10, 18, 31, 2, 2],
  5: [31, 16, 16, 30, 1, 1, 30],
  6: [14, 16, 16, 30, 17, 17, 14],
  7: [31, 1, 2, 4, 8, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14],
  9: [14, 17, 17, 15, 1, 1, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  X: [17, 17, 10, 4, 10, 17, 17],
  '+': [0, 4, 4, 31, 4, 4, 0],
};

function text(ctx, str, x, y, color) {
  ctx.fillStyle = color;
  for (const letter of str) {
    typeface[letter].forEach((row, j) => {
      for (let i = 0; i < 5; i++) if (row & (16 >> i)) ctx.fillRect(x + i, y + j, 1, 1);
    });
    x += 6;
  }
}

const count = document.getElementById('count');
export function displayTotal(amount, animate = false) {
  const value = String(amount);
  const width = value.length * 6 + 14;
  if (count.width !== width) count.width = width;
  const c = count.getContext('2d');
  c.clearRect(0, 0, width, count.height);
  text(c, value, 0, 0, '#fffdf0');
  text(c, 'PX', count.width - 11, 0, '#ffda61');
  count.setAttribute('aria-label', value + ' PX');
  if (animate) {
    const icon = document.getElementById('coin');
    icon.getAnimations().forEach((a) => a.cancel());
    icon.animate(
      [{ transform: 'none' }, { transform: 'translateY(-4px) scale(1.12)' }, { transform: 'none' }],
      { duration: 170, easing: 'steps(5)' },
    );
  }
}

function tile(ctx, n, colors) {
  const rect = (x, y, w, h, c) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  };
  rect(0, 0, 48, 48, colors[0]);
  rect(1, 1, 47, 47, colors[1]);
  rect(2, 2, 46, 46, colors[2 + n]);
  rect(0, 0, 2, 2, colors[4]);
  rect(1, 47, 47, 1, colors[5]);
}
function shadow(ctx, w, h, tint) {
  ctx.fillStyle = tint;
  for (let i = 0; i < h; i++) {
    const l = Math.round((w / 2) * Math.sqrt(1 - ((2 * i + 1 - h) / h) ** 2));
    ctx.fillRect(w / 2 - l, i, 2 * l, 1);
  }
}

// The ownership mark is independent of a tile's layers and the coin on it.
function ownershipFill(ctx, mine) {
  ctx.fillStyle = mine ? '#22db9770' : '#a060f576';
  ctx.fillRect(2, 2, 45, 45);
  ctx.lineWidth = 2;
  ctx.strokeStyle = mine ? '#208d77' : '#8155be';
  if (!mine) ctx.setLineDash([6, 4]);
  ctx.strokeRect(2, 2, 44, 44);
}
function ownershipMark(ctx, mine) {
  const ink = mine ? '#115047' : '#483074';
  const accent = mine ? '#62efb7' : '#c3a2ff';
  const rows = mine
    ? [
        '  ########  ',
        ' ########## ',
        '##++++++++##',
        '##++++++#+##',
        '##+++++##+##',
        '##+#++##++##',
        '##+####+++##',
        '##++##++++##',
        '##++++++++##',
        '##++++++++##',
        ' ########## ',
        '  ########  ',
      ]
    : [
        '     ##     ',
        '    ####    ',
        '   ##++##   ',
        '  ##++++##  ',
        ' ##++++++## ',
        '##+++##+++##',
        '##+++##+++##',
        ' ##++++++## ',
        '  ##++++##  ',
        '   ##++##   ',
        '    ####    ',
        '     ##     ',
      ];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] === ' ') continue;
      ctx.fillStyle = row[x] === '#' ? ink : accent;
      ctx.fillRect(x, y, 1, 1);
    }
  });
}

// A single texture keeps the entire visible grid, coins and character in one draw.
export async function atlas() {
  const body = new Image(),
    coin = document.getElementById('coin');
  body.src = walker;
  coin.src = money;
  await Promise.all([body.decode(), coin.decode()]);
  const image = document.createElement('canvas');
  image.width = 512;
  image.height = 512;
  const c = image.getContext('2d');
  c.imageSmoothingEnabled = false;
  const part = (x, y, w, h, draw) => {
    c.save();
    c.translate(x, y);
    c.beginPath();
    c.rect(0, 0, w, h);
    c.clip();
    draw?.(c);
    c.restore();
    return { x, y, w, h };
  };
  // Uploaded frames can be opaque right up to the edge. Keep an empty
  // texel around each so filtering never reveals an adjacent animation.
  const stride = TILE + 2;
  const hero = Array.from({ length: 12 }, (_, i) =>
    part((i % 3) * stride + 1, Math.floor(i / 3) * stride + 1, TILE, TILE),
  );
  function setHero(sheet) {
    c.clearRect(0, 0, stride * 3, stride * 4);
    hero.forEach(({ x, y }, i) => {
      c.drawImage(sheet, (i % 3) * TILE, Math.floor(i / 3) * TILE, TILE, TILE, x, y, TILE, TILE);
    });
  }
  setHero(body);
  // Copy the neighbouring tile's one-texel rim into the atlas gutter so a
  // fractional camera offset can't reveal a line between adjacent tiles.
  const tiles = [0, 1].map((n) => ({ x: 151 + 50 * n, y: 1, w: TILE, h: TILE }));
  const materials = new Map();
  let light = '',
    column = 0,
    row = 0,
    block;
  const free = [
    [256, 0],
    [0, 256],
    [256, 256],
  ];
  // Reserve the first 256x256 block for the character, HUD and coins.
  // Each new block contains 25 independent tile sprites with gutters.
  function nextSlot() {
    if (!row && !column) {
      if (!free.length) {
        const copy = document.createElement('canvas');
        copy.width = image.width;
        copy.height = image.height;
        copy.getContext('2d').drawImage(image, 0, 0);
        // Grow in two dimensions so a town full of distinct house pieces
        // doesn't overflow the GPU's maximum texture height.
        if (image.width < image.height) image.width *= 2;
        else image.height *= 2;
        c.imageSmoothingEnabled = false;
        c.drawImage(copy, 0, 0);
        for (let y = 0; y < image.height; y += 256)
          for (let x = 0; x < image.width; x += 256)
            if (x >= copy.width || y >= copy.height) free.push([x, y]);
      }
      block = free.pop();
    }
    const x = block[0] + column * stride + 1;
    const y = block[1] + row * stride + 1;
    if (++column === 5) {
      column = 0;
      row = (row + 1) % 5;
    }
    return { x, y, w: TILE, h: TILE };
  }
  function paint(sprite, source) {
    const { x, y } = sprite;
    c.save();
    c.clearRect(x - 1, y - 1, 50, 50);
    c.drawImage(source, x, y);
    if (light) {
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = light;
      c.fillRect(x, y, TILE, TILE);
    }
    c.restore();
    // Extend the edge by one texel on all sides without bringing in
    // neighboring sprites at fractional camera positions.
    for (const delta of [-1, 48]) {
      const side = delta < 0 ? 0 : 47;
      c.drawImage(image, x + side, y, 1, 48, x + delta, y, 1, 48);
    }
    for (const delta of [-1, 48]) {
      const side = delta < 0 ? 0 : 47;
      c.drawImage(image, x - 1, y + side, 50, 1, x - 1, y + delta, 50, 1);
    }
  }
  function addMaterial(id, source) {
    if (materials.has(id)) return materials.get(id).sprite;
    const sprite = nextSlot();
    materials.set(id, { source, sprite });
    paint(sprite, source);
    return sprite;
  }
  const ghost = document.createElement('canvas');
  ghost.width = ghost.height = TILE;
  const g = ghost.getContext('2d');
  const preview = addMaterial('preview', ghost);
  function previewMaterial(source) {
    g.clearRect(0, 0, TILE, TILE);
    g.globalAlpha = 0.7;
    g.drawImage(source, 0, 0);
    paint(preview, ghost);
    return preview;
  }
  function setGround(colors) {
    const [, green] = colors[2].match(/\d+/g).map(Number);
    const tint = green < 206 ? 'rgba(15,31,75,' + Math.min(0.53, (206 - green) / 255) + ')' : '';
    if (light !== tint) {
      light = tint;
      for (const { source, sprite } of materials.values()) paint(sprite, source);
    }
    tiles.forEach(({ x }, n) => {
      part(x - 1, 0, 50, 50, (ctx) => {
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            ctx.save();
            ctx.translate(1 + dx * TILE, 1 + dy * TILE);
            tile(ctx, (n + dx + dy) & 1, colors);
            ctx.restore();
          }
      });
    });
  }
  const coins = Array.from({ length: 6 }, (_, i) =>
    part(151 + 17 * i, 52, 15, 16, (ctx) => {
      ctx.drawImage(coin, 0, 0);
      if (!i) return;
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = '#fff9b0a8';
      for (let y = 0; y < 16; y++) ctx.fillRect(i * 6 - 9 - y, y, 3, 1);
    }),
  );
  const coinShadow = part(151, 72, 14, 4, (ctx) => shadow(ctx, 14, 4, '#3852763b'));
  const footShadow = part(170, 72, 32, 10, (ctx) => {
    shadow(ctx, 32, 10, '#273e642e');
    ctx.translate(5, 2);
    shadow(ctx, 22, 6, '#22365e5a');
  });
  const sparkle = part(209, 72, 7, 7, (ctx) => {
    ctx.fillStyle = '#ffe472';
    ctx.fillRect(2, 1, 3, 5);
    ctx.fillRect(1, 2, 5, 3);
    ctx.fillStyle = 'white';
    ctx.fillRect(3, 0, 1, 7);
    ctx.fillRect(0, 3, 7, 1);
  });
  const plus = part(221, 72, 14, 10, (ctx) => {
    for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) text(ctx, '+1', x, y, '#60391c');
    text(ctx, '+1', 1, 1, '#ffe967');
  });
  const focus = part(151, 88, 48, 48, (ctx) => {
    for (const [x, y] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      ctx.save();
      ctx.translate(x * 48, y * 48);
      ctx.scale(x ? -1 : 1, y ? -1 : 1);
      ctx.fillStyle = '#38486880';
      ctx.fillRect(0, 1, 11, 3);
      ctx.fillRect(0, 1, 3, 10);
      ctx.fillStyle = '#fffef5';
      ctx.fillRect(0, 0, 10, 2);
      ctx.fillRect(0, 0, 2, 10);
      ctx.restore();
    }
  });
  function marker(y, ink) {
    return part(151, y, TILE, TILE, (ctx) => {
      ctx.drawImage(image, focus.x, focus.y, TILE, TILE, 0, 0, TILE, TILE);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = ink;
      ctx.fillRect(0, 0, TILE, TILE);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = ink;
      ctx.fillRect(21, 0, 6, 2);
      ctx.fillRect(21, 46, 6, 2);
    });
  }
  const select = marker(139, '#ffe354');
  const remove = marker(190, '#ff7865');
  function ownerSprites(mine, y) {
    const fill = part(203, y, TILE, TILE, (ctx) => ownershipFill(ctx, mine));
    const mark = part(203, y + 51, 12, 12, (ctx) => ownershipMark(ctx, mine));
    return { fill, mark };
  }
  const owners = { mine: ownerSprites(true, 88), other: ownerSprites(false, 155) };
  const blocked = part(205, 222, 16, 16, ctx=>{
    for(const [edge,color] of [[0,'#4b2235'],[2,'#ea5264']]){
      ctx.fillStyle=color;
      ctx.fillRect(edge+3,edge,10-edge*2,16-edge*2);
      ctx.fillRect(edge,edge+3,16-edge*2,10-edge*2);
      ctx.fillRect(edge+1,edge+1,14-edge*2,14-edge*2);
    }
    ctx.fillStyle='#fff0cb';
    ctx.fillRect(4,7,8,2);
  });
  return {
    image,
    tiles,
    coins,
    hero,
    coinShadow,
    footShadow,
    sparkle,
    plus,
    focus,
    select,
    remove,
    owners,
    blocked,
    addMaterial,
    previewMaterial,
    body,
    setHero,
    setGround,
  };
}
