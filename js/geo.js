// 搜尋店名／地址、由座標查地址：使用 OpenStreetMap 的免費服務 Nominatim
// 使用規則：每秒最多 1 次、不能邊打字邊搜尋（只在按下搜尋時才查）

const BASE = 'https://nominatim.openstreetmap.org';
const MIN_INTERVAL_MS = 1100;

let lastCall = 0;

async function politeFetch(url) {
  const wait = lastCall + MIN_INTERVAL_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`搜尋服務回應錯誤（${res.status}）`);
  return res.json();
}

const ASIAN_ORDER = new Set(['tw', 'cn', 'hk', 'mo', 'jp', 'kr']);

// ===== 搜尋結果的語言：中文（當地名稱）或 English，會記在手機裡 =====

const LANG_KEY = 'foodmap.searchLang';
export const SEARCH_LANGS = { zh: '中文', en: 'English' };

export function getSearchLang() {
  const v = localStorage.getItem(LANG_KEY);
  return v in SEARCH_LANGS ? v : 'zh';
}

export function setSearchLang(lang) {
  if (lang in SEARCH_LANGS) localStorage.setItem(LANG_KEY, lang);
}

function nominatimLang() {
  return getSearchLang() === 'en' ? 'en' : 'zh-TW,zh,en';
}

// 把 Nominatim 的結果整理成好讀的地址
export function formatAddress(result) {
  const a = result.address || {};
  if (getSearchLang() === 'zh' && ASIAN_ORDER.has(a.country_code)) {
    let house = a.house_number || '';
    if (house && !/[號号]$/.test(house)) house += '號';
    const parts = [
      a.city || a.county || a.state || '',
      a.city_district || a.district || a.town || a.suburb || a.village || '',
      a.road || a.pedestrian || a.footway || '',
      house,
    ];
    const text = [...new Set(parts.filter(Boolean))].join('');
    if (text) return text;
  }
  // 其他國家：用完整地址，去掉店名、郵遞區號和國家
  const name = result.name || '';
  return String(result.display_name || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s !== name && s !== a.postcode && s !== a.country)
    .join(', ');
}

const FOOD_TYPES = new Set([
  'restaurant', 'cafe', 'fast_food', 'food_court', 'bar', 'pub', 'ice_cream', 'biergarten',
  'bakery', 'confectionery', 'pastry', 'deli', 'tea', 'coffee', 'beverages', 'seafood', 'butcher',
]);

export function isFoodPlace(result) {
  return FOOD_TYPES.has(result.type);
}

function toResult(r) {
  return {
    name: r.name || String(r.display_name || '').split(',')[0].trim(),
    rawName: r.name || '',
    address: formatAddress(r),
    lat: Number(r.lat),
    lng: Number(r.lon),
    isFood: isFoodPlace(r),
    osm: r.osm_type && r.osm_id ? { type: r.osm_type, id: r.osm_id } : null,
  };
}

// 完整搜尋（按下「搜尋」時）：以 center 附近的結果優先
export async function searchPlaces(query, center) {
  const params = new URLSearchParams({
    format: 'jsonv2',
    q: query,
    limit: '15',
    addressdetails: '1',
    'accept-language': nominatimLang(),
  });
  if (center) {
    const d = 0.3; // 大約 30 公里
    params.set('viewbox', [center.lng - d, center.lat - d, center.lng + d, center.lat + d].join(','));
    params.set('bounded', '0');
  }
  const list = await politeFetch(`${BASE}/search?${params}`);
  return list.map(toResult);
}

// 由座標查地址（長按放點、用目前位置時）
export async function reverseGeocode(lat, lng) {
  const params = new URLSearchParams({
    format: 'jsonv2',
    lat: String(lat),
    lon: String(lng),
    zoom: '18',
    addressdetails: '1',
    'accept-language': nominatimLang(),
  });
  const r = await politeFetch(`${BASE}/reverse?${params}`);
  if (!r || r.error) return null;
  return toResult(r);
}

// ===== 邊打字邊建議：Photon（免費、專門給「打一半就找」用） =====

const PHOTON = 'https://photon.komoot.io/api/';
const OSM_TYPES = { N: 'node', W: 'way', R: 'relation' };
let photonController = null;

function photonAddress(p) {
  if (getSearchLang() === 'zh' && ASIAN_ORDER.has(String(p.countrycode || '').toLowerCase())) {
    let house = p.housenumber || '';
    if (house && !/[號号]$/.test(house)) house += '號';
    const district = /[區鄉鎮市]$/.test(p.district || '') ? p.district : '';
    const text = [p.city || p.county || p.state || '', district, p.street || '', house].filter(Boolean).join('');
    if (text) return text;
  }
  const street = p.housenumber ? `No. ${p.housenumber}, ${p.street || ''}` : (p.street || '');
  return [street, p.district, p.city || p.county || p.state]
    .filter((x, i, arr) => x && x !== p.name && arr.indexOf(x) === i)
    .join(', ');
}

function photonToResult(f) {
  const p = f.properties || {};
  const [lng, lat] = f.geometry?.coordinates || [];
  return {
    name: p.name || p.street || '',
    rawName: p.name || '',
    address: photonAddress(p),
    lat: Number(lat),
    lng: Number(lng),
    isFood: FOOD_TYPES.has(p.osm_value),
    osm: p.osm_type && p.osm_id ? { type: OSM_TYPES[p.osm_type] || p.osm_type, id: p.osm_id } : null,
  };
}

export async function suggestPlaces(query, center) {
  photonController?.abort();
  const controller = new AbortController();
  photonController = controller;
  // lang=default：用當地名稱（台灣就是中文），不管手機設成什麼語言
  const params = new URLSearchParams({ q: query, limit: '15', lang: getSearchLang() === 'en' ? 'en' : 'default' });
  if (center) {
    params.set('lat', center.lat.toFixed(5));
    params.set('lon', center.lng.toFixed(5));
  }
  const url = `${PHOTON}?${params}`;
  const tries = 3;
  for (let attempt = 0; attempt < tries; attempt += 1) {
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`建議服務回應錯誤（${res.status}）`);
      const data = await res.json();
      return (data.features || []).map(photonToResult).filter((r) => r.name && Number.isFinite(r.lat));
    } catch (err) {
      if (err.name === 'AbortError' || attempt === tries - 1) throw err;
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1))); // 斷線就等一下再試
    }
  }
  return [];
}

// ===== 排序：吃的排前面，同一類由近到遠 =====

export function distanceMeters(a, b) {
  const R = 6371000;
  const toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad;
  const dLng = (b.lng - a.lng) * toRad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function formatDistance(m) {
  if (!Number.isFinite(m)) return '';
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} 公尺`;
  if (m < 100000) return `${(m / 1000).toFixed(1)} 公里`;
  return `${Math.round(m / 1000)} 公里`;
}

export function rankResults(list, center) {
  const seen = new Set();
  const out = [];
  for (const r of list) {
    const key = r.osm ? `${r.osm.type}/${r.osm.id}` : `${r.name}|${r.lat.toFixed(4)}|${r.lng.toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...r, distance: center ? distanceMeters(center, r) : NaN });
  }
  return out.sort((a, b) => (b.isFood - a.isFood) || ((a.distance || 0) - (b.distance || 0)));
}
