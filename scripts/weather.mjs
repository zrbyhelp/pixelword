import { download } from '../src/forecast.js';

// Share a single fetch across tabs and simultaneous connections. This route
// serves only Fengman, never a URL or coordinates supplied by a client.
let cached,
  pending,
  retryAt = 0;
export async function serveWeather(res) {
  const now = Date.now();
  if (now >= retryAt && (!cached || now >= cached.expires)) {
    pending ??= download()
      .then((data) => {
        const sample = data.forecast.current.time * 1000;
        if (Math.abs(Date.now() - sample) > 20 * 60000) throw new Error('stale sample');
        cached = { ...data, expires: Math.max(Date.now() + 30000, sample + 935000) };
      })
      .catch(() => {
        retryAt = Date.now() + 30000;
      })
      .finally(() => {
        pending = null;
      });
    await pending;
  }
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(
    JSON.stringify({ ...cached, receivedAt: now, serverTime: Date.now(), offline: Date.now() < retryAt }),
  );
}
