// 新增店家的三種方式：搜尋、長按地圖放點、用我現在的位置
// 選好位置後，地圖上會出現可以拖動的圖釘和確認卡片，確認後再填表單。
import { html, escapeHtml, toast, ratingLevel, firstChar } from './ui.js';
import { openPage, closeSheet } from './sheet.js';
import {
  searchPlaces, suggestPlaces, rankResults, formatDistance, distanceMeters, reverseGeocode,
  getSearchLang, setSearchLang, SEARCH_LANGS,
} from './geo.js';
import { getMap, showTempPin, clearTempPin, getTempPinLatLng, getCurrentPosition, getLastKnownPosition } from './map.js';
import { openNewPlaceForm } from './forms.js';
import { savePlace } from './db.js';
import { refresh, getPlaces } from './store.js';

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
// 邊打字邊跳出建議（Photon），按「搜尋」再加上完整搜尋（Nominatim）。
// 吃的排前面，同一類由近到遠；你地圖上已經有的店會先列出來。

const SUGGEST_DELAY_MS = 300;
const BOPOMOFO = /[\u3100-\u312F\u31A0-\u31BF\u02C7\u02CA\u02CB\u02D9]/; // 注音符號（還在選字）

function mapCenter() {
  const c = getMap().getCenter();
  return { lat: c.lat, lng: c.lng, isMe: false };
}

export function openAddPage() {
  const body = html(`
    <div class="add-page">
      <form class="search-form" role="search">
        <input class="input" type="search" placeholder="輸入店名或地址，打一半也可以" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false">
        <button type="submit" class="btn btn-primary">搜尋</button>
      </form>
      <div class="search-options">
        <div class="near-hint"></div>
        <div class="lang-switch" role="radiogroup" aria-label="搜尋結果的語言">
          <span class="lang-label">語言</span>
          ${Object.entries(SEARCH_LANGS).map(([k, v]) => `<button type="button" class="lang-btn" data-lang="${k}">${v}</button>`).join('')}
        </div>
      </div>
      <div class="mine-results"></div>
      <div class="search-results"></div>
      <div class="search-status"></div>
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
  const nearHint = body.querySelector('.near-hint');
  const mineBox = body.querySelector('.mine-results');
  const results = body.querySelector('.search-results');
  const status = body.querySelector('.search-status');

  const page = openPage({ title: '新增店家', body });
  setTimeout(() => input.focus(), 350);

  // 「附近」的中心：已經有定位就直接用；沒有的話先用地圖中心，同時去抓你的位置
  const known = getLastKnownPosition();
  let center = known ? { ...known, isMe: true } : mapCenter();
  let locating = !known;
  let lastQuery = '';
  let requestId = 0;
  let timer = null;

  const showCenterHint = () => {
    if (locating) {
      nearHint.innerHTML = '<span class="near-dot">⏳</span>正在找你的位置…';
      return;
    }
    if (center.isMe) {
      nearHint.innerHTML = '<span class="near-dot">📍</span>以你的位置為中心，近的排前面';
      return;
    }
    nearHint.innerHTML = '<span class="near-dot">🗺️</span>以地圖中心為準 · <button type="button" class="link-btn" data-act="use-me">改用我的位置</button>';
    nearHint.querySelector('[data-act="use-me"]').addEventListener('click', () => locate({ manual: true }));
  };

  const rerun = () => {
    const q = input.value.trim();
    if (q && !BOPOMOFO.test(q)) runSuggest(q, { force: true });
  };

  async function locate({ manual = false } = {}) {
    locating = true;
    showCenterHint();
    try {
      const p = await getCurrentPosition();
      center = { ...p, isMe: true };
    } catch (err) {
      if (manual) toast(err.message, 5000);
    }
    locating = false;
    showCenterHint();
    rerun();
  }

  showCenterHint();
  if (!known) locate();

  // ----- 搜尋結果的語言 -----
  const langBox = body.querySelector('.lang-switch');
  const paintLang = () => langBox.querySelectorAll('.lang-btn')
    .forEach((b) => b.classList.toggle('is-on', b.dataset.lang === getSearchLang()));
  langBox.addEventListener('click', (e) => {
    const b = e.target.closest('.lang-btn');
    if (!b || b.dataset.lang === getSearchLang()) return;
    setSearchLang(b.dataset.lang);
    paintLang();
    rerun();
  });
  paintLang();

  // ----- 你地圖上已經有的店 -----
  const showMine = (q) => {
    const key = q.toLowerCase();
    const mine = key ? getPlaces().filter((p) => p.name.toLowerCase().includes(key)).slice(0, 5) : [];
    if (!mine.length) {
      mineBox.replaceChildren();
      return;
    }
    mineBox.replaceChildren(html('<div class="results-title">你地圖上已經有</div>'), ...mine.map((p) => {
      const item = html(`
        <button type="button" class="result result-mine">
          <span class="mini-bubble level-${ratingLevel(p.rating)}">${escapeHtml(firstChar(p.name))}</span>
          <span class="result-text">
            <span class="result-name"></span>
            <span class="result-addr"></span>
          </span>
          <span class="result-dist"></span>
        </button>`);
      item.querySelector('.result-name').textContent = p.name;
      item.querySelector('.result-addr').textContent = p.address || '';
      item.querySelector('.result-dist').textContent = center ? formatDistance(distanceMeters(center, p)) : '';
      item.addEventListener('click', () => {
        page.close();
        document.dispatchEvent(new CustomEvent('open-place', { detail: p.id }));
      });
      return item;
    }));
  };

  // ----- 顯示搜尋結果 -----
  const showResults = (list) => {
    if (!list.length) {
      results.replaceChildren();
      return;
    }
    results.replaceChildren(html('<div class="results-title">搜尋結果</div>'), ...list.map((r) => {
      const item = html(`
        <button type="button" class="result">
          <span class="result-icon">${r.isFood ? '🍽️' : '📍'}</span>
          <span class="result-text">
            <span class="result-name"></span>
            <span class="result-addr"></span>
          </span>
          <span class="result-dist"></span>
        </button>`);
      item.querySelector('.result-name').textContent = r.name;
      item.querySelector('.result-addr').textContent = r.address;
      item.querySelector('.result-dist').textContent = formatDistance(r.distance);
      item.addEventListener('click', () => {
        page.close();
        startPlacing({ lat: r.lat, lng: r.lng, name: r.rawName, address: r.address, source: 'search', osm: r.osm });
      });
      return item;
    }));
  };

  let current = []; // 目前顯示的結果（建議＋完整搜尋合併）

  // ----- 邊打字邊建議 -----
  async function runSuggest(q, { force = false } = {}) {
    if (!force && q === lastQuery) return;
    lastQuery = q;
    const my = ++requestId;
    status.textContent = '找找看…';
    try {
      const where = center;
      const list = await suggestPlaces(q, where);
      if (my !== requestId) return;
      current = rankResults(list, where).slice(0, 12);
      showResults(current);
      status.innerHTML = current.length ? '' : '還沒找到，可以按「<b>搜尋</b>」找更多，或用下面的方法。';
    } catch (err) {
      if (err.name === 'AbortError' || my !== requestId) return;
      status.innerHTML = '自動建議暫時連不上，請按「<b>搜尋</b>」。';
    }
  }

  const onType = () => {
    const q = input.value.trim();
    showMine(q);
    clearTimeout(timer);
    if (!q) {
      requestId += 1;
      lastQuery = '';
      current = [];
      showResults([]);
      status.textContent = '';
      return;
    }
    if (BOPOMOFO.test(q)) return; // 注音還沒選字，先不要搜
    timer = setTimeout(() => runSuggest(q), SUGGEST_DELAY_MS);
  };
  let composing = false;
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; onType(); });
  input.addEventListener('input', (e) => {
    if (composing || e.isComposing) return;
    onType();
  });

  // ----- 按「搜尋」：建議＋完整搜尋一起找 -----
  let searching = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q || searching) return;
    searching = true;
    clearTimeout(timer);
    input.blur();
    showMine(q);
    const my = ++requestId;
    lastQuery = q;
    status.textContent = '搜尋中…';
    const where = center;
    const [a, b] = await Promise.allSettled([suggestPlaces(q, where), searchPlaces(q, where)]);
    searching = false;
    if (my !== requestId) return;
    const list = [...(a.status === 'fulfilled' ? a.value : []), ...(b.status === 'fulfilled' ? b.value : [])];
    current = rankResults(list, where).slice(0, 15);
    showResults(current);
    if (current.length) {
      status.textContent = '';
    } else if (a.status === 'rejected' && b.status === 'rejected') {
      status.innerHTML = navigator.onLine
        ? '搜尋服務暫時連不上，請稍後再試，或用下面的方法放點。'
        : '搜尋需要網路連線。沒有網路的話，可以用下面的方法放點。';
    } else {
      status.innerHTML = `找不到「${escapeHtml(q)}」。<br>OpenStreetMap 沒有收錄很多小店，可以試試輸入<b>地址</b>，或用下面的方法。`;
    }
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
