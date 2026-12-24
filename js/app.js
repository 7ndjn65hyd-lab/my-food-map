// 我的美食地圖：程式進入點
import { APP_VERSION } from './config.js';
import { createMap, getMap, locateMe, renderPlaces, fitToPlaces, hasSavedView, onLongPress } from './map.js';
import { toast } from './ui.js';
import { refresh } from './store.js';
import { openPlaceDetail } from './detail.js';
import { openAddPage, startPlacing, isPlacing } from './add.js';
import { closeSheet } from './sheet.js';

function initTabs() {
  const comingSoon = {
    list: '「清單」在第 4 步會做好',
    share: '「分享圖片」在第 5 步會做好',
    backup: '「備份」在第 6 步會做好',
  };
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const name = tab.dataset.tab;
      if (name === 'map') return;
      toast(comingSoon[name]);
    });
  });
}

function initButtons() {
  document.getElementById('btn-locate').addEventListener('click', (e) => locateMe(e.currentTarget));
  document.getElementById('btn-add').addEventListener('click', openAddPage);
  document.getElementById('btn-search').addEventListener('click', () => toast('「搜尋我的店」在第 4 步會做好'));
}

function initMapEvents() {
  const map = getMap();
  // 長按地圖（電腦：右鍵）→ 在那裡新增店家
  onLongPress((lat, lng) => startPlacing({ lat, lng, source: 'pin' }));
  // 點地圖空白處 → 關掉店家卡片
  map.on('click', () => {
    if (!isPlacing()) closeSheet();
  });
}

function onPlacesChanged(places) {
  renderPlaces(places, (id) => openPlaceDetail(id));
  document.getElementById('empty-card').hidden = places.length > 0;
  document.getElementById('legend').hidden = places.length === 0;
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const register = () => navigator.serviceWorker.register('sw.js')
    .catch((err) => console.warn('Service worker 註冊失敗', err));
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register);
}

async function main() {
  document.getElementById('app-version').textContent = `版本 ${APP_VERSION}`;
  createMap('map');
  initTabs();
  initButtons();
  initMapEvents();

  document.addEventListener('places-changed', (e) => onPlacesChanged(e.detail));
  document.addEventListener('open-place', (e) => openPlaceDetail(e.detail));

  try {
    const places = await refresh();
    if (!hasSavedView() && places.length) fitToPlaces(places);
  } catch (err) {
    console.error(err);
    toast('讀取資料失敗：' + (err.message || err), 6000);
  }

  registerServiceWorker();
}

main();
