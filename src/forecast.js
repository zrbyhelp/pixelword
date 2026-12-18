import { forecastURL, airURL, validForecast } from './climate.js';

export async function json(url, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok) throw new Error('weather ' + response.status);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

// Works both in Node and directly from the self-contained HTML. Coordinates
// are constant; no device location, player data or artwork leaves the game.
export async function download() {
  const [forecast, air] = await Promise.all([json(forecastURL, 8000), json(airURL, 4000).catch(() => null)]);
  if (!validForecast(forecast)) throw new Error('weather unavailable');
  return { forecast, air: air?.current ?? null };
}
