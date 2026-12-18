import spriteSheet from '../assets/tiles.png';
import { custom, validBrush } from './tiles.js';
import { baseId, direction, pieceOf, tileNames } from './catalog.js';

const sheet = new Image();
sheet.src = spriteSheet;
export const loadMaterials = () => sheet.decode();

export function surface(size = 48) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  return canvas;
}

// Original tile artwork on a 24-unit pixel grid. Base textures tile to their
// edges. The other motifs keep their transparent areas when stacked.
function material(id) {
  const image = surface(),
    c = image.getContext('2d');
  c.scale(2, 2);
  const box = (x, y, w, h, color) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  const fill = (color) => box(0, 0, 24, 24, color);
  let seed = 19;
  const random = (n) => {
    seed = (seed * 16807) % 2147483647;
    return Math.floor((seed / 2147483647) * n);
  };
  const flecks = (amount, colors) => {
    for (let i = 0; i < amount; i++)
      box(random(24), random(24), 1 + random(3), 1, colors[random(colors.length)]);
  };
  if (id === 'grass') {
    fill('#71b651');
    flecks(62, ['#67ad4e', '#81c45e', '#78bd52', '#5fa548']);
    for (const [x, y] of [
      [3, 4],
      [14, 2],
      [8, 13],
      [17, 17],
      [19, 7],
      [2, 21],
      [11, 20],
    ]) {
      box(x, y, 3, 1, '#519641');
      box(x + 1, y - 2, 1, 2, '#b2df66');
      box(x - 1, y - 1, 1, 1, '#91d557');
      box(x + 3, y - 1, 1, 1, '#49943e');
    }
  } else if (id === 'dirt') {
    fill('#c48455');
    flecks(49, ['#d49661', '#b4764f', '#cc8e56', '#af734d']);
    for (const [x, y] of [
      [3, 4],
      [15, 9],
      [7, 17],
      [21, 21],
      [18, 2],
    ]) {
      box(x - 1, y + 1, 4, 1, '#995d3e');
      box(x, y - 1, 2, 2, '#e5ae75');
      box(x + 2, y, 1, 1, '#a96644');
    }
  } else if (id === 'sand') {
    fill('#efca83');
    flecks(49, ['#ddad67', '#ffe09c', '#f7d591']);
    for (const [x, y] of [
      [3, 3],
      [14, 8],
      [7, 15],
      [16, 20],
    ]) {
      box(x, y, 4, 1, '#dfb470');
      box(x + 4, y - 1, 3, 1, '#dfb470');
      box(x, y - 1, 4, 1, '#ffe5a1');
    }
  } else if (id === 'water') {
    fill('#3b9fca');
    for (let y = 0; y < 24; y += 4) {
      const offset = ((y * 5) / 2) % 24;
      for (let x = offset - 24; x <= 24; x += 12) {
        box(x, y + 1, 7, 2, '#328dbf');
        box(x + 7, y, 5, 2, '#328dbf');
        box(x + 1, y, 6, 1, '#58c6de');
        box(x + 7, y - 1, 3, 1, '#7bdeed');
      }
    }
    for (const [x, y] of [
      [3, 4],
      [14, 15],
      [6, 21],
      [19, 7],
    ]) {
      box(x, y, 3, 1, '#b4f6f7');
      box(x + 3, y - 1, 1, 1, '#8bedee');
    }
  } else if (id === 'stone') {
    fill('#525e73');
    for (let y = 0; y < 24; y += 6)
      for (let x = y % 12 ? -6 : 0; x < 24; x += 12) {
        box(x + 1, y, 10, 5, '#7a879a');
        box(x, y + 1, 11, 3, '#a3afbd');
        box(x + 1, y, 9, 1, '#c9d2d4');
        box(x, y + 1, 1, 2, '#b9c9d3');
        box(x + 2 + random(5), y + 2, 2, 1, '#94a1b1');
        box(x + 9, y + 4, 1, 1, '#64758a');
      }
  } else if (id === 'wood') {
    fill('#71412d');
    for (let y = 0; y < 24; y += 6) {
      const seam = y % 12 ? 14 : 3;
      box(0, y + 1, 24, 4, y % 12 ? '#b66c3d' : '#c17b47');
      box(0, y + 1, 24, 1, '#e69f5f');
      box(0, y + 5, 24, 1, '#975337');
      box(seam, y, 1, 6, '#724032');
      box(seam + 1, y + 1, 1, 4, '#d99552');
      box(seam + 2, y + 3, 1, 1, '#6a4936');
      box((seam + 6) % 24, y + 3, 5, 1, '#a96036');
      box(random(19), y + 4, 4, 1, '#db8e4f');
    }
  } else if (id === 'flower') {
    for (const [x, y, petals] of [
      [5, 6, '#fffbee'],
      [16, 4, '#ffc5e3'],
      [11, 13, '#fff5b2'],
      [19, 15, '#fffdf0'],
      [4, 16, '#ffb7ce'],
    ]) {
      box(x - 3, y + 4, 7, 1, '#23593459');
      box(x, y, 1, 5, '#316d38');
      box(x - 2, y + 2, 2, 1, '#548b36');
      box(x + 1, y + 3, 2, 1, '#3a803c');
      box(x + 2, y + 2, 2, 1, '#9bc755');
      box(x - 2, y - 1, 5, 3, '#c67c63');
      box(x - 1, y - 2, 3, 5, petals);
      box(x - 2, y - 1, 5, 2, petals);
      box(x, y - 1, 1, 2, '#f9b832');
    }
  } else if (id === 'fence') {
    box(0, 19, 24, 2, '#323e3954');
    for (const y of [7, 14]) {
      box(0, y, 24, 5, '#59372d');
      box(0, y + 1, 24, 1, '#fdcc85');
      box(0, y + 2, 24, 2, '#bf7950');
      box(9, y + 3, 4, 1, '#985036');
    }
    for (const x of [3, 16]) {
      box(x, 4, 5, 17, '#54352b');
      box(x + 1, 3, 3, 1, '#704034');
      box(x + 1, 5, 3, 15, '#d8904e');
      box(x + 1, 4, 3, 2, '#ffce84');
      box(x + 3, 6, 1, 14, '#a05a35');
      box(x + 2, 9, 1, 1, '#563c35');
      box(x + 2, 16, 1, 1, '#684431');
    }
  } else if (id === 'shrub' || id === 'crown') {
    const crown = id === 'crown';
    function leaves(x, y, r) {
      for (let k = -r; k <= r; k++) {
        const d = Math.round(Math.sqrt((r + 0.24) ** 2 - k * k));
        box(x - d, y + k, d * 2 + 1, 1, '#1d513d');
        if (d > 1 && k < r) box(x - d + 1, y + k, d * 2 - 1, 1, k > 1 ? '#297449' : '#399447');
        if (k < 0) box(x - d + 1, y + k, Math.max(1, d * 2 - 2), 1, k < -r + 2 ? '#97d85d' : '#68ba4a');
      }
      for (let i = 0; i < r; i++)
        box(x + random(r + 1) - Math.floor(r / 2), y - r + random(r), 2, 1, i % 2 ? '#addc61' : '#4fa541');
    }
    box(3, 19, 18, 3, '#244b386b');
    if (crown) {
      for (const [x, y, r] of [
        [7, 14, 7],
        [16, 14, 7],
        [12, 17, 6],
        [5, 10, 5],
        [18, 9, 5],
        [11, 10, 6],
        [11, 5, 5],
      ])
        leaves(x, y, r);
    } else {
      leaves(7, 15, 5);
      leaves(17, 15, 5);
      leaves(12, 16, 5);
      leaves(11, 11, 6);
      for (const [x, y] of [
        [4, 14],
        [9, 9],
        [13, 12],
        [18, 14],
        [10, 17],
      ]) {
        box(x, y, 2, 2, '#9f3040');
        box(x, y, 2, 1, '#ff7665');
        box(x, y, 1, 1, '#ffcc92');
      }
    }
  }
  return image;
}

// Palette thumbnails never allocate sprites in the game's WebGL texture.
export function thumbnail(item, id = item.id) {
  if (item.x === undefined) return materialImage(id);
  const image = surface(item.w * 16);
  image.height = item.h * 16;
  image
    .getContext('2d')
    .drawImage(sheet, item.x * 16, item.y * 16, image.width, image.height, 0, 0, image.width, image.height);
  return orient(image, direction(id));
}

function sourceImage(id) {
  const piece = pieceOf(id);
  if (piece) {
    const image = surface(),
      ctx = image.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sheet, piece.x * 16, piece.y * 16, 16, 16, 0, 0, 48, 48);
    return image;
  }
  if (Object.hasOwn(tileNames, id)) return material(id);
  if (!custom(id) || !validBrush(id)) throw new Error('无法读取瓦片。');
  const pixels = Uint8ClampedArray.from(atob(id.slice(3)), (s) => s.charCodeAt(0));
  const image = surface();
  image.getContext('2d').putImageData(new ImageData(pixels, 48, 48), 0, 0);
  return image;
}

export function materialImage(id) {
  return orient(sourceImage(baseId(id)), direction(id));
}

function orient(source, d) {
  if (!d) return source;
  const image = surface(d & 1 ? source.height : source.width);
  image.height = d & 1 ? source.width : source.height;
  const ctx = image.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.translate(image.width / 2, image.height / 2);
  ctx.rotate(((d & 3) * Math.PI) / 2);
  if (d & 4) ctx.scale(-1, 1);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return image;
}

// Import exactly one tile. Keep only decoded pixels, never a filename,
// metadata, or a URL supplied by another browser.
export async function importTile(file) {
  const head = new Uint8Array(await file.slice(0, 24).arrayBuffer());
  if (head.length !== 24 || ![137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => b === head[i]))
    throw new Error('请选择一张 48 × 48 像素的 PNG 瓦片。');
  const png = new DataView(head.buffer);
  if (png.getUint32(16) !== 48 || png.getUint32(20) !== 48) throw new Error('瓦片尺寸必须是 48 × 48 像素。');
  let source;
  try {
    source = await createImageBitmap(file);
  } catch {
    throw new Error('图片无法读取，请重新导出 PNG。');
  }
  const ctx = surface().getContext('2d');
  ctx.drawImage(source, 0, 0);
  source.close();
  const pixels = ctx.getImageData(0, 0, 48, 48).data;
  if (!pixels.some((n, i) => i % 4 === 3 && n > 0)) throw new Error('这张瓦片完全透明，请选择其他图片。');
  return 'px:' + btoa(String.fromCharCode(...pixels));
}
