import { defaults, layerOrder, validLayer } from './tiles.js';

// Stored from bottom to top. Layer IDs remain stable when a layer moves
// through the player plane, so no tiles need rewriting.
export const actor = 'player';
export function layoutFor(saved, levels = []) {
  const result = saved?.order?.slice() ?? [actor];
  for (const id of [...new Set([...defaults, ...levels])].filter(validLayer).sort(layerOrder)) {
    if (!result.includes(id)) result.splice(id[0] === 'b' ? result.indexOf(actor) : result.length, 0, id);
  }
  return { order: result, revision: saved?.revision ?? 0 };
}

export function reorder(req, previous) {
  const { order } = req;
  if (
    req.mode !== 'edit' ||
    !Array.isArray(order) ||
    order.some((id) => id !== actor && !validLayer(id)) ||
    new Set(order).size !== order.length
  )
    return { error: '无效的图层顺序。', layout: previous };
  if (req.revision !== previous.revision || previous.order.some((id) => !order.includes(id)))
    return { error: '图层顺序已变化，请重新拖动。', layout: previous };
  return { layout: { order, revision: previous.revision + 1 } };
}
