// 地圖：底圖、記住上次看的位置、我的位置
import { TILE_URL, TILE_ATTRIBUTION, DEFAULT_VIEW } from './config.js';
import { toast } from './ui.js';

const VIEW_KEY = 'foodmap.mapView';

let map = null;
let meMarker = null;

function loadSavedView() {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY));
    if (v && Number.isFinite(v.lat) && Number.isFinite(v.lng) && Number.isFinite(v.zoom)) return v;
  } catch (_) { /* 沒有存過就用預設 */ }
  return null;
}

function saveView() {
  const c = map.getCenter();
  localStorage.setItem(VIEW_KEY, JSON.stringify({ lat: c.lat, lng: c.lng, zoom: map.getZoom() }));
}

export function hasSavedView() {
  return loadSavedView() !== null;
}

export function createMap(elementId) {
  const view = loadSavedView() || DEFAULT_VIEW;

  map = L.map(elementId, {
    zoomControl: false,
    attributionControl: false,
    tapHold: true,           // iPhone 長按（之後「長按放點」會用到）
    worldCopyJump: true,
  }).setView([view.lat, view.lng], view.zoom);

  L.control.attribution({ position: 'bottomleft', prefix: false }).addTo(map);

  L.tileLayer(TILE_URL, {
    maxZoom: 19,
    attribution: TILE_ATTRIBUTION,
    crossOrigin: true,       // 之後「匯出分享圖片」需要
  }).addTo(map);

  map.on('moveend', saveView);
  map.on('locationfound', onLocationFound);
  map.on('locationerror', onLocationError);

  return map;
}

export function getMap() {
  return map;
}

// ----- 我的位置 -----

let locateButton = null;

export function locateMe(button) {
  locateButton = button || null;
  if (!('geolocation' in navigator)) {
    toast('這個瀏覽器不支援定位');
    return;
  }
  locateButton?.classList.add('is-busy');
  map.locate({ setView: true, maxZoom: 16, enableHighAccuracy: true, timeout: 15000 });
}

function onLocationFound(e) {
  locateButton?.classList.remove('is-busy');
  const icon = L.divIcon({ className: '', html: '<div class="me-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] });
  if (meMarker) {
    meMarker.setLatLng(e.latlng);
  } else {
    meMarker = L.marker(e.latlng, { icon, interactive: false, keyboard: false, zIndexOffset: -100 }).addTo(map);
  }
}

function onLocationError(e) {
  locateButton?.classList.remove('is-busy');
  if (e.code === 1) {
    toast('沒有定位權限。iPhone 請到「設定 › 隱私權與安全性 › 定位服務」打開 Safari 的定位', 5000);
  } else if (e.code === 3) {
    toast('定位逾時，請到空曠一點的地方再試一次');
  } else {
    toast('暫時抓不到你的位置，請稍後再試');
  }
}
