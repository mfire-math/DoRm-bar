// 날씨·미세먼지 — Open-Meteo(키 없이 무료). 위치는 설정에서 도시 이름으로 찾음
const { net } = require('electron');

const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';
const AIR_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';

// 한국 환경부 기준(㎍/㎥): 좋음·보통·나쁨·매우나쁨
const PM10_STEPS = [30, 80, 150];
const PM25_STEPS = [15, 35, 75];
const GRADES = ['좋음', '보통', '나쁨', '매우나쁨'];

const grade = (v, steps) => (v == null ? -1 : steps.filter((s) => v > s).length);

function icon(code) {
  if (code == null) return '';
  if (code === 0) return '☀️';
  if (code <= 2) return '🌤';
  if (code === 3) return '☁️';
  if (code <= 48) return '🌫';
  if (code <= 67 || (code >= 80 && code <= 82)) return '🌧';
  if (code <= 77 || code === 85 || code === 86) return '❄️';
  return '⛈';
}

async function getJson(url) {
  const r = await net.fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/** {temp, hi, lo, rain, icon, pm: {grade, label, pm10, pm25}} — 실패한 쪽은 비움 */
async function fetchWeather({ lat, lon }) {
  const q = `latitude=${lat}&longitude=${lon}&timezone=auto`;
  const [w, a] = await Promise.allSettled([
    getJson(`${WEATHER_URL}?${q}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=1`),
    getJson(`${AIR_URL}?${q}&current=pm10,pm2_5`),
  ]);
  const out = {};
  if (w.status === 'fulfilled') {
    const c = w.value.current || {}, d = w.value.daily || {};
    out.temp = Math.round(c.temperature_2m);
    out.icon = icon(c.weather_code);
    out.hi = Math.round(d.temperature_2m_max?.[0]);
    out.lo = Math.round(d.temperature_2m_min?.[0]);
    out.rain = d.precipitation_probability_max?.[0] ?? null;
  }
  if (a.status === 'fulfilled') {
    const pm10 = a.value.current?.pm10 ?? null, pm25 = a.value.current?.pm2_5 ?? null;
    const g = Math.max(grade(pm10, PM10_STEPS), grade(pm25, PM25_STEPS));
    out.pm = { grade: g, label: GRADES[g] || '', pm10: pm10 == null ? null : Math.round(pm10), pm25: pm25 == null ? null : Math.round(pm25) };
  }
  return out;
}

/** 도시 이름 → [{name, lat, lon}] */
async function searchPlace(name) {
  const j = await getJson(`${GEO_URL}?name=${encodeURIComponent(String(name).slice(0, 60))}&count=6&language=ko`);
  return (j.results || []).map((r) => ({
    name: [r.name, r.admin1, r.country].filter(Boolean).join(', '),
    lat: r.latitude, lon: r.longitude,
  }));
}

module.exports = { fetchWeather, searchPlace };
