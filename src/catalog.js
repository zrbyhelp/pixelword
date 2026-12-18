import { atlasGroups } from './catalog-data.js';

// The first ten brushes keep their original IDs so existing maps still render.
export const tileNames = {
  grass: '草地',
  dirt: '泥土',
  sand: '沙地',
  water: '水面',
  stone: '石砖',
  wood: '木板',
  flower: '野花',
  shrub: '灌木',
  fence: '栅栏',
  crown: '树冠',
};
const originals = {
  地面: ['grass', 'dirt', 'sand', 'stone', 'wood'],
  植物: ['flower', 'shrub', 'crown'],
  水域: ['water'],
  围栏: ['fence'],
};

export const groups = new Map();
export const catalog = new Map();
const pieces = new Map();
for (const [category, rows] of Object.entries(atlasGroups)) {
  const builtins = (originals[category] ?? []).map((id) => [id, tileNames[id]]);
  const items = [];
  for (const [id, name, x, y, w = 1, h = 1, holes = [], anchor = Math.floor((w - 1) / 2)] of [
    ...builtins,
    ...rows,
  ]) {
    const multi = w * h > 1;
    const cells = [];
    let foot,
      distance = Infinity;
    for (let index = 0; index < w * h; index++) {
      if (holes.includes(index)) continue;
      const col = index % w,
        row = Math.floor(index / w);
      const brush = multi ? id + ':' + index : id;
      const cell = { col, row, brush };
      cells.push(cell);
      if (x !== undefined) pieces.set(brush, { x: x + col, y: y + row, name, multi });
      // Pick an occupied cell on the lowest row, as close to the door as possible.
      const score = (h - 1 - row) * w + Math.abs(col - anchor);
      if (score < distance) {
        foot = cell;
        distance = score;
      }
    }
    const item = { id, name, category, x, y, w, h, cells, multi, ax: foot.col, ay: foot.row };
    items.push(item);
    catalog.set(id, item);
  }
  groups.set(category, items);
}

// A stable suffix carries orientation in both whole brush IDs and saved cells.
// The low two bits are clockwise quarter turns. Bit 2 mirrors before rotation.
export const direction = (id) => (typeof id === 'string' && /~[1-7]$/.test(id) ? Number(id.slice(-1)) : 0);
export const baseId = (id) => (direction(id) ? id.slice(0, -2) : id);
const oriented = (id, d) => (d ? id + '~' + d : id);
export const pieceOf = (id) => pieces.get(baseId(id));
export const titleOf = (id) =>
  id === null ? '擦除' : (catalog.get(baseId(id))?.name ?? pieceOf(id)?.name ?? '自定义');

// Cars have hand-drawn views. A turn can change the number of occupied cells.
const views = [
  ...[16, 20, 24].map((y) => [
    'c-31-' + y + '-3x2',
    'c-31-' + (y + 2) + '-2x2',
    'c-34-' + y + '-3x2',
    'c-33-' + (y + 2) + '-2x2',
  ]),
  ...[15, 17].map((y) => ['u-15-' + y + '-2x1', 'u-17-' + y, 'u-18-' + y + '-2x1', 'u-20-' + y]),
];
export const usesTarget = (id) =>
  Boolean(catalog.get(baseId(id))?.multi || views.some((dirs) => dirs.includes(baseId(id))));
// Apply an outer rotation or reflection to an already oriented cell.
export const composeDirection = (d, outer) => ((d ^ outer) & 4) | ((outer + (outer & 4 ? -d : d)) & 3);
export const transformPiece = (id, d) =>
  id && d ? oriented(baseId(id), composeDirection(direction(id), d)) : id;
export function turn(id, mirror = false) {
  const key = baseId(id);
  const car = views.find((dirs) => dirs.includes(key));
  if (car) {
    const i = car.indexOf(key);
    if (!mirror) return car[(i + 1) % 4];
    if (i % 2 === 0) return car[(i + 2) % 4];
  }
  return transformPiece(id, mirror ? 4 : 1);
}

export function transformPoint({ w, h }, d, col, row) {
  if (d & 4) col = w - 1 - col;
  switch (d & 3) {
    case 1:
      return [h - 1 - row, col];
    case 2:
      return [w - 1 - col, h - 1 - row];
    case 3:
      return [row, w - 1 - col];
    default:
      return [col, row];
  }
}

const shapes = new Map();
export function shapeFor(id) {
  if (shapes.has(id)) return shapes.get(id);
  const item = catalog.get(baseId(id));
  if (!item) return null;
  const d = direction(id),
    swap = d & 1;
  const w = swap ? item.h : item.w,
    h = swap ? item.w : item.h;
  const [ax, ay] = transformPoint(item, d, item.ax, item.ay);
  const cells = item.cells.map(({ col, row, brush }) => {
    const [x, y] = transformPoint(item, d, col, row);
    return { dx: x - ax, dy: y - ay, brush: oriented(brush, d) };
  });
  const shape = { id, w, h, ax, ay, multi: item.multi, cells };
  shapes.set(id, shape);
  return shape;
}
