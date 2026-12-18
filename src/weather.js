import { atmosphere } from './atmosphere.js';
import { clockText, currentReport, conditions, sunlight, validForecast } from './climate.js';
import { download, json } from './forecast.js';
import { landscape, symbol } from './landscape.js';

const $ = (id) => document.getElementById(id);
const cacheKey = 'pixelword.fengman.v1';
const directions = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
const readableWind = (s) =>
  !s.available
    ? '—'
    : s.wind < 1
      ? '静风'
      : directions[Math.round(s.direction / 45) % 8] + '风 ' + Math.round(s.wind) + ' km/h';
const put = (id, text) => {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
};

export function startWeather(stop, paintGround) {
  const button = $('weather-button'),
    dialog = $('weather');
  const icon = $('symbol').getContext('2d'),
    panorama = $('skyline').getContext('2d');
  const effects = atmosphere(paintGround);
  let offset = 0,
    data = null,
    pending = false,
    offline = false,
    nextCheck = 0;
  let previous = '',
    lastVisual = '',
    weather,
    day;
  const time = () => (Date.now() + offset) / 1000;
  try {
    const stored = JSON.parse(localStorage.getItem(cacheKey));
    if (validForecast(stored?.forecast)) data = stored;
  } catch {
    /* local data is optional */
  }

  function display(force = false) {
    const now = time();
    const report = currentReport(data, now);
    const key = report.kind + '|' + report.sample?.time;
    const changed = previous !== key;
    if (force || changed) weather = conditions(report.sample, report.air);
    day = sunlight(now, data?.forecast.daily);
    const s = { ...day, ...weather };
    const visual = [key, day.phase, day.sunUp, Math.floor(now / 10)].join('|');
    if (force || visual !== lastVisual) {
      effects.set(s, previous !== '' && (changed || (force && weather.available)));
      symbol(icon, s);
      lastVisual = visual;
    }
    previous = key;
    const t = clockText(now);
    const waiting = pending && !weather.available;
    const predicted = report.kind === 'hourly';
    const degrees = weather.available ? Math.round(weather.temperature) + '°' : '';
    const label = weather.available ? weather.name + ' ' + degrees : waiting ? '同步中' : '未同步';
    put('clock', t);
    put('condition', label);
    button.classList.toggle('cached', weather.available && (predicted || offline));
    button.title = '吉林市 · 丰满区  ' + (predicted ? '缓存预报 ' : '') + label + '  北京时间 ' + t;
    button.setAttribute('aria-label', button.title);
    if (!dialog.open) return;
    put('beijing', clockText(now, true));
    put('forecast', weather.available ? label + 'C' : waiting ? '正在同步天气' : '天气未同步');
    put('phase', day.phase);
    put('sunrise', (day.estimated ? '约 ' : '') + clockText(day.sunrise));
    put('sunset', (day.estimated ? '约 ' : '') + clockText(day.sunset));
    put('wind', readableWind(weather));
    put('humidity', Number.isFinite(weather.humidity) ? weather.humidity + '%' : '—');
    let status;
    if (waiting) status = '正在获取丰满区天气…';
    else if (!weather.available) status = '暂时无法获取天气，昼夜仍按北京时间运行。';
    else if (predicted) status = '缓存预报 · ' + clockText(report.sample.time) + ' 时段';
    else status = (offline ? '缓存天气' : '模型天气') + ' · ' + clockText(report.sample.time) + ' 更新';
    put('report', status);
    $('retry').hidden = pending || !(offline || predicted || !weather.available);
    landscape(panorama, s);
  }

  async function refresh() {
    if (pending) return;
    pending = true;
    if (!weather) display();
    try {
      let result;
      if (location.protocol !== 'file:') {
        const start = Date.now();
        try {
          result = await json('/api/fengman', 9700);
          if (Number.isFinite(result?.serverTime)) {
            // Account for time spent waiting for the upstream provider on a cache miss.
            const end = Date.now();
            const spent = result.serverTime - (result.receivedAt ?? result.serverTime);
            offset = result.serverTime - end + Math.max(0, end - start - spent) / 2;
          }
        } catch {
          /* A plain static host can still use the public endpoint. */
        }
      }
      if (!validForecast(result?.forecast)) result = await download();
      if (!validForecast(result.forecast) || currentReport(result, time()).kind === 'missing')
        throw new Error('invalid sample');
      if (!data || !result.offline || result.forecast.current.time >= data.forecast.current.time)
        data = { forecast: result.forecast, air: result.air };
      offline = !!result.offline;
      try {
        localStorage.setItem(cacheKey, JSON.stringify(data));
      } catch {
        /* in-memory weather remains usable */
      }
    } catch {
      offline = true;
    } finally {
      pending = false;
      // Give the provider a short grace period at every quarter hour.
      nextCheck = offline ? time() + 180 : Math.max(time() + 60, data.forecast.current.time + 935);
      display(true);
    }
  }

  function tickClock() {
    if (document.hidden) return;
    if (time() >= nextCheck && !pending) refresh();
    display();
  }
  button.onclick = () => {
    stop();
    dialog.showModal();
    display();
  };
  dialog.onclick = (e) => {
    if (e.target === dialog || e.target.closest('.close')) dialog.close();
  };
  $('retry').onclick = refresh;
  window.addEventListener('online', refresh);
  window.addEventListener('pageshow', tickClock);
  document.addEventListener('visibilitychange', tickClock);
  refresh();
  setInterval(tickClock, 1000);
  button.disabled = false;
  return effects;
}
