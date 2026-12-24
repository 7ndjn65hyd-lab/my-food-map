// 畫面容器：
//   openPage()  從下方滑上來的全螢幕頁面（表單、搜尋）
//   openSheet() 從下方滑上來的半張卡片（店家詳細內容），上面還看得到地圖
import { html } from './ui.js';

const pageStack = [];

export function openPage({ title, body, footer = null, onClose = null, confirmClose = null }) {
  const el = html(`
    <section class="page" role="dialog" aria-modal="true">
      <header class="page-header">
        <button type="button" class="page-close" aria-label="關閉">✕</button>
        <h2 class="page-title"></h2>
        <span class="page-header-spacer"></span>
      </header>
      <div class="page-body"></div>
    </section>`);
  el.querySelector('.page-title').textContent = title;
  el.querySelector('.page-body').appendChild(body);
  if (footer) {
    const f = document.createElement('footer');
    f.className = 'page-footer';
    f.appendChild(footer);
    el.appendChild(f);
  }

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    const i = pageStack.indexOf(handle);
    if (i >= 0) pageStack.splice(i, 1);
    el.classList.remove('is-open');
    setTimeout(() => el.remove(), 250);
    onClose?.();
  };
  const handle = { el, close };
  // confirmClose：關閉前先問（例如「還沒儲存，確定離開？」），回傳 false 就不關
  el.querySelector('.page-close').addEventListener('click', async () => {
    if (confirmClose && !(await confirmClose())) return;
    close();
  });

  document.getElementById('app').appendChild(el);
  pageStack.push(handle);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-open')));
  return handle;
}

let currentSheet = null;

export function openSheet({ body, onClose = null, reuse = false }) {
  // reuse：已經有卡片開著時，直接換內容（不跑關閉／打開動畫）
  if (reuse && currentSheet) {
    const h = currentSheet;
    const prevOnClose = h.onClose;
    h.onClose = onClose;
    prevOnClose?.();
    const b = h.el.querySelector('.sheet-body');
    const scroll = b.scrollTop;
    b.replaceChildren(body);
    b.scrollTop = scroll;
    return h;
  }
  closeSheet();
  const el = html(`
    <section class="sheet" role="dialog">
      <div class="sheet-grab" aria-hidden="true"></div>
      <button type="button" class="sheet-close" aria-label="關閉">✕</button>
      <div class="sheet-body"></div>
    </section>`);
  el.querySelector('.sheet-body').appendChild(body);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    if (currentSheet === handle) currentSheet = null;
    el.classList.remove('is-open');
    setTimeout(() => el.remove(), 250);
    handle.onClose?.();
  };
  const handle = { el, close, onClose };
  el.querySelector('.sheet-close').addEventListener('click', close);
  addSwipeDown(el, close);

  document.getElementById('view-map').appendChild(el);
  currentSheet = handle;
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-open')));
  return handle;
}

export function closeSheet() {
  currentSheet?.close();
}

export function hasOpenSheet() {
  return currentSheet !== null;
}

// 在卡片頂端往下滑可以關掉
function addSwipeDown(el, close) {
  let startY = null;
  let dy = 0;
  const body = () => el.querySelector('.sheet-body');
  el.addEventListener('touchstart', (e) => {
    const atTop = body().scrollTop <= 0;
    const onGrab = e.target.closest('.sheet-grab');
    startY = atTop || onGrab ? e.touches[0].clientY : null;
    dy = 0;
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (startY === null) return;
    dy = e.touches[0].clientY - startY;
    if (dy > 0) {
      el.style.transition = 'none';
      el.style.transform = `translateY(${dy}px)`;
    }
  }, { passive: true });
  el.addEventListener('touchend', () => {
    if (startY === null) return;
    el.style.transition = '';
    el.style.transform = '';
    if (dy > 90) close();
    startY = null;
  });
}
