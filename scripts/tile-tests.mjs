import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { createMap } from './map.mjs';
import { editCell, layerOrder } from '../src/tiles.js';
import { catalog } from '../src/catalog.js';
import { mockWeather } from './fixtures.mjs';
import { checkAreaRules, checkMapUpgrade, checkAreaFlow, checkLayerDrag } from './area-tests.mjs';
import {
  checkCatalog,
  checkStampApi,
  checkContinuous,
  checkPlacement,
  checkDistrict,
  checkTouchPlacement,
} from './placement-tests.mjs';

function rules() {
  const req = {
    mode: 'edit',
    x: -1,
    y: 0,
    px: -0.51,
    py: -0.49,
    revision: 0,
    earned: 1,
    layer: 'b0',
    brush: 'grass',
  };
  for (const invalid of [
    { mode: 'play' },
    { px: -0.5 },
    { py: 0.5 },
    { layer: 'hero' },
    { earned: 0 },
    { brush: 'fake' },
    { brush: null },
  ])
    assert(editCell({ ...req, ...invalid }, null, 0).error);
  assert.deepEqual(['b10', 'a1', 'b0', 'a0', 'b2'].sort(layerOrder), ['b0', 'b2', 'b10', 'a0', 'a1']);
  const initial = editCell(req, null, 0);
  assert.equal(initial.cost, 1);
  assert.equal(initial.spent, 1);
  assert(editCell(req, initial.tile, 1).error, 'stale request must be rejected');
  const free = editCell({ ...req, layer: 'a0', brush: 'flower', revision: 1 }, initial.tile, 1);
  assert.equal(free.cost, 0);
  assert.deepEqual(free.tile.layers, { b0: 'grass', a0: 'flower' });
  const other = editCell({ ...req, brush: 'wood', revision: 2 }, { ...free.tile, mine: false }, 0);
  assert.equal(other.spent, 1);
  assert.deepEqual(other.tile.layers, { b0: 'wood', a0: 'flower' });
  console.log('PASS  Edit mode, exact foot cell, revisions, layer order, PX fee and free edits');
}
async function concurrency(base) {
  const post = async (body) =>
    (
      await fetch(base + 'api/tiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    ).json();
  const players = ['0'.repeat(32), '1'.repeat(32)];
  const position = { x: 1500, y: -1500 };
  const common = {
    ...position,
    px: 1500.12,
    py: -1500.2,
    mode: 'edit',
    layer: 'b0',
    revision: 0,
    earned: 2,
    action: 'paint',
  };
  const results = await Promise.all(
    players.map((player, i) => post({ ...common, brush: i ? 'stone' : 'grass', player })),
  );
  assert.equal(results.filter((x) => x.cost === 1).length, 1);
  assert.equal(results.filter((x) => x.error).length, 1);
  const views = await Promise.all(players.map((player) => post({ action: 'read', ...position, player })));
  assert.equal(views[0].spent + views[1].spent, 1);
  assert.equal(views[0].tiles[0].layers.b0, views[1].tiles[0].layers.b0);
  assert.notEqual(views[0].tiles[0].mine, views[1].tiles[0].mine);
  assert.equal(views[0].tiles[0].revision, 1);
  console.log('PASS  Two simultaneous edits yield one saved change and one debit');
}
function pngTile(size = 48) {
  const img = new PNG({ width: size, height: size });
  for (let i = 0; i < img.data.length; i += 4) img.data.set([228, 28, 145, 255], i);
  return { name: 'tile.png', mimeType: 'image/png', buffer: PNG.sync.write(img) };
}
const wallet = (p) => p.locator('#count').getAttribute('aria-label');
async function select(p, name) {
  const swatch = p.locator('[data-brush="' + name + '"]');
  if (!(await swatch.isVisible())) {
    const back = p.locator('#back-groups');
    if (await back.isVisible()) await back.click();
    const item = catalog.get(name);
    if (item) {
      await p.locator('[data-group="' + item.category + '"]').click();
      if (!(await swatch.isVisible())) await p.locator('#brush-search').fill(item.name);
    }
  }
  await swatch.click();
}
const enter = (p) => p.locator('#edit-mode').click();
const leave = (p) => p.locator('#play-mode').click();
async function layer(p, name) {
  await p.locator('#layers-toggle').click();
  await p.locator('[data-layer="' + name + '"]').click();
}
async function paint(p, key = false) {
  assert(
    await p.locator('#paint').isEnabled(),
    'paint enabled at ' + (await p.locator('#tile-position').textContent()),
  );
  if (key) await p.keyboard.press('Space');
  else await p.locator('#paint').click();
  await p.locator('#tile-message[data-kind=ok]').waitFor();
  await p.waitForTimeout(80);
}
async function pixel(p, x, y) {
  const img = PNG.sync.read(await p.screenshot({ clip: { x, y, width: 1, height: 1 } }));
  return Array.from(img.data.subarray(0, 3));
}
async function walk(p) {
  await p.mouse.click(550 - 48 * 3, 401);
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('pixelword.v1.pose'))?.x === -3);
  await p.waitForTimeout(520);
}
async function run(browser, url, observe, shared) {
  async function connect() {
    const p = await browser.newPage({ viewport: { width: 1100, height: 760 }, reducedMotion: 'reduce' });
    observe(p);
    p.setDefaultTimeout(4900);
    await mockWeather(p);
    await p.goto(url);
    await p.waitForFunction(() => document.querySelector('#count').width !== 80);
    return p;
  }
  const a = await connect();
  const bar = a.locator('#tile-tools');
  assert.equal(await bar.isVisible(), false);
  assert.equal(await a.locator('#tile-owner').isVisible(), false);
  await a.keyboard.press('e');
  await bar.waitFor();
  assert.equal(await a.locator('#owner-key').count(), 0, 'no ownership legend');
  assert.equal(await a.locator('#tile-owner').isVisible(), true);
  await select(a, 'grass');
  assert(await a.locator('#paint').isDisabled(), 'no funds');
  await select(a, 'citadel');
  await a.locator('#placement.insufficient #stamp-ghost').waitFor();
  assert.equal(await a.locator('#stamp-price').textContent(), '60 PX');
  assert.equal(await a.locator('#paint').isDisabled(), true);
  await a.mouse.click(550, 401);
  assert.equal(await wallet(a), '0 PX');
  await a.keyboard.press('Escape');
  assert.equal(await bar.isVisible(), true);
  await a.keyboard.press('Escape');
  assert.equal(await bar.isVisible(), false);
  await walk(a);
  assert.equal(await wallet(a), '3 PX');
  const blank = await pixel(a, 550, 415);
  await enter(a);
  assert.equal(await a.locator('#tile-owner').textContent(), '无主');
  await select(a, 'grass');
  assert.equal(await a.locator('#paint').textContent(), '铺设 · 1 PX');
  await leave(a);
  await a.evaluate(() => document.getElementById('paint').click());
  assert.deepEqual(await pixel(a, 550, 415), blank, 'leaving edit mode cancels preview');
  assert.equal(await wallet(a), '3 PX');
  await enter(a);
  await select(a, 'grass');
  await paint(a, true);
  assert.equal(await wallet(a), '2 PX');
  assert.equal(await a.locator('#tile-owner').textContent(), '我的');
  assert(await a.locator('#paint').isDisabled(), 'same tile must be a no-op');
  await layer(a, 'b1');
  await select(a, 'flower');
  assert.equal(await a.locator('#paint').textContent(), '铺设');
  await paint(a);
  assert.equal(await a.locator('#tile-message').textContent(), '已铺设野花');
  await leave(a);
  const green = await pixel(a, 550, 415);
  assert(green[1] > green[0] + 34, 'ground visible through transparent decoration');
  await enter(a);
  await a.locator('#layers-toggle').click();
  await a.getByRole('button', { name: '隐藏地面', exact: true }).click();
  await a.locator('#close-layers').click();
  assert.deepEqual(await pixel(a, 550, 415), blank, 'visibility toggle only hides that layer');
  await leave(a);
  assert.deepEqual(await pixel(a, 550, 415), green, 'play mode restores all visible layers');
  await enter(a);
  await layer(a, 'a0');
  await select(a, 'grass');
  await a.locator('#tile-upload').setInputFiles(pngTile(47));
  await a.locator('#tile-message[data-kind=error]').waitFor();
  assert(await a.locator('#paint').isDisabled());
  await a.locator('#tile-upload').setInputFiles(pngTile());
  await a.locator('[data-brush="upload"][aria-pressed="true"]').waitFor();
  await paint(a);
  assert.equal(await wallet(a), '2 PX');
  await leave(a);
  assert.deepEqual(await pixel(a, 550, 394), [228, 28, 145], 'foreground drawn over the player');
  await a.reload();
  await a.waitForFunction(() => document.querySelector('#count').getAttribute('aria-label') === '2 PX');
  assert.equal(await bar.isVisible(), false);
  assert.deepEqual(await pixel(a, 550, 394), [228, 28, 145], 'foreground restored');
  if (shared) {
    const b = await connect();
    await walk(b);
    await enter(b);
    assert.equal(await b.locator('#tile-owner').textContent(), '别人的');
    assert.deepEqual(await pixel(b, 550, 394), [228, 28, 145], 'other player sees the custom tile');
    await select(b, 'wood');
    assert.equal(await b.locator('#paint').textContent(), '铺设 · 1 PX');
    await paint(b);
    assert.equal(await wallet(b), '2 PX');
    await enter(a);
    await a.locator('#tile-owner').filter({ hasText: '别人的' }).waitFor();
    await layer(a, 'a0');
    await select(a, 'erase');
    assert.equal(await a.locator('#paint').textContent(), '擦除 · 1 PX');
    await paint(a);
    assert.equal(await wallet(a), '1 PX', 'takeover charges exactly once');
    await b.close();
  } else {
    await enter(a);
    await layer(a, 'a0');
    await select(a, 'erase');
    await paint(a);
  }
  const balance = await wallet(a);
  await a.locator('#layers-toggle').click();
  assert.equal(
    await a.locator('[data-layer=b1] canvas').count(),
    1,
    'the flower survives editing other layers',
  );
  assert.equal(await a.locator('[data-layer=a0] canvas').count(), 0, 'only the foreground was cleared');
  await a.locator('#add-below').click();
  await select(a, 'fence');
  await paint(a);
  assert.equal(await wallet(a), balance);
  await a.locator('#layers-toggle').click();
  assert.equal(await a.locator('[data-layer=b2] canvas').count(), 1, 'new global layer');
  await a.locator('#close-layers').click();
  await leave(a);
  await a.reload();
  await a.waitForFunction((b) => document.querySelector('#count').getAttribute('aria-label') === b, balance);
  await enter(a);
  await a.locator('#layers-toggle').click();
  assert.equal(await a.locator('[data-layer=b2] canvas').count(), 1);
  await a.locator('#close-layers').click();
  for (const name of ['b2', 'b1', 'b0']) {
    await layer(a, name);
    await select(a, 'erase');
    assert.equal(await a.locator('#paint').textContent(), '擦除');
    await paint(a);
    assert.equal(await a.locator('#tile-message').textContent(), '已擦除');
  }
  assert.equal(await wallet(a), balance);
  assert.equal(await a.locator('#tile-owner').textContent(), '我的');
  const mine = await pixel(a, 550, 415);
  assert(mine[1] > mine[0] + 60, 'owned empty tile is green in edit mode');
  const mineMark = await pixel(a, 563, 414);
  await leave(a);
  assert.equal(await a.locator('#tile-owner').isVisible(), false);
  assert.deepEqual(await pixel(a, 550, 415), blank, 'no owned tint in play');
  assert.deepEqual(await pixel(a, 563, 414), blank, 'no owner badge in play');
  assert.notDeepEqual(mineMark, blank);
  await a.reload();
  await a.waitForFunction((b) => document.querySelector('#count').getAttribute('aria-label') === b, balance);
  await enter(a);
  assert.equal(await a.locator('#tile-owner').textContent(), '我的');
  assert.deepEqual(await pixel(a, 550, 415), mine, 'owned empty tile survives reload');
  await layer(a, 'b2');
  await select(a, 'grass');
  assert.equal(await a.locator('#paint').textContent(), '铺设');
  if (shared) {
    const other = await connect();
    await walk(other);
    assert.deepEqual(await pixel(other, 550, 415), blank, 'no other tint in play');
    await enter(other);
    assert.equal(await other.locator('#tile-owner').textContent(), '别人的');
    const theirs = await pixel(other, 550, 415);
    assert(theirs[2] > theirs[1] + 38 && theirs[0] > theirs[1], 'other empty tile is purple in edit mode');
    assert.notDeepEqual(await pixel(other, 563, 414), mineMark);
    await select(other, 'wood');
    assert.equal(await other.locator('#paint').textContent(), '铺设 · 1 PX');
    await paint(other);
    await a.bringToFront();
    await a.locator('#tile-owner.other').waitFor();
    assert(await a.locator('#paint').isDisabled(), 'taking over invalidates the prior owner’s preview');
    assert.equal(await wallet(a), balance);
    await other.close();
  }
  await a.close();
  console.log(
    'PASS  ' +
      (shared ? 'Two independent players, custom tiles and ownership transfers' : 'Offline tile editing') +
      ', preview, erase, visibility and reload',
  );
}

export async function checkTiles(browser, observe) {
  rules();
  checkAreaRules();
  await checkMapUpgrade();
  await checkCatalog();
  // No test can spend PX or leave a tile on the live server.
  const map = createMap(':memory:');
  const html = await readFile('index.html');
  const server = createServer((req, res) => {
    if (req.url === '/api/tiles') return map.serve(req, res);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const base = 'http://127.0.0.1:' + server.address().port + '/';
    await concurrency(base);
    await checkStampApi(base);
    await checkContinuous(browser, base, observe);
    await checkPlacement(browser, base, observe, true);
    await checkDistrict(browser, base, observe);
    const file = pathToFileURL(resolve('index.html')).href;
    await checkPlacement(browser, file, observe, false);
    await checkTouchPlacement(browser, file, observe);
    await run(browser, base, observe, true);
    await run(browser, file, observe, false);
    for (const [url, shared] of [
      [base, true],
      [file, false],
    ]) {
      await checkAreaFlow(browser, url, observe, shared);
      await checkLayerDrag(browser, url, observe, shared);
    }
  } finally {
    server.close();
    map.close();
  }
}
