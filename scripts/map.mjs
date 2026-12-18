import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { editCell, editStamp, custom } from '../src/tiles.js';
import { editArea } from '../src/areas.js';
import { layoutFor, reorder } from '../src/layer-order.js';

// Only the local game server writes this file. Store custom pixel data once,
// even if a path or floor uses the same imported tile a thousand times.
export function createMap(filename) {
  if (!filename) {
    mkdirSync('data', { recursive: true });
    filename = 'data/tiles.sqlite';
  }
  const db = new DatabaseSync(filename);
  db.exec(`
    CREATE TABLE IF NOT EXISTS cells (
      x INTEGER, y INTEGER, owner TEXT NOT NULL, revision INTEGER NOT NULL,
      changed INTEGER NOT NULL, layers TEXT NOT NULL, blocked INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(x,y)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS updates ON cells(changed);
    CREATE TABLE IF NOT EXISTS spending (player TEXT PRIMARY KEY, amount INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS materials (id TEXT PRIMARY KEY, pixels TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS levels (name TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS layer_layout (id INTEGER PRIMARY KEY, value TEXT NOT NULL);
  `);
  const sql = (q) => db.prepare(q);
  if (
    !sql('PRAGMA table_info(cells)')
      .all()
      .some((col) => col.name === 'blocked')
  )
    db.exec('ALTER TABLE cells ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0');
  const spending = sql('SELECT amount FROM spending WHERE player=?');
  const charge = sql(
    'INSERT INTO spending VALUES (?,?) ON CONFLICT(player) DO UPDATE SET amount=amount+excluded.amount',
  );
  const cell = sql('SELECT * FROM cells WHERE x=? AND y=?');
  const sequence = sql('SELECT coalesce(max(changed),0) AS id FROM cells');
  const area = sql('SELECT * FROM cells WHERE x BETWEEN ? AND ? AND y BETWEEN ? AND ? AND changed > ?');
  const put = sql(
    'INSERT OR REPLACE INTO cells (x,y,owner,revision,changed,layers,blocked) VALUES (?,?,?,?,?,?,?)',
  );
  const remember = sql('INSERT OR IGNORE INTO materials VALUES (?,?)');
  const load = sql('SELECT pixels FROM materials WHERE id=?');
  const addLevel = sql('INSERT OR IGNORE INTO levels VALUES (?)');
  const levels = sql('SELECT name FROM levels');
  const getLayout = sql('SELECT value FROM layer_layout WHERE id=1');
  const putLayout = sql('INSERT OR REPLACE INTO layer_layout VALUES (1,?)');
  const layout = () =>
    layoutFor(
      JSON.parse(getLayout.get()?.value ?? 'null'),
      levels.all().map((r) => r.name),
    );

  function execute(req) {
    if (
      !req ||
      typeof req.player !== 'string' ||
      !/^[a-f0-9]{32}$/.test(req.player) ||
      !Number.isSafeInteger(req.x) ||
      !Number.isSafeInteger(req.y)
    )
      return { error: '无效的地图请求。' };
    const player = createHash('sha256').update(req.player).digest('hex');
    const amount = () => spending.get(player)?.amount ?? 0;
    function decode(row) {
      const { x, y, revision, owner, layers } = row;
      return { x, y, revision, mine: owner === player, layers: JSON.parse(layers), blocked: !!row.blocked };
    }
    function pixelsOf(tiles) {
      const images = {};
      for (const tile of tiles)
        for (const id of Object.values(tile.layers)) {
          if (id.startsWith('@') && !images[id]) images[id] = load.get(id).pixels;
        }
      return images;
    }
    const { x, y } = req;
    if (req.action === 'order') {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = reorder(req, layout());
        if (!result.error) putLayout.run(JSON.stringify(result.layout));
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    if (req.action === 'read') {
      const spent = amount();
      const cursor = sequence.get().id;
      const since = Number.isSafeInteger(req.since) && req.since <= cursor ? req.since : 0;
      if (since === cursor) return { cursor, spent, tiles: [], layout: layout() };
      const tiles = area.all(x - 256, x + 256, y - 256, y + 256, since).map(decode);
      return { cursor, spent, tiles, images: pixelsOf(tiles), layout: layout() };
    }
    if (!['paint', 'stamp', 'batch'].includes(req.action)) return { error: '无效操作。' };
    const materialKey = (pixels) => '@' + createHash('sha256').update(pixels).digest('hex');
    const brushKey = req.action === 'batch' && custom(req.brush) ? materialKey(req.brush) : null;
    const rotatedPaste = req.action === 'batch' && req.op === 'paste' && req.source?.direction;
    const decoded = new Map();
    function get(x, y) {
      const row = cell.get(x, y);
      if (!row) return null;
      const tile = decode(row);
      // Only the uploaded brush being compared needs expanding for a fill.
      if (brushKey)
        for (const key in tile.layers) if (tile.layers[key] === brushKey) tile.layers[key] = req.brush;
      // A direction suffix belongs to the underlying image, not its storage hash.
      if (rotatedPaste)
        for (const key of [req.layer, req.source.layer]) {
          const id = tile.layers[key];
          if (typeof id !== 'string' || !id.startsWith('@')) continue;
          if (!decoded.has(id)) decoded.set(id, load.get(id).pixels);
          tile.layers[key] = decoded.get(id);
        }
      return tile;
    }
    // Ownership, layer contents and the PX debit succeed or fail together.
    db.exec('BEGIN IMMEDIATE');
    try {
      const spent = amount();
      let result;
      if (req.action !== 'paint') {
        result = req.action === 'batch' ? editArea(req, get, spent) : editStamp(req, get, spent);
      } else {
        const current = get(x, y);
        if (current) {
          const images = pixelsOf([current]);
          for (const k in current.layers) current.layers[k] = images[current.layers[k]] ?? current.layers[k];
        }
        result = editCell(req, current, spent);
        if (result.error) Object.assign(result, { tile: current, spent });
      }
      if (!result.error) {
        let change = sequence.get().id;
        const stored = new Map();
        for (const tile of result.tiles ?? [result.tile]) {
          const packed = { ...tile.layers };
          for (const key in packed)
            if (custom(packed[key])) {
              const pixels = packed[key];
              if (!stored.has(pixels)) {
                const id = materialKey(pixels);
                remember.run(id, pixels);
                stored.set(pixels, id);
              }
              packed[key] = stored.get(pixels);
            }
          put.run(
            tile.x,
            tile.y,
            player,
            tile.revision,
            ++change,
            JSON.stringify(packed),
            Number(tile.blocked),
          );
          if (result.tiles) tile.layers = packed;
        }
        if (result.cost) charge.run(player, result.cost);
        addLevel.run(req.layer);
      }
      if (result.tiles) result.images = pixelsOf(result.tiles);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  async function serve(req, res) {
    function send(status, value) {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(value));
    }
    if (
      req.method !== 'POST' ||
      req.headers['content-type'] !== 'application/json' ||
      (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)
    )
      return send(403, { error: '地图请求被拒绝。' });
    let body = '';
    try {
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 65536) return send(413, { error: '瓦片数据太大。' });
      }
      const result = execute(JSON.parse(body));
      send(200, result);
    } catch {
      send(400, { error: '无法处理地图操作。' });
    }
  }
  return { serve, close: () => db.close() };
}
