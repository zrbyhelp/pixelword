import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import { mkdtemp, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PNG } from 'pngjs';
import { createMap } from './map.mjs';
import { editArea, landing, rectangle, planArea, snapshot } from '../src/areas.js';
import { cell, inReach, tileKey, planStamp, editStamp } from '../src/tiles.js';
import { slide } from '../src/collision.js';
import { layoutFor, reorder } from '../src/layer-order.js';
import { scene, amount, pose, drag } from './placement-tests.mjs';

const byPosition = (tiles) => {
  const records = new Map(tiles.map((t) => [tileKey(t.x, t.y), t]));
  return (x, y) => records.get(tileKey(x, y));
};

function batch(area, op, get, options = {}) {
  const origin = options.origin ?? { x: area.x, y: area.y };
  const anchor = landing(area, origin);
  const req = {
    action: 'batch',
    op,
    area,
    layer: 'b0',
    mode: 'edit',
    origin,
    ...anchor,
    px: anchor.x,
    py: anchor.y,
    earned: 1000,
    ...options,
  };
  const plan = planArea(req, get);
  return { ...req, revisions: plan.cells.map((p) => p.revision), cost: plan.cost };
}

export function checkAreaRules() {
  const origin = { x: 0, y: 0 };
  assert(inReach({ x: -9, y: 12 }, origin));
  assert(!inReach({ x: 10, y: 12 }, origin));
  const empty = () => null;
  const area = rectangle({ x: 5, y: 0 }, { x: 1, y: -3 });
  assert.deepEqual(area, { x: 1, y: -3, w: 5, h: 4 });
  const edge = batch(area, 'edge', empty, { brush: 'grass', origin });
  assert.equal(edge.cost, 14);
  assert.deepEqual(landing(area, origin), { x: 1, y: 0 });
  const result = editArea(edge, empty, 0);
  assert.equal(result.tiles.length, 14);
  for (const change of [
    { mode: 'play' },
    { cost: 0 },
    { px: 0 },
    { x: 2, px: 2 },
    { layer: 'bad' },
    { brush: 'citadel' },
    { op: 'invalid' },
    { op: ['paint'], brush: 'invalid', cost: 20 },
    { revisions: [] },
    { earned: 13 },
    { area: { ...area, w: 32 } },
    { origin: { x: -13, y: 0 } },
  ])
    assert(editArea({ ...edge, ...change }, empty, 0).error);
  const outline = byPosition(result.tiles);
  const fill = batch(area, 'empty', outline, { brush: 'wood' });
  assert.equal(fill.cost, 6);
  const filled = editArea(fill, outline, 14);
  assert.equal(filled.spent, 20);
  const get = byPosition([...result.tiles, ...filled.tiles]);
  assert.equal(planArea({ ...edge, op: 'empty' }, get).count, 0);
  const lock = batch(area, 'block', get);
  const wall = editArea(lock, get, 20);
  assert.equal(wall.cost, 0);
  assert.equal(wall.tiles.length, 20);
  const wallGet = byPosition(wall.tiles);
  const erased = editArea(batch(area, 'erase', wallGet), wallGet, 20);
  assert(erased.tiles.every((t) => t.blocked && !t.layers.b0));
  const cleared = byPosition(erased.tiles);
  assert(editArea(batch(area, 'allow', cleared), cleared, 20).tiles.every((t) => !t.blocked));
  const source = snapshot(area, 'b0', outline);
  const paste = batch({ ...area, x: 2 }, 'paste', outline, { source, layer: 'a1' });
  const pasted = editArea(paste, outline, 14);
  assert.equal(pasted.tiles.length, 14, 'skip transparent source cells');
  assert.equal(pasted.cost, 6, 'the top and bottom rows overlap four owned cells each');
  assert(pasted.tiles.every((tile) => tile.layers.a1 === 'grass'));
  const row = { x: 0, y: 0, w: 2, h: 1 };
  const bend = byPosition([
    { x: 0, y: 0, revision: 1, layers: { b0: 'wood~3' } },
    { x: 1, y: 0, revision: 2, layers: { b0: 'sand~4' } },
  ]);
  const rotate = batch({ x: 3, y: 1, w: 1, h: 2 }, 'paste', bend, {
    source: { ...snapshot(row, 'b0', bend), direction: 1 },
  });
  assert.deepEqual(
    editArea(rotate, bend, 0).tiles.map((t) => t.layers.b0),
    ['wood', 'sand~5'],
  );
  assert(editArea({ ...rotate, source: { ...rotate.source, direction: 9 } }, bend, 0).error);
  assert(
    editArea({ ...paste, source: { ...source, revisions: source.revisions.map(() => 0) } }, outline, 14)
      .error,
  );
  const atLimit = batch({ x: 15, y: 0, w: 1, h: 1 }, 'block', empty, { origin });
  assert.equal(editArea(atLimit, empty, 0).cost, 1);
  const beyond = batch({ x: 15, y: 0, w: 1, h: 2 }, 'block', empty, { origin });
  assert(editArea(beyond, empty, 0).error);
  const house = {
    x: 14,
    y: 0,
    px: 14,
    py: 0,
    origin,
    mode: 'edit',
    layer: 'b0',
    brush: 'sv-0-21-3x4',
    earned: 20,
  };
  const plan = planStamp(house, empty);
  assert.match(
    editStamp({ ...house, revisions: plan.cells.map(() => 0), cost: plan.cost }, empty, 0).error,
    /15/,
  );
  const stop = slide(0.4, 0, 0.2, 0.2, (x) => x === 1);
  assert(stop.x < 0.5 && stop.y === 0.2);
  const corner = slide(0.4, 0.4, 0.2, 0.2, (x, y) => x === 1 || y === 1);
  assert(!cell(corner.x) && !cell(corner.y));
  const diagonal = slide(0.4, 0.42, 0.2, 0.2, (x, y) => x === 1 && y === 1);
  assert(!cell(diagonal.x) || !cell(diagonal.y));
  const layout = layoutFor();
  const req = { mode: 'edit', order: ['b1', 'player', 'a0', 'b0'], revision: 0 };
  assert.equal(reorder(req, layout).layout.revision, 1);
  for (const patch of [
    { mode: 'play' },
    { order: ['a0', 'player'] },
    { order: ['player', 'a0', 'b1', 'b0', 'b1'] },
    { order: [...req.order, 'bad'] },
    { revision: 2 },
  ])
    assert(reorder({ ...req, ...patch }, layout).error);
  console.log(
    'PASS  Selection rules, 15-tile radius, outlines, blanks, overlapping copies, block flags and diagonal collisions',
  );
}

export async function checkMapUpgrade() {
  const dir = await mkdtemp(join(tmpdir(), 'pixelword-check-'));
  const filename = join(dir, 'old.sqlite');
  const old = new DatabaseSync(filename);
  old.exec(`CREATE TABLE cells (x INTEGER, y INTEGER, owner TEXT NOT NULL, revision INTEGER NOT NULL,
    changed INTEGER NOT NULL, layers TEXT NOT NULL, PRIMARY KEY (x,y));
    INSERT INTO cells VALUES(0,0,'old',3,1,'{"b0":"stone","a0":"flower"}');`);
  old.close();
  let map = createMap(filename);
  const server = createServer((req, res) => map.serve(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/api/tiles';
  const send = async (body, id = 'd') =>
    (
      await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ player: id.repeat(32), x: 0, y: 0, ...body }),
      })
    ).json();
  const read = (id, since = 0) => send({ action: 'read', since }, id);
  try {
    let view = await read();
    assert.deepEqual(view.tiles[0].layers, { b0: 'stone', a0: 'flower' });
    assert(!view.tiles[0].blocked);
    const area = { x: 0, y: 0, w: 3, h: 3 };
    const block = batch(area, 'block', byPosition(view.tiles));
    assert.equal(block.cost, 9);
    assert((await send({ ...block, cost: 1 })).error);
    assert((await send({ ...block, earned: 8 })).error);
    assert((await send({ ...block, origin: { x: -15, y: 0 } })).error);
    assert.equal((await read()).tiles.length, 1);
    assert.equal(
      (await send(batch({ x: 1, y: 1, w: 1, h: 1 }, 'paint', byPosition(view.tiles), { brush: 'wood' }), 'e'))
        .cost,
      1,
    );
    assert((await send(block)).error, 'concurrent edits abort the whole rectangle');
    view = await read();
    assert.equal(view.spent, 0);
    assert.equal(view.tiles.length, 2);
    const current = batch(area, 'block', byPosition(view.tiles));
    const results = await Promise.all([send(current), send(current)]);
    assert.equal(results.filter((r) => !r.error).length, 1);
    view = await read();
    assert.equal(view.spent, 9);
    assert(view.tiles.every((t) => t.mine && t.blocked));
    const brush = 'px:' + 'A'.repeat(12288) + '~3';
    const custom = await send(batch(area, 'paint', byPosition(view.tiles), { brush }));
    assert.equal(Object.keys(custom.images).length, 1);
    assert(custom.tiles.every((t) => custom.images[t.layers.b0] === brush && t.blocked));
    const saved = byPosition(custom.tiles);
    const paste = batch({ x: 4, y: 0, w: 3, h: 3 }, 'paste', saved, { source: snapshot(area, 'b0', saved) });
    paste.source.direction = 1;
    const rotated = await send(paste);
    assert.equal(rotated.cost, 9);
    assert(rotated.tiles.every((t) => rotated.images[t.layers.b0] === brush.slice(0, -2)));
    const source = await read();
    const ordering = {
      mode: 'edit',
      action: 'order',
      order: ['b1', 'player', 'a0', 'b0'],
      revision: source.layout.revision,
    };
    const changed = await send(ordering);
    assert.deepEqual(changed.layout.order, ordering.order);
    assert((await send(ordering, 'e')).error);
    const delta = await read('e', source.cursor);
    assert.equal(delta.tiles.length, 0);
    assert.deepEqual(delta.layout, changed.layout, 'layout sync without new cell writes');
    map.close();
    map = createMap(filename);
    const reloaded = await read();
    assert.equal(reloaded.tiles.length, 18);
    assert.equal(reloaded.tiles.filter((t) => t.blocked).length, 9, 'paste changes only artwork');
    assert.equal(reloaded.spent, 18);
    assert.equal((await read('e')).spent, 1);
    assert.deepEqual(reloaded.layout, changed.layout);
    assert.equal(reloaded.tiles.find((t) => !t.x && !t.y).layers.a0, 'flower');
    assert.equal(Object.keys(reloaded.images).length, 2);
    console.log(
      'PASS  Existing SQLite map upgrade, two players, atomic bulk edits, shared uploads, collision and layer persistence',
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    map.close();
    await unlink(filename);
    await rmdir(dir);
  }
}

export async function checkAreaFlow(browser, url, observe, shared) {
  const start = 3376;
  const p = await scene(browser, url, observe, start);
  const paint = p.locator('#paint');
  const click = (sel) => p.locator(sel).click();
  const select = async (op) => click('[data-op="' + op + '"]');
  async function confirm(balance) {
    await paint.click();
    await p.locator('#tile-message[data-kind=ok]').waitFor();
    await amount(p, balance);
  }
  try {
    await drag(p, [686, 431], [878, 287]);
    assert.equal(await p.locator('#tile-position').textContent(), '选区 5×4');
    await click('[data-group="地面"]');
    await click('[data-brush=grass]');
    assert.equal(await paint.textContent(), '铺设 · 20 PX');
    await click('#layers-toggle');
    await p.getByRole('button', { name: '隐藏地面', exact: true }).click();
    assert(await p.locator('#area-ghost').isHidden(), 'the selection follows layer visibility');
    assert(await paint.isDisabled());
    await p.getByRole('button', { name: '显示地面', exact: true }).click();
    await click('#close-layers');
    assert(await p.locator('#area-ghost').isVisible());
    await select('edge');
    assert.equal(await paint.textContent(), '描边 · 14 PX');
    assert.equal((await pose(p)).x, start);
    await paint.click();
    await paint.filter({ hasText: '取消前往' }).waitFor();
    assert.equal(await p.locator('#count').getAttribute('aria-label'), '1024 PX');
    await amount(p, 1010);
    assert.equal((await pose(p)).x, start + 2);
    await click('[data-brush=sand]');
    await select('empty');
    assert.equal(await paint.textContent(), '填空 · 6 PX');
    await confirm(1004);
    await p.keyboard.press('Control+c');
    await p.keyboard.press('r');
    assert.equal(await p.locator('#tile-position').textContent(), '选区 4×5');
    await p.keyboard.press('r');
    await click('#flip');
    assert.equal(await p.locator('#tile-position').textContent(), '选区 5×4');
    await p.mouse.click(302, 287);
    assert.equal(await paint.textContent(), '粘贴 · 20 PX');
    await confirm(984);
    assert.equal((await pose(p)).x, start);
    assert(await paint.isDisabled(), 'previous brush does not paint over a pasted area');
    await select('block');
    assert.equal(await paint.textContent(), '阻挡');
    await confirm(984);
    await p.keyboard.press('Delete');
    assert.equal(await paint.textContent(), '擦除');
    await confirm(984);
    assert.match(await p.locator('#area-count').textContent(), /20 阻挡/);
    await p.reload();
    await amount(p, 984);
    // The landing point belongs to the new wall. A player can walk out,
    // but cannot return by clicking, by holding a direction or diagonally.
    await p.mouse.click(590 + 48, 431);
    await p.waitForFunction((n) => JSON.parse(localStorage.getItem('pixelword.v1.pose')).x === n, start + 1);
    await p.mouse.click(590 - 3 * 48, 431);
    await p.waitForFunction(
      (n) => Math.abs(JSON.parse(localStorage.getItem('pixelword.v1.pose')).x - (n + 0.5)) < 0.001,
      start,
    );
    await p.keyboard.down('a');
    await p.waitForTimeout(240);
    await p.keyboard.up('a');
    assert.equal(cell((await pose(p)).x), start + 1);
    await click('#edit-mode');
    await p.keyboard.down('a');
    await p.waitForFunction((n) => JSON.parse(localStorage.getItem('pixelword.v1.pose')).x < n - 0.5, start);
    await p.keyboard.up('a');
    await p.waitForTimeout(200);
    const here = await pose(p);
    assert(here.x < start, 'edit mode can cross walls');
    const sx = 590 + (start - here.x) * 48;
    await drag(p, [sx - 4 * 48, 431 - 3 * 48], [sx, 431]);
    assert.match(await p.locator('#area-count').textContent(), /20 阻挡/);
    await select('allow');
    await confirm(984);
    await p.keyboard.press('Escape');
    await p.mouse.move(300, 340);
    await p.mouse.wheel(0, 1200);
    await p.waitForTimeout(300);
    await p.mouse.click(590 + 16 * 24, 431);
    await select('block');
    assert.equal(await paint.textContent(), '超出 15 格');
    assert(await paint.isDisabled());
    const before = await pose(p);
    await p.mouse.click(590 + 15 * 24, 431);
    assert.equal(await paint.textContent(), '阻挡 · 1 PX');
    await paint.click();
    await paint.filter({ hasText: '取消前往' }).waitFor();
    await p.keyboard.press('Escape');
    await p.waitForTimeout(250);
    assert((await pose(p)).x < before.x + 2);
    await amount(p, 984);
    await p.mouse.click(590 + 8 * 24, 431);
    await select('block');
    await paint.click();
    await paint.filter({ hasText: '取消前往' }).waitFor();
    await p.keyboard.press('s');
    await p.waitForTimeout(240);
    assert(await paint.isEnabled());
    await amount(p, 984);
    await p.keyboard.press('Escape');
    await click('#play-mode');
    const cleared = await pose(p);
    await p.mouse.click(590 - 2 * 24, 431);
    await p.waitForFunction(
      (n) => JSON.parse(localStorage.getItem('pixelword.v1.pose')).x === n,
      cell(cleared.x) - 2,
    );
    console.log(
      'PASS  ' +
        (shared ? 'Shared' : 'File') +
        ' area, billing on arrival, fill, paste, erase, collision, radius, cancellation and free movement',
    );
  } finally {
    await p.close();
  }
}

export async function checkLayerDrag(browser, url, observe, shared) {
  const start = 4528;
  const p = await scene(browser, url, observe, start);
  const other = shared ? await scene(browser, url, observe, start) : null;
  const open = p.locator('#layers-toggle');
  const layerOrder = (page) =>
    page.locator('#layer-list > *').evaluateAll((rows) => rows.map((row) => row.dataset.id));
  const sample = async () => {
    const snap = PNG.sync.read(await p.screenshot({ clip: { x: 572, y: 395, width: 36, height: 32 } }));
    return snap.data;
  };
  try {
    await p.bringToFront();
    assert.match(await p.locator('#field').getAttribute('aria-label'), /拖动框选/);
    await p.locator('[data-group="地面"]').click();
    await p.locator('[data-brush=grass]').click();
    await p.keyboard.press('Escape');
    assert(await p.locator('#tile-tools').isVisible(), 'Esc clears the brush before leaving edit mode');
    assert(await p.locator('#paint').isDisabled());
    await p.locator('[data-brush=grass]').click();
    await p.keyboard.press('Space');
    await amount(p, 1023);
    await p.keyboard.press('e');
    assert.match(await p.locator('#field').getAttribute('aria-label'), /点按地图移动/);
    const below = await sample();
    await p.keyboard.press('e');
    await open.click();
    const initial = await layerOrder(p);
    assert(initial.indexOf('b0') > initial.indexOf('player'));
    const top = p.locator('#layer-list > div').first();
    const source = await p.locator('[data-id=b0] .layer-handle').boundingBox();
    const dest = await top.boundingBox();
    await drag(p, [source.x + 10, source.y + 15], [dest.x + 13, dest.y + 2]);
    await p.locator('#tile-message[data-kind=ok]').waitFor();
    const target = ['b0', ...initial.filter((id) => id !== 'b0')];
    assert.deepEqual(await layerOrder(p), target);
    await p.locator('#close-layers').click();
    await p.locator('#play-mode').click();
    const above = await sample();
    assert(!above.equals(below), 'layer passes in front of the avatar');
    await p.reload();
    await amount(p, 1023);
    assert((await sample()).equals(above), 'stack and pixels survive reload');
    if (other) {
      await other.bringToFront();
      await other.locator('#layers-toggle').click();
      await other.locator('#layer-list > [data-id=b0]:first-child').waitFor();
      assert.deepEqual(await layerOrder(other), target);
      await p.bringToFront();
    }
    await p.locator('#edit-mode').click();
    await open.click();
    const handle = p.locator('[data-id=b0] .layer-handle');
    await handle.focus();
    await p.keyboard.press('ArrowDown');
    await p.locator('#layer-list > [data-id=b0]:nth-child(2)').waitFor();
    assert.equal((await pose(p)).y, start, 'sorting arrows should never move the player');
    const before = await layerOrder(p);
    async function holdLayer() {
      const from = await handle.boundingBox();
      const to = await top.boundingBox();
      await p.mouse.move(from.x + 10, from.y + 15);
      await p.mouse.down();
      await p.mouse.move(to.x + 13, to.y + 2, { steps: 5 });
      assert.equal((await layerOrder(p))[0], 'b0');
    }
    await holdLayer();
    await p.keyboard.press('Escape');
    await p.mouse.up();
    assert.deepEqual(await layerOrder(p), before, 'Esc cancels only the held layer');
    if (other) {
      const send = async (data) =>
        (
          await other.request.post(new URL('/api/tiles', url).href, {
            data: { player: 'f'.repeat(32), x: start, y: start, ...data },
          })
        ).json();
      await holdLayer();
      const { layout } = await send({ action: 'read' });
      const order = [...initial].reverse();
      const changed = await send({ action: 'order', mode: 'edit', order, revision: layout.revision });
      assert.deepEqual(changed.layout.order, order);
      await p.locator('#tile-message[data-kind=error]').filter({ hasText: '图层顺序已变化' }).waitFor();
      await p.mouse.up();
      assert.deepEqual(await layerOrder(p), initial, 'incoming order cancels the outdated drag');
      assert.deepEqual((await send({ action: 'read' })).layout, changed.layout);
    }
    await amount(p, 1023);
    console.log(
      'PASS  ' +
        (shared ? 'Two-player' : 'Offline') +
        ' layer drag across player, real pixels, keyboard focus, saved order, no charge',
    );
  } finally {
    if (other) await other.close();
    await p.close();
  }
}
