// 看大圖：左右滑動或點箭頭換下一張
import { html } from './ui.js';
import { UrlBag } from './photos.js';

export function openViewer(blobs, startIndex = 0) {
  if (!blobs.length) return;
  const bag = new UrlBag();
  const urls = blobs.map((b) => bag.url(b));
  let index = Math.min(Math.max(0, startIndex), urls.length - 1);

  const el = html(`
    <div class="viewer" role="dialog" aria-modal="true">
      <img class="viewer-img" alt="照片">
      <button type="button" class="viewer-close" aria-label="關閉">✕</button>
      <button type="button" class="viewer-prev" aria-label="上一張">‹</button>
      <button type="button" class="viewer-next" aria-label="下一張">›</button>
      <div class="viewer-count"></div>
    </div>`);
  const img = el.querySelector('.viewer-img');
  const count = el.querySelector('.viewer-count');
  const prev = el.querySelector('.viewer-prev');
  const next = el.querySelector('.viewer-next');

  const show = () => {
    img.src = urls[index];
    count.textContent = urls.length > 1 ? `${index + 1} / ${urls.length}` : '';
    prev.hidden = index === 0;
    next.hidden = index === urls.length - 1;
  };
  const go = (d) => {
    const n = index + d;
    if (n >= 0 && n < urls.length) {
      index = n;
      show();
    }
  };
  const close = () => {
    el.remove();
    bag.release();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') go(-1);
    if (e.key === 'ArrowRight') go(1);
  };

  el.querySelector('.viewer-close').addEventListener('click', close);
  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  el.addEventListener('click', (e) => {
    if (e.target === el) close();
  });

  let startX = null;
  el.addEventListener('touchstart', (e) => {
    startX = e.touches.length === 1 ? e.touches[0].clientX : null;
  }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (startX === null) return;
    const dx = e.changedTouches[0].clientX - startX;
    if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
    startX = null;
  });
  document.addEventListener('keydown', onKey);

  show();
  document.body.appendChild(el);
}
