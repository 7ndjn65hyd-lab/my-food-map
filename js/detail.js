// 店家詳細內容：點地圖上的泡泡後，從下方滑上來的卡片
import {
  html, escapeHtml, toast, formatDate, confirmDialog,
  VERDICTS, RATING_TEXT, starsText,
} from './ui.js';
import { openSheet } from './sheet.js';
import { getPlace, getVisitsOfPlace, getPhotosOfPlace, deleteVisit } from './db.js';
import { UrlBag } from './photos.js';
import { openViewer } from './viewer.js';
import { openVisitForm, openEditPlaceForm } from './forms.js';
import { setSelected, focusOn } from './map.js';
import { startMoving } from './add.js';
import { refresh } from './store.js';

function visitSummary(v) {
  const parts = [];
  if (v.dishes?.length) parts.push(`點了 ${v.dishes.length} 樣`);
  if (v.photoIds?.length) parts.push(`${v.photoIds.length} 張照片`);
  return parts.join(' · ') || '沒有寫內容';
}

function visitCard(v, i, photosById, bag) {
  const isLatest = i === 0;
  const dishes = (v.dishes || []).map((d) => {
    const vd = d.verdict && VERDICTS[d.verdict];
    return `<li><span class="dish-view-name">${escapeHtml(d.name)}</span>`
      + (vd ? `<span class="tag tag-${d.verdict}">${vd.emoji} ${vd.text}</span>` : '')
      + '</li>';
  }).join('');
  const photoIds = (v.photoIds || []).filter((id) => photosById.has(id));
  const photos = photoIds.map((id, n) => `<button type="button" class="thumb" data-photo-index="${n}"><img alt="照片" src="${bag.url(photosById.get(id).thumb)}"></button>`).join('');
  const empty = !dishes && !v.comment && !photos;

  const el = html(`
    <article class="visit${isLatest ? ' is-open' : ''}">
      <button type="button" class="visit-head">
        <span class="visit-date">${escapeHtml(formatDate(v.date))}</span>
        ${isLatest ? '<span class="visit-badge">最近一次</span>' : ''}
        <span class="visit-summary">${escapeHtml(visitSummary(v))}</span>
        <span class="visit-chev" aria-hidden="true">›</span>
      </button>
      <div class="visit-body">
        ${dishes ? `<ul class="dish-view">${dishes}</ul>` : ''}
        ${v.comment ? `<p class="visit-comment">${escapeHtml(v.comment)}</p>` : ''}
        ${photos ? `<div class="visit-photos">${photos}</div>` : ''}
        ${empty ? '<p class="visit-empty">這次沒有寫內容，可以按「編輯這次」補上。</p>' : ''}
        <div class="visit-actions">
          <button type="button" class="link-btn" data-act="edit-visit">編輯這次</button>
          <button type="button" class="link-btn link-danger" data-act="delete-visit">刪除這次</button>
        </div>
      </div>
    </article>`);
  el.querySelector('.visit-head').addEventListener('click', () => el.classList.toggle('is-open'));
  el.querySelectorAll('.thumb').forEach((b) => b.addEventListener('click', () => {
    openViewer(photoIds.map((id) => photosById.get(id).blob), Number(b.dataset.photoIndex));
  }));
  return el;
}

export async function openPlaceDetail(placeId, { focus = true } = {}) {
  const place = await getPlace(placeId);
  if (!place) {
    toast('找不到這間店，可能已經刪除了');
    return;
  }
  const [visits, photos] = await Promise.all([getVisitsOfPlace(placeId), getPhotosOfPlace(placeId)]);
  const photosById = new Map(photos.map((p) => [p.id, p]));
  const bag = new UrlBag();

  const ratingLine = place.rating
    ? `<span class="detail-stars">${starsText(place.rating)}</span><span class="detail-rating-text">${escapeHtml(RATING_TEXT[place.rating])}</span>`
    : '<span class="detail-rating-text">還沒評分</span>';

  const body = html(`
    <div class="detail">
      <h2 class="detail-name">${escapeHtml(place.name)}</h2>
      <div class="detail-rating">${ratingLine}<span class="detail-count">· 去過 ${visits.length} 次</span></div>
      ${place.address ? `<div class="detail-address">${escapeHtml(place.address)}</div>` : ''}
      <div class="visit-list"></div>
      <div class="detail-buttons">
        <button type="button" class="btn btn-primary" data-act="add-visit">＋ 記錄這次</button>
        <button type="button" class="btn btn-ghost" data-act="edit-place">編輯店家</button>
      </div>
    </div>`);
  const list = body.querySelector('.visit-list');
  if (!visits.length) {
    list.appendChild(html('<p class="visit-empty">還沒有任何紀錄，按「＋ 記錄這次」新增。</p>'));
  }
  visits.forEach((v, i) => {
    const card = visitCard(v, i, photosById, bag);
    card.querySelector('[data-act="edit-visit"]').addEventListener('click', () => {
      openVisitForm(place, v, { onSaved: reopen });
    });
    card.querySelector('[data-act="delete-visit"]').addEventListener('click', async () => {
      const ok = await confirmDialog(`確定要刪除 ${formatDate(v.date)} 這次的紀錄嗎？\n這次的照片也會一起刪掉。`, { okText: '刪除', danger: true });
      if (!ok) return;
      await deleteVisit(v.id);
      await refresh();
      toast('已刪除這次的紀錄');
      reopen();
    });
    list.appendChild(card);
  });

  function reopen() {
    openPlaceDetail(placeId, { focus: false });
  }

  body.querySelector('[data-act="add-visit"]').addEventListener('click', () => {
    openVisitForm(place, null, { onSaved: reopen });
  });
  body.querySelector('[data-act="edit-place"]').addEventListener('click', () => {
    openEditPlaceForm(place, {
      onSaved: reopen,
      onDeleted: () => sheet.close(),
      onMove: (p) => {
        sheet.close();
        startMoving(p, { onDone: () => openPlaceDetail(p.id) });
      },
    });
  });

  const sheet = openSheet({
    body,
    reuse: !focus, // 重新整理內容時，不要讓卡片關掉再打開
    onClose: () => {
      bag.release();
      setSelected(null);
    },
  });
  setSelected(placeId);
  if (focus) {
    requestAnimationFrame(() => focusOn(place.lat, place.lng, { coveredBottom: sheet.el.offsetHeight }));
  }
  return sheet;
}
