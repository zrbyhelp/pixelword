import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { catalog, groups, shapeFor, turn, pieceOf } from '../src/catalog.js';
import { editStamp, planStamp, validBrush, tileKey } from '../src/tiles.js';
import { mockWeather } from './fixtures.mjs';

const house = 'sv-0-21-3x4';

export async function checkCatalog() {
  const image = PNG.sync.read(await readFile('assets/tiles.png'));
  const names = new Set();
  let count = 0,
    multi = 0;
  for (const [category, items] of groups) {
    assert(items.length > 0);
    for (const item of items) {
      count++;
      assert.equal(item.category, category);
      assert.equal(catalog.get(item.id), item, 'stable and unique id');
      assert(!names.has(item.name), item.name);
      names.add(item.name);
      assert.equal(validBrush(item.id), !item.multi);
      if (item.multi) multi++;
      const shape = shapeFor(item.id);
      assert(
        shape.cells.some((cell) => !cell.dx && !cell.dy),
        'the landing point is occupied',
      );
      if (item.x === undefined) continue;
      const x0 = item.x * 16,
        y0 = item.y * 16;
      assert(x0 >= 0 && y0 >= 0 && x0 + item.w * 16 <= image.width && y0 + item.h * 16 <= image.height);
      for (let y = 0; y < item.h; y++)
        for (let x = 0; x < item.w; x++) {
          const pos = item.cells.find((cell) => cell.col === x && cell.row === y);
          let filled = false;
          for (let dy = 0; dy < 16 && !filled; dy++)
            for (let dx = 0; dx < 16; dx++)
              if (image.data[4 * ((y0 + y * 16 + dy) * image.width + x0 + x * 16 + dx) + 3]) filled = true;
          assert.equal(filled, Boolean(pos), 'transparent footprint: ' + item.name);
          if (!pos) continue;
          const part = pieceOf(pos.brush);
          assert.equal(part.x, item.x + x);
          assert.equal(part.y, item.y + y);
          assert.equal(validBrush(pos.brush), !item.multi);
        }
      for (let i = 0; i < 8; i++) {
        const id = i ? item.id + '~' + i : item.id;
        const rotated = shapeFor(id);
        assert.equal(rotated.cells.length, shape.cells.length);
        const seen = new Set();
        for (const { dx, dy, brush } of rotated.cells) {
          const xx = dx + rotated.ax,
            yy = dy + rotated.ay;
          assert(xx >= 0 && xx < rotated.w && yy >= 0 && yy < rotated.h);
          seen.add(tileKey(xx, yy));
          assert.equal(pieceOf(brush).name, item.name);
        }
        assert.equal(seen.size, shape.cells.length);
        assert(seen.has(tileKey(rotated.ax, rotated.ay)));
      }
      assert.equal(turn(turn(item.id, true), true), item.id);
      assert.equal(turn(turn(turn(turn(item.id)))), item.id);
    }
  }
  assert.equal(groups.size, 22);
  assert(count > 2500 && multi > 1000);
  assert.equal(shapeFor('citadel').cells.length, 60);
  assert.equal(shapeFor(turn('c-31-16-3x2')).cells.length, 4);
  assert.equal(turn('c-31-16-3x2', true), 'c-34-16-3x2');
  for (const bad of [house, house + ':0', 'grass~8', 'grass~~1', 'x', '__proto__', 'constructor'])
    assert(!validBrush(bad));
  const rows = new Map([
    ['0,0', { x: 0, y: 0, revision: 1, mine: true, layers: { b0: 'grass' } }],
    ['1,0', { x: 1, y: 0, revision: 3, mine: false, layers: { a0: 'flower' } }],
  ]);
  const get = (x, y) => rows.get(tileKey(x, y));
  const req = { brush: house, x: 0, y: 0, px: 0, py: 0, layer: 'b1', mode: 'edit', earned: 12, cost: 11 };
  const plan = planStamp(req, get);
  assert.equal(plan.cost, 11);
  req.revisions = plan.cells.map((part) => part.revision);
  for (const patch of [
    { mode: 'play' },
    { px: 1 },
    { layer: 'bad' },
    { earned: 11 },
    { cost: 1 },
    { brush: 'grass' },
    { brush: 'fake' },
    { brush: house + ':1' },
    { revisions: [] },
    { revisions: Array(12).fill(0) },
  ])
    assert(editStamp({ ...req, ...patch }, get, 1).error);
  const result = editStamp(req, get, 1);
  assert.equal(result.spent, 12);
  assert.equal(result.tiles.length, 12);
  assert.equal(result.tiles.find((cell) => !cell.x && !cell.y).layers.b0, 'grass');
  assert.equal(result.tiles.find((cell) => cell.x === 1 && !cell.y).layers.a0, 'flower');
  assert.equal(get(1, 0).mine, false);
  assert(result.tiles.every((tile) => tile.mine));
  console.log(
    'PASS  ' +
      count +
      ' brushes, ' +
      multi +
      ' composites, eight orientations, masks, anchors and mixed ownership',
  );
}

export async function checkStampApi(base) {
  const a = '4'.repeat(32),
    b = '5'.repeat(32);
  const send = async (body, player = a) =>
    (
      await fetch(base + 'api/tiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, player }),
      })
    ).json();
  const x = -4000,
    y = 4000;
  const common = { x, y, px: x, py: y, layer: 'b0', earned: 120, mode: 'edit' };
  const read = (player = a, since = 0) => send({ x, y, action: 'read', since }, player);
  const patch = { ...common, revision: 0, brush: 'px:' + 'A'.repeat(12288), action: 'paint' };
  assert.equal((await send(patch)).spent, 1);
  const view = await read();
  const get = (x, y) => view.tiles.find((tile) => tile.x === x && tile.y === y);
  const shape = { ...common, action: 'stamp', brush: 'citadel~5', layer: 'b1' };
  const plan = planStamp(shape, get);
  const req = { ...shape, revisions: plan.cells.map((part) => part.revision), cost: plan.cost };
  assert.equal(plan.cost, 59);
  assert((await send({ ...req, cost: 0 })).error, 'never trust a client price');
  assert((await send({ ...req, earned: 59 })).error, 'insufficient funds');
  assert((await send({ ...req, mode: 'play' })).error);
  assert((await send({ ...req, py: y + 1 })).error);
  assert.equal((await read()).tiles.length, 1);
  assert.equal((await read()).spent, 1);
  const other = plan.cells.find((part) => !part.current);
  await send({ ...patch, x: other.x, y: other.y, px: other.x, py: other.y, brush: 'sand' }, b);
  assert((await send(req)).error, 'one changed cell invalidates the whole stamp');
  const after = await read();
  assert.equal(after.spent, 1);
  assert.equal(after.tiles.length, 2);
  assert.equal(after.tiles.find((tile) => tile.x === other.x && tile.y === other.y).mine, false);
  req.revisions[plan.cells.indexOf(other)] = 1;
  const competing = await Promise.all([send(req), send(req)]);
  const successful = competing.filter((r) => !r.error);
  assert.equal(successful.length, 1);
  assert.equal(successful[0].cost, 59);
  assert.equal(successful[0].tiles.length, 60);
  const final = await read(a, after.cursor);
  assert.equal(final.tiles.length, 60);
  assert.equal(final.spent, 60);
  assert(final.tiles.every((tile) => tile.mine && tile.layers.b1.endsWith('~5')));
  const home = final.tiles.find((p) => p.x === x && p.y === y);
  assert.equal(final.images[home.layers.b0], patch.brush, 'shared upload on another layer preserved');
  assert.equal((await read(b)).spent, 1);
  assert((await read(b)).tiles.every((tile) => !tile.mine));
  assert.equal((await read(a, final.cursor)).tiles.length, 0);
  const current = (x, y) => final.tiles.find((t) => t.x === x && t.y === y);
  const freePlan = planStamp(shape, current);
  const freeReq = { ...req, cost: 0, revisions: freePlan.cells.map((c) => c.revision) };
  assert((await send(freeReq)).error, 'no-op');
  const extra = await send({ ...freeReq, layer: 'a1' });
  assert.equal(extra.cost, 0);
  assert.equal(extra.spent, 60);
  console.log(
    'PASS  Rotated 60-cell stamp, transaction rollback, upload preservation, racing edits and zero-cost layers',
  );
}

export async function scene(browser, url, observe, start = 720, options = {}) {
  const page = await browser.newPage({
    viewport: { width: 1180, height: 820 },
    reducedMotion: 'reduce',
    ...options,
  });
  observe(page);
  await mockWeather(page);
  await page.addInitScript((start) => {
    if (localStorage.getItem('pixelword.v1.pose')) return;
    localStorage.setItem('pixelword.v1.pose', JSON.stringify({ x: start, y: start, dir: 0 }));
    const region = Math.floor(start / 32);
    localStorage.setItem(
      'pixelword.v1.' + region + ',' + region,
      btoa(String.fromCharCode(...new Uint8Array(128).fill(255))),
    );
  }, start);
  page.setDefaultTimeout(5500);
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('#count').getAttribute('aria-label') === '1024 PX');
  await page.locator('#edit-mode').click();
  await page.waitForFunction(() => document.querySelector('#tile-owner').textContent === '无主');
  return page;
}

export const pose = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('pixelword.v1.pose')));
export const amount = (p, n) =>
  p.waitForFunction((n) => document.querySelector('#count').getAttribute('aria-label') === n + ' PX', n);
export const drag = async (p, from, to) => {
  await p.mouse.move(...from);
  await p.mouse.down();
  await p.mouse.move(...to, { steps: 5 });
  await p.mouse.up();
};

export async function checkContinuous(browser, url, observe) {
  const p = await scene(browser, url, observe, 1104);
  try {
    const writes = [];
    await p.route('**/api/tiles', async (route) => {
      const r = route.request().postDataJSON();
      if (r.action === 'paint') {
        writes.push(r);
        await new Promise((resolve) => setTimeout(resolve, 430));
      }
      await route.continue();
    });
    await p.locator('[data-group="地面"]').click();
    await p.locator('[data-brush="grass"]').click();
    await p.keyboard.down('d');
    await p.locator('#tile-position').filter({ hasText: '1105,' }).waitFor();
    await p.keyboard.press('Space');
    await amount(p, 1023);
    await p.waitForFunction(
      (x) => JSON.parse(localStorage.getItem('pixelword.v1.pose')).x > x + 2.6,
      writes[0].x,
    );
    await p.keyboard.up('d');
    await p.waitForTimeout(300);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].x, Math.floor(writes[0].px + 0.5));
    const from = await pose(p);
    await p.mouse.click(590 + 6 * 48, 431);
    await p.locator('#area-bar').waitFor();
    await p.waitForTimeout(350);
    assert.deepEqual(await pose(p), from, 'a map click only selects while editing');
    await p.keyboard.press('Escape');
    await p.keyboard.down('ArrowRight');
    await p.waitForFunction((x) => JSON.parse(localStorage.getItem('pixelword.v1.pose')).x > x + 0.6, from.x);
    await p.locator('#paint').click();
    await amount(p, 1022);
    assert.equal(writes.length, 2);
    await p.waitForFunction(
      (x) => JSON.parse(localStorage.getItem('pixelword.v1.pose')).x > x + 2.6,
      writes[1].x,
    );
    await p.keyboard.up('ArrowRight');
    const view = await p.evaluate(async () =>
      (
        await fetch('/api/tiles', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            player: localStorage.getItem('pixelword.builder.v1'),
            x: 1104,
            y: 1104,
            action: 'read',
          }),
        })
      ).json(),
    );
    assert.deepEqual(view.tiles.map((tile) => tile.x).sort(), writes.map((req) => req.x).sort());
    console.log(
      'PASS  Editing clicks select, and painting mid-stride preserves held WASD and arrow keys with a delayed save',
    );
  } finally {
    await p.close();
  }
}

export async function checkPlacement(browser, url, observe, shared) {
  const p = await scene(browser, url, observe);
  const selected = p.locator('[data-brush="' + house + '"]');
  const field = p.locator('#stamp-ghost');
  const label = p.locator('#paint');
  try {
    assert.equal(await p.locator('[data-group]').count(), groups.size);
    assert.equal(await selected.count(), 0);
    await p.locator('[data-group="建筑"]').click();
    await p.locator('#next-page').click();
    assert.match(await p.locator('#page-count').textContent(), /^2 /);
    await p.locator('#prev-page').click();
    await p.locator('#brush-search').fill('木屋');
    const slot = await selected.boundingBox();
    await drag(p, [slot.x + slot.width / 2, slot.y + 23], [590 + 48 * 2, 431]);
    await field.waitFor();
    assert.equal(await label.textContent(), '放置 · 12 PX');
    assert.equal(await p.locator('#tile-position').textContent(), '落点 (722, 720)');
    assert.equal((await pose(p)).x, 720);
    await drag(p, [590 + 48 * 2, 431], [590 + 48 * 4, 431]);
    assert.equal(await p.locator('#tile-position').textContent(), '落点 (724, 720)');
    assert.equal((await pose(p)).x, 720);
    await p.keyboard.press('r');
    await p.locator('#flip').click();
    assert.equal(await selected.locator('small').textContent(), '4×3');
    assert.deepEqual(await selected.locator('canvas').evaluate((el) => [el.width, el.height]), [64, 48]);
    const box = await p.locator('#stamp-ghost').boundingBox();
    assert.deepEqual([box.width, box.height], [192, 144]);
    await p.mouse.click(590 + 48 * 4, 431);
    await p.locator('#paint').filter({ hasText: '取消前往' }).waitFor();
    await p.mouse.move(860, 162);
    await amount(p, 1012);
    await field.waitFor({ state: 'hidden' });
    assert.equal((await pose(p)).x, 724);
    assert.match(await p.locator('#tile-message').textContent(), /已放置红顶木屋/);
    await p.locator('#back-groups').click();
    await p.locator('[data-group="建筑"]').click();
    await selected.click();
    await p.keyboard.press('r');
    await p.keyboard.press('f');
    assert.equal(await label.textContent(), '已放置');
    await p.locator('#layers-toggle').click();
    await p.locator('[data-layer=b1]').click();
    assert.equal(await label.textContent(), '放置');
    assert.equal(await p.locator('#stamp-price').isVisible(), false);
    await p.keyboard.press('Space');
    await field.waitFor({ state: 'hidden' });
    await amount(p, 1012);
    await p.reload();
    await amount(p, 1012);
    await p.locator('#edit-mode').click();
    await p.locator('#tile-owner.mine').waitFor();
    await p.locator('#layers-toggle').click();
    assert.equal(await p.locator('#layer-list canvas').count(), 2);
    await p.locator('#close-layers').click();
    await p.locator('[data-group="建筑"]').click();
    await selected.click();
    await p.mouse.move(590 + 48 * 4, 431);
    assert.equal(await p.locator('#stamp-price').textContent(), '12 PX');
    await p.mouse.click(590 + 48 * 4, 431);
    await p.locator('#paint').filter({ hasText: '取消前往' }).waitFor();
    await p.keyboard.press('Escape');
    await field.waitFor({ state: 'hidden' });
    await p.waitForTimeout(320);
    assert((await pose(p)).x < 728);
    await amount(p, 1012);
    await p.locator('#back-groups').click();
    await p.locator('[data-group="交通"]').click();
    await p.locator('[data-brush="c-31-16-3x2"]').click();
    await p.locator('#rotate').click();
    assert.match(await p.locator('#brush-name').textContent(), /绿车向上.*2×2/);
    assert.match(await p.locator('.swatch[aria-pressed=true]').getAttribute('aria-label'), /绿车向上.*2×2/);
    await p.mouse.click(480, 212, { button: 'right' });
    assert.equal(await field.isVisible(), false);
    console.log(
      'PASS  ' +
        (shared ? 'Server' : 'Offline') +
        ' categories, search, drag, flip, rotate, auto-walk, free layer, cancel and reload',
    );
  } finally {
    await p.close();
  }
}

// A whole scene exceeds the first 75 atlas slots. Verify the actual pixels
// after a texture resize and a reload, including a flipped grid of pieces.
export async function checkDistrict(browser, url, observe) {
  const p = await scene(browser, url, observe, 1936);
  const item = catalog.get('world-barn');
  const clip = { x: 590 - 5.5 * 48, y: 431 - 7.5 * 48, width: item.w * 48, height: item.h * 48 };
  const snap = async () => PNG.sync.read(await p.screenshot({ clip }));
  try {
    await p.locator('[data-group="街区"]').click();
    await p.locator('#brush-search').fill('11x8');
    await p.locator('[data-brush="world-barn"]').click();
    await p.keyboard.press('f');
    assert.equal(await p.locator('#stamp-price').textContent(), '88 PX');
    await p.keyboard.press('Space');
    await amount(p, 936);
    await p.locator('#play-mode').click();
    const map = await snap();
    const sheet = PNG.sync.read(await readFile('assets/tiles.png'));
    let differences = 0;
    for (let y = 0; y < 16 * item.h; y++) {
      for (let x = 0; x < 16 * item.w; x++) {
        // Skip the avatar at the landing point.
        if (y >= 16 * item.h - 25 && Math.abs(x - 8 * item.w) <= 9) continue;
        const expected = 4 * ((16 * item.y + y) * sheet.width + 16 * (item.x + item.w) - 1 - x);
        const actual = 4 * ((3 * y + 1) * map.width + 3 * x + 1);
        if (!map.data.subarray(actual, actual + 3).equals(sheet.data.subarray(expected, expected + 3)))
          differences++;
      }
    }
    assert.equal(differences, 0, 'saved district matches the mirrored sheet');
    await p.reload();
    await amount(p, 936);
    assert((await snap()).data.equals(map.data), 'all district pixels survive reload');
    console.log('PASS  Mirrored 88-tile district, WebGL atlas growth and pixel-perfect reload');
  } finally {
    await p.close();
  }
}

export async function checkTouchPlacement(browser, url, observe) {
  const p = await scene(browser, url, observe, 720, {
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  const tap = (selector) => p.locator(selector).tap();
  try {
    await tap('[data-group="建筑"]');
    await tap('#expand-palette');
    assert((await p.locator('[data-brush]').count()) > 8);
    await tap('[data-brush="' + house + '"]');
    assert.equal(await p.locator('#expand-palette').getAttribute('aria-expanded'), 'false');
    await p.touchscreen.tap(339, 443);
    assert.equal(await p.locator('#tile-position').textContent(), '落点 (723, 720)');
    assert.equal(await p.locator('#paint').textContent(), '放置 · 12 PX');
    assert.equal((await pose(p)).x, 720);
    await p.touchscreen.tap(339, 443);
    await amount(p, 1012);
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('pixelword.v1.pose')).x === 723);
    await tap('[data-brush="citadel"]');
    for (const [width, height] of [
      [320, 568],
      [568, 320],
    ]) {
      await p.setViewportSize({ width, height });
      for (let d = 0; d < 4; d++) {
        const { w, h, ax, ay } = shapeFor('citadel' + (d ? '~' + d : ''));
        // The ghost is projected after the layout observer updates the camera.
        await p.waitForFunction(
          ({ w, h, ax, ay }) => {
            const rect = (id) => document.getElementById(id).getBoundingClientRect();
            const anchor = rect('placement'),
              ghost = rect('stamp-ghost'),
              tools = rect('tile-tools');
            const tile = ghost.width / w;
            return (
              ghost.x >= 0 &&
              ghost.y >= 0 &&
              ghost.right <= innerWidth &&
              ghost.bottom < tools.y &&
              Math.abs(ghost.height - h * tile) < 0.05 &&
              Math.abs(ghost.x + (ax + 0.5) * tile - anchor.x) < 0.05 &&
              Math.abs(ghost.y + (ay + 0.5) * tile - anchor.y) < 0.05
            );
          },
          { w, h, ax, ay },
        );
        const clipped = await p.evaluate(() =>
          ['tile-tools', 'palette', 'library-line'].some((id) => {
            const el = document.getElementById(id);
            return el.scrollWidth > el.clientWidth + 1;
          }),
        );
        assert(!clipped, 'controls fit the narrow viewport');
        await tap('#rotate');
      }
    }
    await tap('#flip');
    await tap('#back-groups');
    await amount(p, 1012);
    assert(!(await p.locator('#stamp-ghost').isVisible()));
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(150);
    const client = await p.context().newCDPSession(p);
    const finger = (type, x, y) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }],
      });
    await finger('touchStart', 99, 347);
    await finger('touchMove', 195, 395);
    await finger('touchEnd');
    await p.locator('#area-bar').waitFor();
    assert.equal(await p.locator('#tile-position').textContent(), '选区 3×2');
    assert.equal((await pose(p)).x, 723, 'touch dragging selects and never walks');
    const box = await p.locator('#walk-stick').boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await finger('touchStart', x, y);
    await finger('touchMove', x + 28, y);
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('pixelword.v1.pose')).x > 723.52);
    await finger('touchEnd');
    assert.equal(await p.locator('#tile-position').textContent(), '选区 3×2');
    await tap('#area-clear');
    await amount(p, 1012);
    await client.detach();
    console.log(
      'PASS  Touch selection and confirmation, expanded palette, portrait/landscape fit and exact rotated anchor',
    );
  } finally {
    await p.close();
  }
}
