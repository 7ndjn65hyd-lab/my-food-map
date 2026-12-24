// 表單：新增店家、記錄一次造訪、編輯店家
import {
  html, escapeHtml, toast, uid, todayISO, confirmDialog,
  VERDICTS, RATING_TEXT,
} from './ui.js';
import { openPage } from './sheet.js';
import { saveAll, savePlace, deletePlace, getPhotosOfVisit } from './db.js';
import { preparePhoto, UrlBag } from './photos.js';
import { refresh } from './store.js';

const MAX_PHOTOS_PER_VISIT = 20;

// ===== 各種欄位 =====

function textField({ label, value = '', placeholder = '', required = false, maxlength = 60 }) {
  const el = html(`
    <label class="field">
      <span class="field-label">${escapeHtml(label)}${required ? ' <em>必填</em>' : ''}</span>
      <input class="input" type="text" maxlength="${maxlength}" autocomplete="off" enterkeyhint="done">
    </label>`);
  const input = el.querySelector('input');
  input.value = value || '';
  input.placeholder = placeholder;
  return { el, input, get: () => input.value.trim() };
}

function starsField(initial, label = '整體評分') {
  let value = initial || null;
  const el = html(`
    <div class="field">
      <span class="field-label">${escapeHtml(label)}</span>
      <div class="stars-input" role="radiogroup" aria-label="評分">
        ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="star" data-n="${n}" aria-label="${n} 星">★</button>`).join('')}
        <span class="stars-hint"></span>
      </div>
      <div class="field-help">地圖上泡泡的顏色會跟著變：4–5 星橘紅、3 星黃、1–2 星灰。再點一次同一顆星可以取消。</div>
    </div>`);
  const hint = el.querySelector('.stars-hint');
  const render = () => {
    el.querySelectorAll('.star').forEach((b) => b.classList.toggle('is-on', Number(b.dataset.n) <= (value || 0)));
    hint.textContent = value ? RATING_TEXT[value] : '還沒評分';
  };
  el.querySelector('.stars-input').addEventListener('click', (e) => {
    const b = e.target.closest('.star');
    if (!b) return;
    const n = Number(b.dataset.n);
    value = value === n ? null : n;
    render();
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  render();
  return { el, get: () => value };
}

function dateField(value) {
  const el = html(`
    <label class="field">
      <span class="field-label">去的日期</span>
      <input class="input" type="date">
    </label>`);
  const input = el.querySelector('input');
  input.value = value || todayISO();
  return { el, get: () => input.value || todayISO() };
}

function dishesField(dishes) {
  const el = html(`
    <div class="field">
      <span class="field-label">點了什麼</span>
      <div class="dish-list"></div>
      <button type="button" class="btn-add-dish">＋ 再加一道</button>
    </div>`);
  const list = el.querySelector('.dish-list');

  const addRow = (dish = { name: '', verdict: null }, focus = false) => {
    const row = html(`
      <div class="dish-row">
        <div class="dish-top">
          <input class="input dish-name" type="text" maxlength="40" placeholder="例如：紅燒牛肉麵" autocomplete="off" enterkeyhint="done">
          <button type="button" class="dish-remove" aria-label="刪除這一道">✕</button>
        </div>
        <div class="verdict-group" role="radiogroup" aria-label="好不好吃">
          ${Object.entries(VERDICTS).map(([k, v]) => `<button type="button" class="verdict verdict-${k}" data-v="${k}">${v.emoji} ${v.text}</button>`).join('')}
        </div>
      </div>`);
    const input = row.querySelector('.dish-name');
    input.value = dish.name || '';
    row.dataset.verdict = dish.verdict || '';
    const paint = () => row.querySelectorAll('.verdict').forEach((b) => b.classList.toggle('is-on', b.dataset.v === row.dataset.verdict));
    row.querySelector('.verdict-group').addEventListener('click', (e) => {
      const b = e.target.closest('.verdict');
      if (!b) return;
      row.dataset.verdict = row.dataset.verdict === b.dataset.v ? '' : b.dataset.v;
      paint();
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    row.querySelector('.dish-remove').addEventListener('click', () => {
      row.remove();
      if (!list.children.length) addRow();
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    paint();
    list.appendChild(row);
    if (focus) input.focus();
  };

  (dishes && dishes.length ? dishes : [{ name: '', verdict: null }]).forEach((d) => addRow(d));
  el.querySelector('.btn-add-dish').addEventListener('click', () => addRow(undefined, true));

  const get = () => [...list.querySelectorAll('.dish-row')]
    .map((row) => ({ name: row.querySelector('.dish-name').value.trim(), verdict: row.dataset.verdict || null }))
    .filter((d) => d.name);
  return { el, get };
}

function commentField(value) {
  const el = html(`
    <label class="field">
      <span class="field-label">評語</span>
      <textarea class="input textarea" rows="3" maxlength="1000" placeholder="好不好吃？下次要點什麼、不要點什麼？"></textarea>
    </label>`);
  const ta = el.querySelector('textarea');
  ta.value = value || '';
  return { el, get: () => ta.value.trim() };
}

function photosField(existing = []) {
  // existing: [{ id, thumb }]
  const bag = new UrlBag();
  let kept = existing.slice();
  const removedIds = [];
  const added = [];
  let pending = 0;
  let pendingPromise = Promise.resolve();

  const el = html(`
    <div class="field">
      <span class="field-label">照片</span>
      <div class="photo-grid">
        <label class="photo-add">
          <input type="file" accept="image/*" multiple>
          <span class="photo-add-plus">＋</span>
          <span>加照片</span>
        </label>
      </div>
      <div class="photo-status"></div>
    </div>`);
  const grid = el.querySelector('.photo-grid');
  const addBtn = el.querySelector('.photo-add');
  const status = el.querySelector('.photo-status');
  const fileInput = el.querySelector('input[type="file"]');

  const render = () => {
    grid.querySelectorAll('.photo-item').forEach((n) => n.remove());
    const items = [...kept.map((p) => ({ ...p, isNew: false })), ...added.map((p) => ({ ...p, isNew: true }))];
    for (const p of items) {
      const item = html(`
        <div class="photo-item">
          <img alt="照片">
          <button type="button" class="photo-remove" aria-label="移除這張照片">✕</button>
        </div>`);
      item.querySelector('img').src = bag.url(p.thumb);
      item.querySelector('.photo-remove').addEventListener('click', () => {
        if (p.isNew) {
          const i = added.findIndex((a) => a.id === p.id);
          if (i >= 0) added.splice(i, 1);
        } else {
          kept = kept.filter((k) => k.id !== p.id);
          removedIds.push(p.id);
        }
        render();
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      grid.insertBefore(item, addBtn);
    }
    addBtn.hidden = kept.length + added.length >= MAX_PHOTOS_PER_VISIT;
  };

  fileInput.addEventListener('change', () => {
    const files = [...fileInput.files];
    fileInput.value = '';
    const room = MAX_PHOTOS_PER_VISIT - kept.length - added.length;
    if (files.length > room) toast(`每次最多 ${MAX_PHOTOS_PER_VISIT} 張照片，多的先不加`);
    const todo = files.slice(0, Math.max(0, room));
    if (!todo.length) return;
    pending += todo.length;
    pendingPromise = pendingPromise.then(async () => {
      for (const f of todo) {
        status.textContent = `照片處理中…（還有 ${pending} 張）`;
        try {
          added.push(await preparePhoto(f));
          render();
        } catch (err) {
          toast(err.message || '有一張照片處理失敗');
        }
        pending -= 1;
      }
      status.textContent = '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });

  render();
  return {
    el,
    // 等照片都處理完再存
    whenReady: () => pendingPromise,
    isBusy: () => pending > 0,
    get: () => ({ keptIds: kept.map((k) => k.id), added: added.slice(), removedIds: removedIds.slice() }),
    release: () => bag.release(),
  };
}

// ===== 共用：表單頁面外框 =====

function formPage({ title, sections, saveText = '儲存', onSave, extra = null, releaseList = [] }) {
  const body = html('<form class="form" novalidate></form>');
  sections.forEach((s) => body.appendChild(s));
  if (extra) body.appendChild(extra);

  let dirty = false;
  body.addEventListener('input', () => { dirty = true; });
  body.addEventListener('submit', (e) => e.preventDefault());

  const saveBtn = html(`<button type="button" class="btn btn-primary btn-block">${escapeHtml(saveText)}</button>`);
  let saving = false;

  const page = openPage({
    title,
    body,
    footer: saveBtn,
    confirmClose: async () => !dirty || confirmDialog('還沒儲存，確定要離開嗎？', { okText: '離開', cancelText: '繼續編輯' }),
    onClose: () => releaseList.forEach((r) => r()),
  });

  saveBtn.addEventListener('click', async () => {
    if (saving) return;
    saving = true;
    saveBtn.disabled = true;
    saveBtn.textContent = '儲存中…';
    try {
      const ok = await onSave();
      if (ok !== false) {
        dirty = false;
        page.close();
        return;
      }
    } catch (err) {
      console.error(err);
      toast(`儲存失敗：${err.message || err}`, 5000);
    }
    saving = false;
    saveBtn.disabled = false;
    saveBtn.textContent = saveText;
  });

  return page;
}

function sectionTitle(text) {
  return html(`<h3 class="form-section-title">${escapeHtml(text)}</h3>`);
}

function requireName(nameField) {
  if (nameField.get()) return true;
  toast('請輸入店名');
  nameField.input.focus();
  return false;
}

async function waitPhotos(photos) {
  if (photos.isBusy()) toast('等照片處理完就會存好…');
  await photos.whenReady();
}

// ===== 新增店家（含第一次造訪） =====

export function openNewPlaceForm(prefill, { onSaved, onCancel } = {}) {
  const name = textField({ label: '店名', value: prefill.name, placeholder: '例如：阿明牛肉麵', required: true });
  const address = textField({ label: '地址', value: prefill.address, placeholder: '（可以不填）', maxlength: 120 });
  const rating = starsField(null);
  const date = dateField();
  const dishes = dishesField([]);
  const comment = commentField('');
  const photos = photosField([]);

  let saved = false;
  const page = formPage({
    title: '新增店家',
    sections: [
      name.el, address.el, rating.el,
      sectionTitle('這次去'),
      date.el, dishes.el, comment.el, photos.el,
    ],
    releaseList: [photos.release, () => { if (!saved) onCancel?.(); }],
    onSave: async () => {
      if (!requireName(name)) return false;
      await waitPhotos(photos);
      const now = Date.now();
      const place = {
        id: uid(),
        name: name.get(),
        address: address.get(),
        lat: prefill.lat,
        lng: prefill.lng,
        rating: rating.get(),
        source: prefill.source || 'pin',
        osm: prefill.osm || null,
        createdAt: now,
        updatedAt: now,
        schema: 1,
      };
      const { added } = photos.get();
      const visit = {
        id: uid(),
        placeId: place.id,
        date: date.get(),
        dishes: dishes.get(),
        comment: comment.get(),
        photoIds: added.map((p) => p.id),
        createdAt: now,
        updatedAt: now,
      };
      const newPhotos = added.map((p) => ({ ...p, placeId: place.id, visitId: visit.id }));
      await saveAll({ place, visit, newPhotos });
      saved = true;
      await refresh();
      toast(`已新增「${place.name}」`);
      onSaved?.(place);
      return true;
    },
  });
  if (!prefill.name) setTimeout(() => name.input.focus(), 350);
  return page;
}

// ===== 記錄一次造訪（新增或編輯） =====

export async function openVisitForm(place, visit = null, { onSaved } = {}) {
  const isEdit = Boolean(visit);
  let existing = [];
  if (isEdit) {
    const all = await getPhotosOfVisit(visit.id);
    const order = new Map((visit.photoIds || []).map((id, i) => [id, i]));
    existing = all.sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999))
      .map((p) => ({ id: p.id, thumb: p.thumb }));
  }

  const rating = starsField(place.rating, '整體評分（這家店）');
  const date = dateField(visit?.date);
  const dishes = dishesField(visit?.dishes || []);
  const comment = commentField(visit?.comment || '');
  const photos = photosField(existing);

  return formPage({
    title: isEdit ? '編輯這次的紀錄' : `記錄這次：${place.name}`,
    sections: [date.el, dishes.el, comment.el, photos.el, rating.el],
    releaseList: [photos.release],
    onSave: async () => {
      await waitPhotos(photos);
      const now = Date.now();
      const { keptIds, added, removedIds } = photos.get();
      const v = {
        ...(visit || { id: uid(), placeId: place.id, createdAt: now }),
        date: date.get(),
        dishes: dishes.get(),
        comment: comment.get(),
        photoIds: [...keptIds, ...added.map((p) => p.id)],
        updatedAt: now,
      };
      const newRating = rating.get();
      const p = newRating !== (place.rating || null) ? { ...place, rating: newRating, updatedAt: now } : null;
      const newPhotos = added.map((ph) => ({ ...ph, placeId: place.id, visitId: v.id }));
      await saveAll({ place: p, visit: v, newPhotos, removedPhotoIds: removedIds });
      await refresh();
      toast(isEdit ? '已更新這次的紀錄' : '已記錄這次');
      onSaved?.();
      return true;
    },
  });
}

// ===== 編輯店家 =====

export function openEditPlaceForm(place, { onSaved, onDeleted, onMove } = {}) {
  const name = textField({ label: '店名', value: place.name, required: true });
  const address = textField({ label: '地址', value: place.address, placeholder: '（可以不填）', maxlength: 120 });
  const rating = starsField(place.rating);

  const extra = html(`
    <div class="form-extra">
      <button type="button" class="btn btn-ghost btn-block" data-act="move">📍 調整地圖上的位置</button>
      <button type="button" class="btn btn-danger-ghost btn-block" data-act="delete">刪除這間店</button>
    </div>`);

  const page = formPage({
    title: '編輯店家',
    sections: [name.el, address.el, rating.el],
    extra,
    onSave: async () => {
      if (!requireName(name)) return false;
      const updated = { ...place, name: name.get(), address: address.get(), rating: rating.get(), updatedAt: Date.now() };
      await savePlace(updated);
      await refresh();
      toast('已更新店家');
      onSaved?.(updated);
      return true;
    },
  });

  extra.querySelector('[data-act="move"]').addEventListener('click', () => {
    page.close();
    onMove?.(place);
  });
  extra.querySelector('[data-act="delete"]').addEventListener('click', async () => {
    const ok = await confirmDialog(`確定要刪除「${place.name}」嗎？\n這間店所有的紀錄和照片都會一起刪掉，不能復原。`, { okText: '刪除', danger: true });
    if (!ok) return;
    await deletePlace(place.id);
    page.close();
    await refresh();
    toast(`已刪除「${place.name}」`);
    onDeleted?.();
  });

  return page;
}
