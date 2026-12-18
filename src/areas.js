import { usesTarget, transformPoint, transformPiece } from './catalog.js';
import { reach, validLayer, validBrush, costOf, checkPosition, applyPlan } from './tiles.js';

export const areaTitles = {
  paint: '铺设',
  empty: '填空',
  edge: '描边',
  erase: '擦除',
  block: '阻挡',
  allow: '通行',
  paste: '粘贴',
};
export const needsMaterial = (op) => ['paint', 'empty', 'edge'].includes(op);
export const isBarrier = (op) => op === 'block' || op === 'allow';
export const rectangle = (a, b) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x) + 1,
  h: Math.abs(a.y - b.y) + 1,
});
export function validRect(rect) {
  return (
    !!rect &&
    [rect.x, rect.y, rect.w, rect.h, rect.x + rect.w - 1, rect.y + rect.h - 1].every(Number.isSafeInteger) &&
    rect.w > 0 &&
    rect.h > 0 &&
    rect.w <= reach * 2 + 1 &&
    rect.h <= reach * 2 + 1
  );
}
export function landing(area, from) {
  const nearest = (v, min, size) => Math.min(min + size - 1, Math.max(min, v));
  return { x: nearest(from.x, area.x, area.w), y: nearest(from.y, area.y, area.h) };
}
export function points(area) {
  if (!validRect(area)) return [];
  return Array.from({ length: area.w * area.h }, (_, i) => ({
    x: area.x + (i % area.w),
    y: area.y + Math.floor(i / area.w),
  }));
}
export function snapshot(area, layer, get) {
  return { ...area, layer, revisions: points(area).map(({ x, y }) => get(x, y)?.revision ?? 0) };
}

// Never accept a client-provided list of destination pixels. Both stores
// rebuild a rectangle and read copied cells before any overlapping writes.
export function planArea({ area, op, brush, layer, source }, get) {
  if (!validRect(area) || typeof op !== 'string' || !Object.hasOwn(areaTitles, op)) return null;
  if (needsMaterial(op) && brush !== undefined && (!brush || !validBrush(brush) || usesTarget(brush)))
    return null;
  const paste = op === 'paste';
  const d = source?.direction ?? 0;
  if (
    paste &&
    (!validRect(source) ||
      !validLayer(source.layer) ||
      !Number.isInteger(d) ||
      d < 0 ||
      d > 7 ||
      source.w !== (d & 1 ? area.h : area.w) ||
      source.h !== (d & 1 ? area.w : area.h) ||
      !Array.isArray(source.revisions) ||
      source.revisions.length !== area.w * area.h)
  )
    return null;
  let cost = 0,
    count = 0,
    stale = false,
    blockedCount = 0;
  const cells = points(area);
  if (paste) {
    for (let i = 0; i < cells.length; i++) {
      const col = i % source.w,
        row = Math.floor(i / source.w);
      const src = get(source.x + col, source.y + row);
      if ((src?.revision ?? 0) !== source.revisions[i]) stale = true;
      const [u, v] = transformPoint(source, d, col, row);
      cells[v * area.w + u].brush = transformPiece(src?.layers[source.layer], d);
    }
  }
  for (const p of cells) {
    const current = get(p.x, p.y);
    const before = current?.layers[layer] ?? null;
    p.current = current;
    p.revision = current?.revision ?? 0;
    if (current?.blocked) blockedCount++;
    if (isBarrier(op)) {
      p.blocked = op === 'block';
      p.skip = p.blocked === !!current?.blocked;
    } else {
      if (!paste) p.brush = op === 'erase' ? null : brush;
      const interior = p.x > area.x && p.x < area.x + area.w - 1 && p.y > area.y && p.y < area.y + area.h - 1;
      p.skip =
        p.brush === undefined ||
        p.brush === before ||
        (op === 'empty' && before !== null) ||
        (op === 'edge' && interior);
    }
    if (p.skip) continue;
    cost += costOf(current);
    count++;
  }
  return { cells, cost, count, blockedCount, same: !count, stale };
}

export function editArea(req, get, spent) {
  const error = checkPosition(req);
  if (error) return error;
  const plan = planArea(req, get);
  if (!plan || (needsMaterial(req.op) && req.brush === undefined)) return { error: '无效的选区操作。' };
  const start = req.origin ?? req;
  const anchor = landing(req.area, start);
  if (req.x !== anchor.x || req.y !== anchor.y) return { error: '请先走到选区落点。' };
  return applyPlan(req, plan, spent);
}
