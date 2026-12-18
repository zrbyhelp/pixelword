import { editCell, editStamp, footprint, tileKey } from './tiles.js';
import { editArea, points } from './areas.js';
import { layoutFor, reorder } from './layer-order.js';

function playerId() {
  const key = 'pixelword.builder.v1';
  let id = localStorage.getItem(key);
  if (!id || !/^[a-f0-9]{32}$/.test(id)) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join(
      '',
    );
    localStorage.setItem(key, id);
  }
  return id;
}

// Directly opening index.html uses a separate local map. Never silently
// switch between shared and private edits on a network failure.
function localMap() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('pixelword.tiles', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('map');
    open.onblocked = open.onerror = () => reject(new Error('地图存档不可用。'));
    open.onsuccess = () => resolve(open.result);
  });
}
function localRequest(db, req) {
  return new Promise((resolve, reject) => {
    const read = req.action === 'read';
    const tx = db.transaction('map', read ? 'readonly' : 'readwrite');
    const store = tx.objectStore('map');
    const key = tileKey(req.x, req.y);
    const amount = store.get('spent');
    const stamp = req.action === 'stamp';
    const batch = req.action === 'batch';
    const ordering = req.action === 'order';
    const cells = batch
      ? [...points(req.area), ...(req.op === 'paste' ? points(req.source) : [])]
      : stamp
        ? footprint(req)
        : null;
    const requests = cells?.map(({ x, y }) => store.get(tileKey(x, y)));
    // IndexedDB completes requests in order inside one transaction. Only read
    // the cells in the footprint, even if the offline map is very large.
    const record = read || ordering ? store.getAll() : (requests?.at(-1) ?? store.get(key));
    let output;
    record.onsuccess = () => {
      const spent = amount.result ?? 0;
      if (read || ordering) {
        const levels = record.result.filter((row) => row?.level).map((row) => row.level);
        const layout = layoutFor(
          record.result.find((row) => row?.order),
          levels,
        );
        if (ordering) {
          output = reorder(req, layout);
          if (!output.error) store.put(output.layout, 'layout');
          return;
        }
        output = {
          tiles: record.result.filter((row) => row?.layers),
          layout,
          spent,
        };
        return;
      }
      if (stamp || batch) {
        const rows = new Map(cells?.map(({ x, y }, i) => [tileKey(x, y), requests[i].result]));
        const edit = batch ? editArea : editStamp;
        output = edit(req, (x, y) => rows.get(tileKey(x, y)), spent);
      } else output = editCell(req, record.result, spent);
      if (output.error) {
        if (!stamp && !batch) output.tile = record.result;
        output.spent = spent;
        return;
      }
      for (const tile of output.tiles ?? [output.tile]) store.put(tile, tileKey(tile.x, tile.y));
      store.put({ level: req.layer }, 'level:' + req.layer);
      store.put(output.spent, 'spent');
    };
    tx.oncomplete = () => resolve(output);
    tx.onabort = () => reject(new Error('存档空间不足，无法保存。'));
  });
}
export function mapStorage(update) {
  const local = location.protocol === 'file:';
  const channel =
    local && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('pixelword.tiles') : null;
  if (channel) channel.onmessage = update;
  let db;
  return {
    local,
    async send(req) {
      if (local) {
        db ??= await localMap();
        const result = await localRequest(db, req);
        if (!result.error && req.action !== 'read') channel?.postMessage('changed');
        return result;
      }
      const response = await fetch('/api/tiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ ...req, player: playerId() }),
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) throw new Error('地图服务暂不可用。');
      const result = await response.json();
      for (const tile of result.tiles ?? []) {
        for (const layer in tile.layers) {
          const id = tile.layers[layer];
          if (id.startsWith('@')) tile.layers[layer] = result.images[id];
        }
      }
      return result;
    },
  };
}
