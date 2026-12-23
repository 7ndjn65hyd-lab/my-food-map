// 我的美食地圖：程式進入點
import { APP_VERSION } from './config.js';
import { createMap, locateMe } from './map.js';
import { toast } from './ui.js';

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
  document.getElementById('btn-add').addEventListener('click', () => toast('「新增店家」在第 2 步會做好'));
  document.getElementById('btn-search').addEventListener('click', () => toast('「搜尋我的店」在第 4 步會做好'));
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const register = () => navigator.serviceWorker.register('sw.js')
    .catch((err) => console.warn('Service worker 註冊失敗', err));
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register);
}

function main() {
  document.getElementById('app-version').textContent = `版本 ${APP_VERSION}`;
  createMap('map');
  document.getElementById('empty-card').hidden = false;
  initTabs();
  initButtons();
  registerServiceWorker();
}

main();
