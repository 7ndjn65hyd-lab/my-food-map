// 地圖：底圖、店家泡泡、新增時的暫時圖釘、我的位置
import { TILE_URL, TILE_ATTRIBUTION, DEFAULT_VIEW } from './config.js';
import { toast, escapeHtml, ratingLevel, firstChar } from './ui.js';

const VIEW_KEY = 'foodmap.mapView';
const LABEL_MIN_ZOOM = 14; // 放大到這個程度才顯示店名

let map = null;
let meMarker = null;
let placeLayer = null;
const markers = new Map(); // placeId → marker
let selectedId = null;
let tempPin = null;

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

function updateLabelVisibility() {
  map.getContainer().classList.toggle('show-labels', map.getZoom() >= LABEL_MIN_ZOOM);
}

export function createMap(elementId) {
  const view = loadSavedView() || DEFAULT_VIEW;

  map = L.map(elementId, {
    zoomControl: false,
    attributionControl: false,
    tapHold: true, // iPhone 長按
    worldCopyJump: true,
  }).setView([view.lat, view.lng], view.zoom);

  L.control.attribution({ position: 'bottomleft', prefix: false }).addTo(map);

  L.tileLayer(TILE_URL, {
    maxZoom: 19,
    attribution: TILE_ATTRIBUTION,
    crossOrigin: true, // 之後「匯出分享圖片」需要
  }).addTo(map);

  placeLayer = L.layerGroup().addTo(map);

  map.on('moveend', saveView);
  map.on('zoomend', updateLabelVisibility);
  map.on('locationfound', onLocationFound);
  map.on('locationerror', onLocationError);
  updateLabelVisibility();

  return map;
}

export function getMap() {
  return map;
}

// ----- 店家泡泡 -----

function bubbleIcon(place, selected) {
  const level = ratingLevel(place.rating);
  return L.divIcon({
    className: `place-marker level-${level}${selected ? ' is-selected' : ''}`,
    html: `<div class="bubble">${escapeHtml(firstChar(place.name))}</div>`
      + `<div class="bubble-label">${escapeHtml(place.name)}</div>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
}

export function renderPlaces(places, onClick) {
  placeLayer.clearLayers();
  markers.clear();
  for (const p of places) {
    const m = L.marker([p.lat, p.lng], {
      icon: bubbleIcon(p, p.id === selectedId),
      title: p.name,
      riseOnHover: true,
      zIndexOffset: p.id === selectedId ? 1000 : 0,
    });
    m.on('click', () => onClick(p.id));
    m.placeData = p;
    m.addTo(placeLayer);
    markers.set(p.id, m);
  }
}

export function setSelected(id) {
  const prev = selectedId;
  selectedId = id;
  for (const pid of [prev, id]) {
    const m = pid && markers.get(pid);
    if (m) {
      m.setIcon(bubbleIcon(m.placeData, pid === selectedId));
      m.setZIndexOffset(pid === selectedId ? 1000 : 0);
    }
  }
}

export function fitToPlaces(places) {
  if (!places.length) return;
  if (places.length === 1) {
    map.setView([places[0].lat, places[0].lng], 16);
    return;
  }
  const bounds = L.latLngBounds(places.map((p) => [p.lat, p.lng]));
  map.fitBounds(bounds, { padding: [60, 60], maxZoom: 16 });
}

// 把某個點移到「沒有被下方卡片蓋住」的區域中間
export function focusOn(lat, lng, { zoom = null, coveredBottom = 0 } = {}) {
  const z = zoom ?? Math.max(map.getZoom(), 15);
  const size = map.getSize();
  const top = 70; // 上方搜尋列的高度
  const visibleBottom = Math.max(top + 80, size.y - coveredBottom);
  const targetY = top + (visibleBottom - top) / 2;
  const point = map.project([lat, lng], z);
  const center = map.unproject(point.add(L.point(0, size.y / 2 - targetY)), z);
  map.setView(center, z, { animate: true });
}

// ----- 新增時的暫時圖釘（可以拖動） -----

export function showTempPin(lat, lng, onMove) {
  clearTempPin();
  const icon = L.divIcon({
    className: 'temp-pin',
    html: '<div class="temp-pin-head">＋</div><div class="temp-pin-tail"></div>',
    iconSize: [48, 62],
    iconAnchor: [24, 60],
  });
  tempPin = L.marker([lat, lng], { icon, draggable: true, autoPan: true, zIndexOffset: 2000 }).addTo(map);
  tempPin.on('dragend', () => {
    const p = tempPin.getLatLng();
    onMove?.(p.lat, p.lng);
  });
  return tempPin;
}

export function getTempPinLatLng() {
  return tempPin ? tempPin.getLatLng() : null;
}

export function clearTempPin() {
  if (tempPin) {
    tempPin.remove();
    tempPin = null;
  }
}

// ----- 長按地圖（電腦：按右鍵） -----

export function onLongPress(callback) {
  map.on('contextmenu', (e) => callback(e.latlng.lat, e.latlng.lng));
}

// ----- 我的位置 -----

let locateButton = null;
let locateWaiters = [];

export function locateMe(button) {
  locateButton = button || null;
  if (!('geolocation' in navigator)) {
    toast('這個瀏覽器不支援定位');
    return;
  }
  locateButton?.classList.add('is-busy');
  map.locate({ setView: true, maxZoom: 16, enableHighAccuracy: true, timeout: 15000 });
}

// 取得目前位置（不移動地圖），給「用我現在的位置新增」用
export function getCurrentPosition() {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('這個瀏覽器不支援定位'));
      return;
    }
    locateWaiters.push({ resolve, reject });
    map.locate({ setView: false, enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });
}

// 最近一次抓到的位置（沒有就回傳 null）
export function getLastKnownPosition() {
  if (!meMarker) return null;
  const p = meMarker.getLatLng();
  return { lat: p.lat, lng: p.lng };
}

function onLocationFound(e) {
  locateButton?.classList.remove('is-busy');
  locateButton = null;
  const icon = L.divIcon({ className: '', html: '<div class="me-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] });
  if (meMarker) {
    meMarker.setLatLng(e.latlng);
  } else {
    meMarker = L.marker(e.latlng, { icon, interactive: false, keyboard: false, zIndexOffset: -100 }).addTo(map);
  }
  locateWaiters.forEach((w) => w.resolve({ lat: e.latlng.lat, lng: e.latlng.lng }));
  locateWaiters = [];
}

function locationErrorText(e) {
  if (e.code === 1) return '沒有定位權限。iPhone 請到「設定 › 隱私權與安全性 › 定位服務」打開 Safari 網站的定位';
  if (e.code === 3) return '定位逾時，請到空曠一點的地方再試一次';
  return '暫時抓不到你的位置，請稍後再試';
}

function onLocationError(e) {
  locateButton?.classList.remove('is-busy');
  locateButton = null;
  const msg = locationErrorText(e);
  if (locateWaiters.length) {
    locateWaiters.forEach((w) => w.reject(new Error(msg)));
    locateWaiters = [];
  } else {
    toast(msg, 5000);
  }
}
