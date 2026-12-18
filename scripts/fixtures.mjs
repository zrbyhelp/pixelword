import { midnight } from '../src/climate.js';

export const noon = Date.parse('2026-12-18T12:00:00+08:00') / 1000;
export function fixture(now = noon, patch = {}, air = {}) {
  const start = midnight(now);
  const current = {
    time: Math.floor(now / 900) * 900,
    interval: 900,
    temperature_2m: -8,
    weather_code: 0,
    relative_humidity_2m: 61,
    rain: 0,
    snowfall: 0,
    precipitation: 0,
    showers: 0,
    wind_speed_10m: 7,
    wind_direction_10m: 270,
    wind_gusts_10m: 10,
    cloud_cover: 0,
    visibility: 28000,
    ...patch,
  };
  const days = [start, start + 86400];
  const daily = {
    time: days,
    sunrise: days.map((t) => t + 7 * 3600),
    sunset: days.map((t) => t + 16 * 3600),
  };
  const hourly = {};
  for (const [name, value] of Object.entries(current))
    if (name !== 'interval')
      hourly[name] = Array.from({ length: 48 }, (_, i) => (name === 'time' ? start + i * 3600 : value));
  return {
    forecast: { utc_offset_seconds: 28800, current, daily, hourly },
    air: { time: current.time, pm2_5: 0, pm10: 0, dust: 0, ...air },
  };
}

export async function mockWeather(page, now = noon, patch = {}, air = {}) {
  const state = { body: fixture(now, patch, air), unavailable: false, requests: 0 };
  await page.clock.setFixedTime(new Date(now * 1000));
  await page.route(/(\/api\/fengman$|\.open-meteo\.com\/v1\/)/, async (route) => {
    const url = route.request().url();
    const quality = url.includes('air-quality-api');
    if (!quality) state.requests++;
    const response = quality
      ? { current: state.body.air }
      : url.includes('open-meteo')
        ? state.body.forecast
        : state.body;
    await route.fulfill({
      json: state.unavailable ? {} : response,
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  return state;
}
