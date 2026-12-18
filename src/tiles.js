import { baseId, catalog, shapeFor, usesTarget } from './catalog.js';

// Each ID represents the same ordered grid everywhere on the map.
// b0,b1,… are below the character, a0,a1,… above, counted bottom to top.
export const defaults = ['b0', 'b1', 'a0'];
export const cell = (n) => Math.floor(n + 0.5);
export const layerTitle = (id) =>
  ({ b0: '地面', b1: '装饰', a0: '前景' })[id] ??
  (id[0] === 'a' ? '上层 ' : '下层 ') + (Number(id.slice(1)) + 1);
export const layerOrder = (a, b) =>
  a[0] === b[0] ? Number(a.slice(1)) - Number(b.slice(1)) : a[0] === 'b' ? -1 : 1;
export const validLayer = (id) => typeof id === 'string' && /^[ab](0|[1-9]\d{0,5})$/.test(id);
export const custom = (id) => typeof id === 'string' && id.startsWith('px:');
export function validBrush(id) {
  if (id === null) return true;
  if (typeof id !== 'string') return false;
  const key = baseId(id);
  return catalog.get(key)?.multi === false || (key.length === 12291 && /^px:[A-Za-z0-9+/]+$/.test(key));
}
export const costOf = (tile) => (tile?.mine ? 0 : 1);
export const tileKey = (x, y) => x + ',' + y;
export const reach = 15;
export const inReach = (point, origin) => (point.x - origin.x) ** 2 + (point.y - origin.y) ** 2 <= reach ** 2;
export const rangeError = '超出 15 格，请靠近后再确认。';

// The HTTP server and the self-contained file run the same edit rules.
// Position is in tile units and points at the feet, even during diagonal motion.
export function checkPosition({ mode, px, py, x, y, layer }) {
  if (mode !== 'edit') return { error: '请先切换到编辑模式。' };
  if (
    !Number.isFinite(px) ||
    !Number.isFinite(py) ||
    !Number.isSafeInteger(x) ||
    !Number.isSafeInteger(y) ||
    cell(px) !== x ||
    cell(py) !== y
  )
    return { error: '只能修改脚下的瓦片。' };
  if (!validLayer(layer)) return { error: '无效的图层。' };
}

export function editCell(request, current, spent) {
  const error = checkPosition(request);
  if (error) return error;
  const { x, y, layer, brush, revision, earned } = request;
  if (!validBrush(brush)) return { error: '无效的瓦片。' };
  if ((current?.revision ?? 0) !== revision) return { error: '这格刚被修改，已刷新，请重新确认。' };
  const layers = { ...current?.layers };
  if ((layers[layer] ?? null) === brush)
    return { error: brush === null ? '这层已经是空的。' : '这层已经铺过这种瓦片。' };
  const cost = costOf(current);
  if (!Number.isSafeInteger(earned) || earned < spent + cost)
    return { error: '余额不足，走到有金币的格子拾取 1 PX。' };
  if (brush === null) delete layers[layer];
  else layers[layer] = brush;
  return {
    tile: { x, y, mine: true, layers, blocked: !!current?.blocked, revision: revision + 1 },
    cost,
    spent: spent + cost,
  };
}

// The client supplies only a catalog ID, a landing point and a snapshot.
// Derive coordinates, pixels, and price from the same shape on every peer.
export function footprint({ brush, x, y }) {
  if (!usesTarget(brush)) return null;
  const shape = shapeFor(brush);
  const cells = shape.cells.map((part) => ({ x: x + part.dx, y: y + part.dy, brush: part.brush }));
  return cells.every((cell) => Number.isSafeInteger(cell.x) && Number.isSafeInteger(cell.y)) ? cells : null;
}

export function planStamp(request, get) {
  const cells = footprint(request);
  if (!cells) return null;
  let cost = 0,
    same = true;
  for (const cell of cells) {
    const current = get(cell.x, cell.y);
    cell.current = current;
    cell.revision = current?.revision ?? 0;
    cost += costOf(current);
    if (!current?.mine || current.layers[request.layer] !== cell.brush) same = false;
  }
  return { cells, cost, same, count: cells.length };
}

export function editStamp(request, get, spent) {
  const error = checkPosition(request);
  if (error) return error;
  const plan = planStamp(request, get);
  if (!plan) return { error: '无效的组合素材。' };
  return applyPlan(request, plan, spent);
}

// Validate both the place the user confirmed from and the actual arrival
// point. All revisions are checked before any cells or PX are changed.
export function applyPlan(request, plan, spent) {
  const { cells, cost, same } = plan;
  const { revisions, layer, earned } = request;
  const start = request.origin ?? request;
  if (
    !Number.isSafeInteger(start.x) ||
    !Number.isSafeInteger(start.y) ||
    cells.some((part) => !inReach(part, start) || !inReach(part, request))
  )
    return { error: rangeError };
  if (
    plan.stale ||
    !Array.isArray(revisions) ||
    revisions.length !== cells.length ||
    cost !== request.cost ||
    cells.some((cell, i) => cell.revision !== revisions[i])
  ) {
    return {
      error: plan.stale ? '复制的内容已更新，请重新复制。' : '范围内的瓦片已变化，请重新确认。',
      tiles: cells.map((cell) => cell.current).filter(Boolean),
      spent,
    };
  }
  if (same) return { error: '没有需要修改的瓦片。' };
  if (!Number.isSafeInteger(earned) || earned < spent + cost)
    return { error: '余额不足，需要 ' + cost + ' PX。', spent };
  const tiles = [];
  for (const { x, y, brush, blocked, revision, current, skip } of cells) {
    if (skip) continue;
    const layers = { ...current?.layers };
    if (brush === null) delete layers[layer];
    else if (brush !== undefined) layers[layer] = brush;
    tiles.push({ x, y, mine: true, revision: revision + 1, layers, blocked: blocked ?? !!current?.blocked });
  }
  return { tiles, cost, spent: spent + cost };
}
