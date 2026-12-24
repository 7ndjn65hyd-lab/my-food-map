// 新增店家的三種方式：搜尋、長按地圖放點、用我現在的位置
// 選好位置後，地圖上會出現可以拖動的圖釘和確認卡片，確認後再填表單。
import { html, escapeHtml, toast } from './ui.js';
import { openPage, closeSheet } from './sheet.js';
import { searchPlaces, reverseGeocode } from './geo.js';
import { getMap, showTempPin, clearTempPin, getTempPinLatLng, getCurrentPosition } from './map.js';
import { openNewPlaceForm } from './forms.js';
import { savePlace } from './db.js';
import { refresh } from './store.js';

let card = null;

function view() {
  return document.getElementById('view-map');
}

function endPlacing() {
  clearTempPin();
  card?.remove();
  card = null;
  view().classList.remove('is-placing');
}

export function isPlacing() {
  return card !== null;
}

// 顯示圖釘＋確認卡片
function showPlacement({ lat, lng, title, address, hint, okText, onOk, lookupAddress }) {
  endPlacing();
  closeSheet();
  view().classList.add('is-placing');

  card = html(`
    <div class="place-confirm" role="dialog">
      <div class="pc-title"></div>
      <div class="pc-address"></div>
      <div class="pc-hint"></div>
      <div class="pc-buttons">
        <button type="button" class="btn btn-ghost" data-act="cancel">取消</button>
        <button type="button" class="btn btn-primary" data-act="ok"></button>
      </div>
    </div>`);
  card.querySelector('.pc-title').textContent = title;
  card.querySelector('.pc-hint').textContent = hint;
  card.querySelector('[data-act="ok"]').textContent = okText;
  const addrEl = card.querySelector('.pc-address');
  const state = { address: address || '', name: '' };
  addrEl.textContent = state.address;

  let lookupId = 0;
  const lookup = async (la, ln) => {
    if (!lookupAddress) return;
    const my = ++lookupId;
    addrEl.textContent = '查詢地址中…';
    try {
      const r = await reverseGeocode(la, ln);
      if (my !== lookupId) return;
      state.address = r?.address || '';
      if (r?.isFood && r.name) state.name = r.name;
      addrEl.textContent = state.address || '（查不到地址，沒關係）';
    } catch (_) {
      if (my === lookupId) addrEl.textContent = '（沒有網路，查不到地址，沒關係）';
    }
  };

  showTempPin(lat, lng, (la, ln) => {
    state.moved = true;
    lookup(la, ln);
  });
  if (!address) lookup(lat, lng);

  card.querySelector('[data-act="cancel"]').addEventListener('click', endPlacing);
  card.querySelector('[data-act="ok"]').addEventListener('click', () => {
    const p = getTempPinLatLng();
    onOk({ lat: p.lat, lng: p.lng, address: state.address, foundName: state.name, moved: Boolean(state.moved) });
  });

  view().appendChild(card);
  const map = getMap();
  map.setView([lat, lng], Math.max(map.getZoom(), 17), { animate: true });
}

// 新增：選好位置 → 確認 → 填表單
export function startPlacing({ lat, lng, name = '', address = '', source = 'pin', osm = null }) {
  showPlacement({
    lat,
    lng,
    title: name || '新的地點',
    address,
    hint: '位置不對的話，可以按住圖釘拖到正確的地方',
    okText: '在這裡新增',
    lookupAddress: !address,
    onOk: (r) => {
      const formName = name || r.foundName || '';
      card.hidden = true;
      openNewPlaceForm(
        { lat: r.lat, lng: r.lng, name: formName, address: r.address, source, osm: r.moved ? null : osm },
        {
          onSaved: (place) => {
            endPlacing();
            document.dispatchEvent(new CustomEvent('open-place', { detail: place.id }));
          },
          onCancel: () => {
            if (card) card.hidden = false;
          },
        }
      );
    },
  });
}

// 移動已經存在的店家
export function startMoving(place, { onDone } = {}) {
  showPlacement({
    lat: place.lat,
    lng: place.lng,
    title: `移動「${place.name}」`,
    address: place.address,
    hint: '按住圖釘拖到正確的位置，再按「儲存位置」',
    okText: '儲存位置',
    lookupAddress: false,
    onOk: async (r) => {
      await savePlace({ ...place, lat: r.lat, lng: r.lng, updatedAt: Date.now() });
      endPlacing();
      await refresh();
      toast('已更新位置');
      onDone?.();
    },
  });
}

export async function startPlacingAtMyLocation() {
  toast('正在找你的位置…');
  try {
    const pos = await getCurrentPosition();
    startPlacing({ lat: pos.lat, lng: pos.lng, source: 'gps' });
  } catch (err) {
    toast(err.message, 5000);
  }
}

// ===== 新增店家：搜尋頁 =====

export function openAddPage() {
  const body = html(`
    <div class="add-page">
      <form class="search-form" role="search">
        <input class="input" type="search" placeholder="輸入店名或地址" enterkeyhint="search" autocomplete="off">
        <button type="submit" class="btn btn-primary">搜尋</button>
      </form>
      <div class="search-results"></div>
      <div class="add-alt">
        <div class="add-alt-title">搜不到？換個方法</div>
        <button type="button" class="alt-btn" data-act="gps">
          <span class="alt-icon">📍</span>
          <span><b>用我現在的位置</b><small>人在店裡的時候最方便</small></span>
        </button>
        <button type="button" class="alt-btn" data-act="pin">
          <span class="alt-icon">👆</span>
          <span><b>在地圖上長按放點</b><small>在地圖上按住不放一秒（電腦：按滑鼠右鍵）</small></span>
        </button>
      </div>
    </div>`);
  const form = body.querySelector('.search-form');
  const input = form.querySelector('input');
  const results = body.querySelector('.search-results');

  const page = openPage({ title: '新增店家', body });
  setTimeout(() => input.focus(), 350);

  let searching = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q || searching) return;
    searching = true;
    input.blur();
    results.innerHTML = '<p class="search-msg">搜尋中…</p>';
    try {
      const list = await searchPlaces(q, getMap().getBounds());
      if (!list.length) {
        results.innerHTML = `<p class="search-msg">找不到「${escapeHtml(q)}」。<br>OpenStreetMap 沒有收錄很多小店，可以試試輸入<b>地址</b>，或用下面的方法。</p>`;
      } else {
        results.replaceChildren(...list.map((r) => {
          const item = html(`
            <button type="button" class="result">
              <span class="result-icon">${r.isFood ? '🍽️' : '📍'}</span>
              <span class="result-text">
                <span class="result-name"></span>
                <span class="result-addr"></span>
              </span>
            </button>`);
          item.querySelector('.result-name').textContent = r.name;
          item.querySelector('.result-addr').textContent = r.address;
          item.addEventListener('click', () => {
            page.close();
            startPlacing({
              lat: r.lat,
              lng: r.lng,
              name: r.rawName,
              address: r.address,
              source: 'search',
              osm: r.osm,
            });
          });
          return item;
        }));
      }
    } catch (err) {
      results.innerHTML = navigator.onLine
        ? `<p class="search-msg">搜尋失敗，請稍後再試。（${escapeHtml(err.message)}）</p>`
        : '<p class="search-msg">搜尋需要網路連線。沒有網路的話，可以用下面的方法放點。</p>';
    }
    searching = false;
  });

  body.querySelector('[data-act="gps"]').addEventListener('click', () => {
    page.close();
    startPlacingAtMyLocation();
  });
  body.querySelector('[data-act="pin"]').addEventListener('click', () => {
    page.close();
    toast('在地圖上你要的位置，按住不放約一秒', 4000);
  });
}
