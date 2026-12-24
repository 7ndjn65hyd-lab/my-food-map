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

// 把 Nominatim 的結果整理成好讀的地址
export function formatAddress(result) {
  const a = result.address || {};
  if (ASIAN_ORDER.has(a.country_code)) {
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

// 搜尋：以目前地圖畫面附近的結果優先
export async function searchPlaces(query, bounds) {
  const params = new URLSearchParams({
    format: 'jsonv2',
    q: query,
    limit: '10',
    addressdetails: '1',
    'accept-language': 'zh-TW,zh,en',
  });
  if (bounds) {
    params.set('viewbox', [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()].join(','));
    params.set('bounded', '0');
  }
  const list = await politeFetch(`${BASE}/search?${params}`);
  const seen = new Set();
  return list.map(toResult).filter((r) => {
    const key = `${r.name}|${r.lat.toFixed(5)}|${r.lng.toFixed(5)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// 由座標查地址（長按放點、用目前位置時）
export async function reverseGeocode(lat, lng) {
  const params = new URLSearchParams({
    format: 'jsonv2',
    lat: String(lat),
    lon: String(lng),
    zoom: '18',
    addressdetails: '1',
    'accept-language': 'zh-TW,zh,en',
  });
  const r = await politeFetch(`${BASE}/reverse?${params}`);
  if (!r || r.error) return null;
  return toResult(r);
}
