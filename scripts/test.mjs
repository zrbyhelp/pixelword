import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { chromium } from 'playwright-core';
import './build.mjs';
import { mockWeather } from './fixtures.mjs';
import { checkPeople, checkWeather, checkClimate } from './features.mjs';
import { checkTiles } from './tile-tests.mjs';

const image = PNG.sync.read(await readFile('assets/$Rover.png'));
assert.deepEqual([image.width, image.height], [48 * 3, 48 * 4]);
const url = process.env.TEST_URL || pathToFileURL(resolve('index.html')).href;
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader'],
});
const errors = [];
const observe = (page) => {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
};
const read = (page) =>
  page.evaluate(() => ({
    coins: parseInt(document.querySelector('#count').getAttribute('aria-label')),
    ...JSON.parse(localStorage.getItem('pixelword.v1.pose')),
  }));
async function ready(page) {
  await page.waitForFunction(
    () => document.querySelector('#field').width > 300 && document.querySelector('#count').width !== 80,
  );
  assert.equal(await page.locator('#warning').isVisible(), false);
}
async function checkHud(page) {
  const buttons = page.locator('#modes button');
  assert.deepEqual(await buttons.evaluateAll((nodes) => nodes.map((n) => n.ariaLabel)), [
    '更换人物',
    '游玩模式',
    '编辑模式',
  ]);
  assert.deepEqual(
    (await buttons.allTextContents()).map((text) => text.trim()),
    ['', '', ''],
  );
  const balance = await page.locator('#balance').boundingBox();
  const icons = await page.locator('#modes').boundingBox();
  assert(icons.y > balance.y + balance.height);
  assert(Math.abs(balance.x - icons.x) < 1 && Math.abs(balance.width - icons.width) < 1);
  const source = page.locator('#open-source');
  assert.equal(await source.getAttribute('href'), 'https://github.com/zrbyhelp/pixelword');
  assert.equal(await source.getAttribute('target'), '_blank');
  assert.equal(await source.locator('svg').isVisible(), true);
  assert.equal((await source.textContent()).trim(), '', 'GitHub link shows only the icon');
  assert.match(await source.getAttribute('aria-label'), /GitHub/);
  const badge = await source.boundingBox();
  assert(Math.abs(badge.width - badge.height) < 1, 'GitHub button is square');
  const right = await page.locator('#world-links').boundingBox();
  assert(
    right.x > icons.x + icons.width && right.x + right.width <= page.viewportSize().width,
    'right side links fit next to the controls',
  );
}
async function idleAt(page, x, y) {
  await page.waitForFunction(
    ([x, y]) => {
      const p = JSON.parse(localStorage.getItem('pixelword.v1.pose'));
      return p && Math.abs(p.x - x) < 0.001 && Math.abs(p.y - y) < 0.001;
    },
    [x, y],
    { timeout: 5000 },
  );
  await page.waitForTimeout(450);
}

async function checkZoom(page) {
  const before = await read(page);
  const counter = page.locator('#counter');
  const hud = await counter.boundingBox();
  await page.mouse.move(830, 480);
  async function checkWidth(expected, wheel = 0) {
    if (wheel) await page.mouse.wheel(0, wheel);
    await page.waitForTimeout(600);
    // A row below the feet contains only the grid. Measure the distance
    // between two real grid lines, independently of the camera's zoom value.
    const clip = { x: 0, y: 421 + Math.floor(expected * 0.31), width: 560, height: 1 };
    const { data } = PNG.sync.read(await page.screenshot({ clip }));
    const row = [];
    for (let i = 0; i < data.length; i += 4) row.push(data[i]);
    const min = Math.min(...row);
    const lines = row.map((r, x) => (r === min && r !== row[x - 1] ? x : -1)).filter((x) => x >= 0);
    assert.equal(lines[1] - lines[0], expected, 'tile width after wheel delta ' + wheel);
    assert.deepEqual(await counter.boundingBox(), hud, 'zoom must not scale the wallet');
    assert.equal(await page.evaluate(() => scrollY), 0);
  }
  await checkWidth(48);
  await checkWidth(60, -100);
  await checkWidth(42, 200);
  await checkWidth(144, -1000);
  assert.deepEqual(await read(page), before, 'wheel alone must not move or collect');
  await page.mouse.click(640 - 2 * 144, 421);
  await idleAt(page, 1, 0);
  await checkWidth(24, 1500);
  await page.mouse.click(640 + 2 * 24, 421);
  await idleAt(page, 3, 0);
  assert.equal((await read(page)).coins, before.coins, 'visited tiles stay empty at all scales');
  await page.reload();
  await ready(page);
  await checkWidth(48);
  assert.deepEqual(await read(page), before);
  console.log('PASS  Default 48px grid, wheel zoom 24–144px, HUD, click targets and reload');
}

// Measure the rendered grid, not just the clock: a smooth simulation can still
// look jerky if its final camera position is rounded before upscaling.
async function checkScrolling() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  observe(page);
  await mockWeather(page);
  await page.addInitScript(() => {
    window.requestAnimationFrame = (callback) => {
      window.runFrame = callback;
      return 1;
    };
  });
  await page.goto(url);
  await page.waitForFunction(() => !!window.runFrame, null, { polling: 50 });
  await page.keyboard.down('d');
  const results = await page.evaluate(() => {
    const canvas = document.querySelector('#field');
    const gl = canvas.getContext('webgl2');
    const scale = canvas.width / innerWidth;
    const tileSize = 48;
    const angular = (2 * Math.PI) / (tileSize * scale);
    const row = new Uint8Array(4 * tileSize * scale * 4);
    function gridPosition() {
      // Read a strip below the coins. A circular mean tracks the grid lines
      // continuously even as one leaves the strip and a new one arrives.
      gl.readPixels(0, Math.round(365 * scale), row.length / 4, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
      let cos = 0,
        sin = 0;
      for (let i = 0; i < row.length / 4; i++) {
        const weight = Math.max(0, 178 - row[4 * i]);
        cos += Math.cos(i * angular) * weight;
        sin += Math.sin(i * angular) * weight;
      }
      return Math.atan2(sin, cos) / angular / scale;
    }
    let time = 100;
    for (let i = 0; i < 60; i++) window.runFrame((time += 1000 / 60));
    return [60, 120, 144].map((hz) => {
      let previous = gridPosition(),
        maxError = 0;
      for (let i = 0; i < 30; i++) {
        window.runFrame((time += 1000 / hz));
        const next = gridPosition();
        const delta = ((previous - next + 1.5 * tileSize) % tileSize) - tileSize / 2;
        maxError = Math.max(maxError, Math.abs(delta - (3.8 * tileSize) / hz));
        previous = next;
      }
      return { hz, maxError };
    });
  });
  await page.close();
  for (const { hz, maxError } of results)
    assert.ok(maxError < 0.55, 'Unexpected scrolling error at ' + hz + ' Hz: ' + maxError + ' px');
  console.log('PASS  WebGL grid motion at simulated 60/120/144 Hz');
}
try {
  checkClimate();
  const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  observe(desktop);
  await mockWeather(desktop);
  await desktop.goto(url);
  await ready(desktop);
  await checkHud(desktop);
  assert.equal((await read(desktop)).coins, 0);
  assert.ok(await desktop.evaluate(() => !!document.querySelector('#field').getContext('webgl2')));
  await desktop.mouse.click(640 + 48 * 3, 421);
  await idleAt(desktop, 3, 0);
  assert.equal((await read(desktop)).coins, 3);
  await desktop.mouse.click(640 - 48 * 2, 421);
  await idleAt(desktop, 1, 0);
  assert.equal((await read(desktop)).coins, 3, 'previous tiles must be empty');
  await desktop.reload();
  await ready(desktop);
  assert.equal((await read(desktop)).coins, 3, 'wallet persists across reload');
  await desktop.mouse.click(640 + 48 * 2, 421);
  await idleAt(desktop, 3, 0);
  assert.equal((await read(desktop)).coins, 3, 'reloading does not restore coins');
  console.log('PASS  WebGL, click movement, first pick-up, return route and reload');
  await checkZoom(desktop);
  await checkPeople(desktop);
  await desktop.keyboard.down('w');
  await desktop.waitForFunction(() => JSON.parse(localStorage.getItem('pixelword.v1.pose'))?.y < -1.45);
  await desktop.keyboard.up('w');
  await desktop.waitForTimeout(200);
  const north = await read(desktop);
  assert.ok(north.coins >= 5);
  assert.equal(north.dir, 3);
  await desktop.keyboard.down('ArrowLeft');
  await desktop.waitForFunction(() => JSON.parse(localStorage.getItem('pixelword.v1.pose'))?.x < -0.45);
  await desktop.keyboard.up('ArrowLeft');
  await desktop.waitForTimeout(200);
  const west = await read(desktop);
  assert.equal(west.dir, 1);
  assert.ok(west.coins >= north.coins + 4);
  console.log('PASS  WASD, arrows and negative world coordinates');
  await desktop.close();

  const touch = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  });
  observe(touch);
  await mockWeather(touch);
  await touch.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === 'webgl2' ? null : get.call(this, type, ...args);
    };
  });
  await touch.goto(url);
  await ready(touch);
  await touch.touchscreen.tap(195, 443 + 48 * 2);
  await idleAt(touch, 0, 2);
  const down = await read(touch);
  assert.equal(down.dir, 0);
  assert.equal(down.coins, 2);
  await touch.setViewportSize({ width: 844, height: 390 });
  await touch.waitForFunction(() => document.getElementById('field').width === 844);
  await touch.touchscreen.tap(422 + 48 * 2, 216);
  await idleAt(touch, 2, 2);
  assert.equal((await read(touch)).coins, 4);
  for (const [width, height] of [
    [320, 568],
    [568, 320],
  ]) {
    await touch.setViewportSize({ width, height });
    await checkHud(touch);
    await touch.locator('#edit-mode').tap();
    await touch.locator('#tile-tools').waitFor();
    await touch.locator('#layers-toggle').tap();
    await touch.locator('[data-layer=b1]').tap();
    await touch.locator('#play-mode').tap();
    assert.equal(await touch.locator('#tile-tools').isVisible(), false);
    await touch.locator('#characters-button').tap();
    const fits = await touch
      .locator('#characters .panel')
      .evaluate(
        (panel) => panel.clientWidth === panel.scrollWidth && panel.clientHeight === panel.scrollHeight,
      );
    assert(fits, 'the template and upload controls should fit ' + width + 'x' + height);
    await touch.locator('#characters .close').tap();
  }
  assert.equal((await read(touch)).coins, 4);
  console.log(
    'PASS  Icon toolbar, source link, touch, portrait/landscape layout, character dialog and Canvas fallback',
  );
  await touch.close();
  await checkScrolling();
  await checkWeather(browser, url, observe);
  await checkTiles(browser, observe);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
