// Each ID represents the same ordered grid everywhere on the map.
// b0,b1,… are below the character, a0,a1,… above, counted bottom to top.
export const defaults = ['b0', 'b1', 'a0'];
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
export const cell = (n) => Math.floor(n + 0.5);
export const layerTitle = (id) =>
  ({ b0: '地面', b1: '装饰', a0: '前景' })[id] ??
  (id[0] === 'a' ? '上层 ' : '下层 ') + (Number(id.slice(1)) + 1);
export const layerOrder = (a, b) =>
  a[0] === b[0] ? Number(a.slice(1)) - Number(b.slice(1)) : a[0] === 'b' ? -1 : 1;
export const validLayer = (id) => typeof id === 'string' && /^[ab](0|[1-9]\d{0,5})$/.test(id);
export const custom = (id) => typeof id === 'string' && id.startsWith('px:');
export const validBrush = (id) =>
  id === null ||
  (typeof id === 'string' &&
    (Object.hasOwn(tileNames, id) || (id.length === 12291 && /^px:[A-Za-z0-9+/]+$/.test(id))));
export const costOf = (tile) => (tile?.mine ? 0 : 1);
export const tileKey = (x, y) => x + ',' + y;

// The HTTP server and the self-contained file run the same edit rules.
// Position is in tile units and points at the feet, even during diagonal motion.
export function editCell(request, current, spent) {
  const { mode, px, py, x, y, layer, brush, revision, earned } = request;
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
  if (!validLayer(layer) || !validBrush(brush)) return { error: '无效的图层或瓦片。' };
  if ((current?.revision ?? 0) !== revision) return { error: '这格刚被修改，已刷新，请重新确认。' };
  const layers = { ...current?.layers };
  if ((layers[layer] ?? null) === brush)
    return { error: brush === null ? '这层已经是空的。' : '这层已经铺过这种瓦片。' };
  const cost = costOf(current);
  if (!Number.isSafeInteger(earned) || earned < spent + cost)
    return { error: '余额不足，走到有金币的格子拾取 1 PX。' };
  if (brush === null) delete layers[layer];
  else layers[layer] = brush;
  return { tile: { x, y, mine: true, layers, revision: revision + 1 }, cost, spent: spent + cost };
}
