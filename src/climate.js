// Fengman District, Jilin City. Unix seconds prevent the device time zone
// from changing the map clock, the selected forecast day or the solar cycle.
export const LAT = 43.82016,
  LON = 126.5567;
export const CST = 8 * 3600,
  DAY = 86400;
const site = 'latitude=' + LAT + '&longitude=' + LON + '&timezone=Asia%2FShanghai&timeformat=unixtime';
const fields =
  'temperature_2m,relative_humidity_2m,weather_code,precipitation,rain,showers,snowfall,cloud_cover,visibility,wind_speed_10m,wind_direction_10m,wind_gusts_10m';
export const forecastURL =
  'https://api.open-meteo.com/v1/forecast?' +
  site +
  '&forecast_days=2&current=' +
  fields +
  '&hourly=' +
  fields +
  '&daily=sunrise,sunset';
export const airURL =
  'https://air-quality-api.open-meteo.com/v1/air-quality?' +
  site +
  '&current=pm2_5,pm10,dust&forecast_days=1';
export const clamp = (x) => Math.max(0, Math.min(x, 1));
function smooth(a, b, v) {
  const x = clamp((v - a) / (b - a));
  return x * x * (3 - 2 * x);
}
export const midnight = (t) => Math.floor((t + CST) / DAY) * DAY - CST;
export const clockText = (t, seconds = false) =>
  new Date((t + CST) * 1000).toISOString().slice(11, seconds ? 19 : 16);

// NOAA's fractional-year approximation, used only when a daily pair is
// missing, e.g. opening the local page for the first time without internet.
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
function estimatedSun(start) {
  const date = start + CST,
    year = new Date(date * 1000).getUTCFullYear();
  const jan = Date.UTC(year, 0, 1) / 1000;
  const y = (Math.PI * 2 * (date - jan)) / (Date.UTC(year + 1, 0, 1) / 1000 - jan);
  const { cos, sin, tan, acos } = Math,
    rad = Math.PI / 180;
  const eq =
    229.18 *
    (0.000075 + 0.001868 * cos(y) - 0.032077 * sin(y) - 0.014615 * cos(2 * y) - 0.040849 * sin(2 * y));
  const dec =
    0.006918 -
    0.399912 * cos(y) +
    0.070257 * sin(y) -
    0.006758 * cos(2 * y) +
    0.000907 * sin(2 * y) -
    0.002697 * cos(3 * y) +
    0.00148 * sin(3 * y);
  const lat = LAT * rad;
  const half = (acos(cos(90.833 * rad) / (cos(lat) * cos(dec)) - tan(lat) * tan(dec)) / rad) * 240;
  const noon = date + (720 - 4 * LON - eq) * 60;
  return [noon - half, noon + half];
}

export function sunlight(now, daily) {
  const start = midnight(now);
  const i = daily?.time?.indexOf(start) ?? -1;
  let sunrise = daily?.sunrise?.[i],
    sunset = daily?.sunset?.[i];
  const estimated = !(sunrise > start && sunset > sunrise && sunset < start + DAY);
  if (estimated) [sunrise, sunset] = estimatedSun(start);
  const morning = now < (sunrise + sunset) / 2;
  const minutes = (morning ? now - sunrise : sunset - now) / 60;
  const sunUp = now >= sunrise && now < sunset;
  const daylight = smooth(-36, 43, minutes);
  const glow = 1 - smooth(0, minutes < 0 ? 36 : 58, Math.abs(minutes));
  const phase =
    minutes < -36
      ? '夜晚'
      : !sunUp
        ? morning
          ? '黎明'
          : '黄昏'
        : minutes < 45
          ? morning
            ? '清晨'
            : '傍晚'
          : '白天';
  const orbit = sunUp
    ? (now - sunrise) / (sunset - sunrise)
    : (now - sunset + (morning ? DAY : 0)) / (DAY + sunrise - sunset);
  return { sunrise, sunset, estimated, daylight, glow, phase, sunUp, orbit, morning };
}

export function validForecast(f) {
  const a = f?.current;
  return (
    f?.utc_offset_seconds === CST &&
    Number.isFinite(a?.time) &&
    Number.isFinite(a?.temperature_2m) &&
    Number.isInteger(a?.weather_code)
  );
}

// The first column follows the WMO codes returned by Open-Meteo. Other
// columns describe the relative density of each effect, not physical units.
// https://open-meteo.com/en/docs#weathervariables
export const codes = {
  // name, rain, snow, hail, lightning, fog
  0: ['晴'],
  1: ['晴间多云'],
  2: ['多云'],
  3: ['阴'],
  45: ['雾', 0, 0, 0, 0, 0.7],
  48: ['雾凇', 0, 0, 0, 0, 0.84],
  51: ['毛毛雨', 0.1],
  53: ['细雨', 0.19],
  55: ['密集细雨', 0.3],
  56: ['冻毛毛雨', 0.14],
  57: ['冻细雨', 0.28],
  61: ['小雨', 0.32],
  63: ['中雨', 0.59],
  65: ['大雨', 0.88],
  66: ['小冻雨', 0.35],
  67: ['强冻雨', 0.79],
  71: ['小雪', 0, 0.23],
  73: ['中雪', 0, 0.49],
  75: ['大雪', 0, 0.83],
  77: ['雪粒', 0, 0.12, 0.16],
  80: ['小阵雨', 0.37],
  81: ['阵雨', 0.65],
  82: ['强阵雨', 1],
  85: ['阵雪', 0, 0.36],
  86: ['强阵雪', 0, 0.96],
  95: ['雷阵雨', 0.67, 0, 0, 0.62],
  96: ['雷雨冰雹', 0.6, 0, 0.48, 0.75],
  97: ['强雷暴', 1, 0, 0, 1],
  99: ['强冰雹', 0.78, 0, 0.94, 1],
};

export function conditions(sample, air) {
  const available = !!sample;
  const a = sample ?? {};
  const code = a.weather_code;
  let [name, rain = 0, snow = 0, hail = 0, storm = 0, fog = 0] = codes[code] ?? [
    available ? '天气未知' : '未同步',
  ];
  const ice = [48, 56, 57, 66, 67].includes(code);
  const wind = Math.max(0, a.wind_speed_10m || 0),
    gust = Math.max(wind, a.wind_gusts_10m || 0);
  const direction = a.wind_direction_10m || 0;
  const windX = -Math.sin((direction * Math.PI) / 180) * wind;
  const windY = Math.cos((direction * Math.PI) / 180) * wind;
  const gale = clamp((Math.max(wind, 0.64 * gust) - 24) / 34);
  const visibility = a.visibility ?? 50000;
  const wet = (a.rain || 0) + (a.showers || 0);
  if (wet > 0 && a.snowfall > 0 && !storm) {
    name = '雨夹雪';
    rain = clamp(Math.max(0.26, rain * 0.6, wet * 0.3));
    snow = clamp(Math.max(0.24, snow * 0.6, a.snowfall * 0.8));
  } else if (snow && !rain && gale > 0.38) name = snow > 0.7 ? '暴风雪' : '风吹雪';
  else if (snow >= 0.8 && (a.snowfall * 3600) / a.interval >= 1.5) {
    snow = 1;
    name = '暴雪';
  } else if (code === 65 && (a.precipitation * 3600) / a.interval >= 16) {
    rain = 1;
    name = '暴雨';
  }
  let dust = 0;
  if (!rain && !snow && !storm && !fog && available) {
    // These are visual cues, not an air-quality advisory. Do not infer
    // airborne dust from dry wind alone or fog from rain-limited visibility.
    if (air?.dust >= 80 && visibility < 10000) {
      dust = clamp(0.32 + air.dust / 450);
      name = visibility < 1000 && gale > 0.25 ? '沙尘暴' : gale ? '扬沙' : '浮尘';
    } else if (visibility < 1000 && a.relative_humidity_2m >= 90) {
      fog = 0.9;
      name = '浓雾';
    } else if (air?.pm2_5 >= 65 && visibility < 10000 && a.relative_humidity_2m < 90) {
      fog = 0.42;
      dust = 0.14;
      name = '霾';
    } else if (gale > 0.3) name = '大风';
  }
  if (code === 45 && visibility < 500) {
    fog = 1;
    name = '浓雾';
  }
  const base = [0, 0.19, 0.52, 0.94][code] ?? 0;
  const cloud = Math.max(base, clamp((a.cloud_cover ?? 0) / 100), rain || snow || storm ? 0.78 : 0);
  return {
    name,
    code,
    available,
    air,
    cloud,
    ice,
    fog,
    dust,
    rain,
    snow,
    storm,
    hail,
    gale,
    wind,
    windX,
    windY,
    direction,
    temperature: a.temperature_2m,
    humidity: a.relative_humidity_2m,
  };
}

export function currentReport(data, now) {
  const f = data?.forecast;
  if (!validForecast(f)) return { kind: 'missing' };
  const age = now - f.current.time;
  const air = Math.abs(data.air?.time - now) < 7200 ? data.air : null;
  if (age >= -120 && age <= 1200) return { kind: 'current', sample: f.current, air };
  const h = f.hourly;
  const i = h?.time?.indexOf(Math.floor(now / 3600) * 3600) ?? -1;
  if (
    age >= 0 &&
    age < 2 * DAY &&
    i >= 0 &&
    Number.isFinite(h.temperature_2m?.[i]) &&
    Number.isInteger(h.weather_code?.[i])
  ) {
    const sample = { interval: 3600 };
    for (const [key, values] of Object.entries(h)) sample[key] = values[i];
    return { kind: 'hourly', sample, air };
  }
  return { kind: 'missing' };
}
