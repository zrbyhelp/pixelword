import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { codes, conditions, currentReport, midnight, sunlight, clockText } from '../src/climate.js';
import { fixture, mockWeather, noon } from './fixtures.mjs';

export function checkClimate() {
  const weather = fixture(),
    sunrise = noon - 5 * 3600,
    sunset = noon + 4 * 3600;
  const s = (t) => sunlight(t, weather.forecast.daily);
  assert.equal(clockText(noon), '12:00');
  assert.equal(clockText(midnight(noon)), '00:00');
  assert.equal(s(sunrise - 2).phase, '黎明');
  assert.equal(s(sunrise).sunUp, true);
  assert.equal(s(sunrise + 60).phase, '清晨');
  assert.equal(s(noon).phase, '白天');
  assert.equal(s(sunset - 2).phase, '傍晚');
  assert.equal(s(sunset).phase, '黄昏');
  assert.equal(s(sunset + 3600).phase, '夜晚');
  assert.ok(Math.abs(s(sunset - 1).daylight - s(sunset + 1).daylight) < 0.002);
  assert.equal(s(midnight(noon) + 86400).sunrise, sunrise + 86400);
  const winter = sunlight(noon),
    summer = sunlight(Date.parse('2026-06-21T04:00:00Z') / 1000);
  assert(winter.estimated && summer.estimated);
  assert(Math.abs(winter.sunrise - sunrise) < 600 && Math.abs(winter.sunset - sunset) < 600);
  assert(summer.sunset - summer.sunrise > 15 * 3600);
  assert.equal(currentReport(weather, noon).kind, 'current');
  assert.equal(currentReport(weather, noon + 3600 * 7).kind, 'hourly');
  assert.equal(currentReport(weather, noon + 3600 * 42).kind, 'missing');
  const expected = [
    0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96,
    97, 99,
  ];
  assert.deepEqual(Object.keys(codes).map(Number), expected);
  for (const code of expected) {
    const result = conditions({ ...weather.forecast.current, weather_code: code });
    assert.equal(result.available, true);
    if (code >= 51) assert(result.rain > 0 || result.snow > 0 || result.hail > 0);
    if (code >= 95) assert(result.storm > 0);
    if ([56, 57, 66, 67].includes(code)) assert(result.ice);
  }
  assert.equal(conditions({ weather_code: 73, snowfall: 1, rain: 0.1 }).name, '雨夹雪');
  assert.equal(
    conditions({ weather_code: 0, visibility: 700, wind_speed_10m: 55 }, { dust: 240 }).name,
    '沙尘暴',
  );
  assert.equal(
    conditions({ weather_code: 1, visibility: 3700, relative_humidity_2m: 64 }, { pm2_5: 120 }).name,
    '霾',
  );
  assert.equal(conditions({ weather_code: 75, wind_speed_10m: 55 }).name, '暴风雪');
  console.log('PASS  29 weather codes, mixed precipitation, wind, dust, haze, solar fallback and midnight');
}

function testSheet(width = 144, height = 192, missing = -1, opaque = false) {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const row = Math.floor(y / 48),
        col = Math.floor(x / 48);
      if (!opaque && (row * 3 + col === missing || x % 48 < 10 || x % 48 >= 38 || y % 48 < 5 || y % 48 >= 44))
        continue;
      png.data.set([230 - row * 30, 10 + col * 20, 184, 255], (y * width + x) * 4);
    }
  return { name: '$行走测试.png', mimeType: 'image/png', buffer: PNG.sync.write(png) };
}

async function pixel(page, x = 640, y = 400) {
  const pic = PNG.sync.read(await page.screenshot({ clip: { x, y, width: 1, height: 1 } }));
  return Array.from(pic.data.subarray(0, 3));
}

export async function checkPeople(page) {
  const dialog = page.locator('#characters');
  const open = async () => {
    await page.locator('#characters-button').click();
    await dialog.waitFor();
  };
  const apply = async () => {
    await page.locator('#apply').click();
    await dialog.waitFor({ state: 'hidden' });
  };
  const input = page.locator('#character-file');
  const pose = () =>
    page.evaluate(() => [
      localStorage.getItem('pixelword.v1.pose'),
      document.querySelector('#count').getAttribute('aria-label'),
    ]);
  const earlier = await pose();
  await open();
  assert(await page.locator('#sheet-example').isVisible());
  assert.equal(await input.getAttribute('accept'), 'image/png,.png');
  const download = page.waitForEvent('download');
  await page.locator('#template').click();
  const file = await download;
  assert.equal(file.suggestedFilename(), '$Rover.png');
  const raw = await readFile(await file.path());
  assert.deepEqual(raw, await readFile('assets/$Rover.png'));
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(360);
  await page.keyboard.up('KeyD');
  assert.deepEqual(await pose(), earlier, 'movement must pause in the dialog');
  for (const [sample, message] of [
    [testSheet(48, 48), '48 × 48 px'],
    [testSheet(576, 384), '576 × 384 px'],
    [{ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a png') }, '只支持透明 PNG'],
    [testSheet(144, 192, 7), '第 3 行第 2 列'],
    [testSheet(144, 192, -1, true), '背景不透明'],
  ]) {
    await input.setInputFiles(sample);
    await page.locator('#character-error').filter({ hasText: message }).waitFor({ timeout: 2600 });
    assert.equal(await page.locator('#apply').isVisible(), false);
  }
  await input.setInputFiles({ name: '$Rover.png', mimeType: 'image/png', buffer: raw });
  await page.locator('#apply').waitFor({ timeout: 3000 });
  await page.keyboard.press('Escape');
  await page.locator('#sheet-spec').waitFor();
  await input.setInputFiles(testSheet());
  await page.locator('#apply').waitFor({ timeout: 3000 });
  await page.locator('#turn-left').click();
  await page.locator('#turn-right').click();
  await apply();
  assert.deepEqual(await pixel(page), [170, 30, 184], 'right-facing frame rendered in WebGL');
  assert.deepEqual(
    await page.locator('#portrait').evaluate((c) => [...c.getContext('2d').getImageData(16, 16, 1, 1).data]),
    [230, 30, 184, 255],
    'avatar follows the equipped character and faces forward',
  );
  await page.reload();
  await page.waitForFunction(() => !document.getElementById('characters-button').disabled);
  assert.deepEqual(await pixel(page), [170, 30, 184], 'custom sprite restored');
  await open();
  assert.equal(await page.locator('#person-name').innerText(), '行走测试');
  await page.locator('.choice[aria-label="默认人物"]').click();
  await apply();
  assert.notDeepEqual(await pixel(page), [170, 30, 184]);
  await open();
  await input.setInputFiles(testSheet(48, 48));
  await page.locator('#character-error').filter({ hasText: '48 × 48 px' }).waitFor();
  assert.equal(await page.locator('#apply').isVisible(), false);
  await page.locator('.choice[aria-label="行走测试"]').click();
  await apply();
  await open();
  await page.locator('.choice[aria-label="默认人物"]').click();
  await apply();
  await page.reload();
  await open();
  await input.setInputFiles(testSheet());
  await apply();
  assert.deepEqual(await pixel(page), [170, 30, 184], 'reselecting a saved sheet from disk');
  await open();
  assert.equal(
    await page.locator('.choice').count(),
    2,
    'duplicate uploads should reuse the same saved character',
  );
  await page.locator('#remove').click();
  await page.locator('#confirm-remove').click();
  await page.locator('#person-name').filter({ hasText: '默认人物' }).waitFor({ timeout: 2500 });
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual(await pose(), earlier, 'switching characters must preserve the wallet and pose');
  console.log(
    'PASS  Labeled PNG template, strict 3×4 checks, no frame filling, character rendering, switching, reload and removal',
  );
}

export async function checkWeather(browser, url, observe) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 760 },
    timezoneId: 'America/New_York',
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  observe(page);
  const state = await mockWeather(page);
  await page.goto(url);
  const weather = page.locator('#weather');
  const contains = async (id, text) =>
    page
      .locator('#' + id)
      .filter({ hasText: text })
      .waitFor({ timeout: 4000 });
  await contains('condition', '晴 -8°');
  await page.locator('#weather-button').tap();
  await contains('beijing', '12:00:00');
  await contains('sunrise', '07:00');
  await contains('sunset', '16:00');
  await contains('phase', '白天');
  await page.keyboard.press('Escape');
  await weather.waitFor({ state: 'hidden' });
  const day = await pixel(page, 180, 412);
  state.body = fixture(noon + 7 * 3600, { weather_code: 75, snowfall: 0.1 });
  await page.clock.setFixedTime(new Date((noon + 7 * 3600) * 1000));
  await contains('condition', '大雪');
  const night = await pixel(page, 180, 412);
  assert(night[0] + 40 < day[0], 'night palette should darken the grid');
  const flakes = await page.evaluate(() => {
    const canvas = document.getElementById('effects');
    return canvas
      .getContext('2d')
      .getImageData(0, 0, canvas.width, canvas.height)
      .data.some((v, i) => i % 4 === 3 && v > 140);
  });
  assert(flakes, 'snow must create visible particles');
  await page.locator('#weather-button').tap();
  await contains('beijing', '19:00:00');
  await contains('phase', '夜晚');
  state.unavailable = true;
  await page.clock.setFixedTime(new Date((noon + 9 * 3600) * 1000));
  await contains('report', '缓存预报');
  await page.clock.setFixedTime(new Date((noon + 72 * 3600) * 1000));
  await contains('report', '暂时无法获取天气');
  await contains('sunrise', '约');
  state.unavailable = false;
  state.body = fixture(noon + 72 * 3600, { weather_code: 95, temperature_2m: 18 });
  await page.locator('#retry').tap();
  await contains('forecast', '雷阵雨 18°C');
  await contains('phase', '白天');
  await weather.locator('.close').tap();
  await weather.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#count').getAttribute('aria-label'), '0 PX');
  await page.close();
  console.log(
    'PASS  Beijing time across device zones, automatic weather change, night, cached forecast, outage and recovery',
  );
}
