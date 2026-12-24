// 小工具：提示訊息、確認視窗、日期、編號、文字跳脫

let toastTimer = null;

export function toast(message, ms = 2600) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('is-show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-show'), ms);
}

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 用 HTML 字串建立元素
export function html(markup) {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstElementChild;
}

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// 今天的日期（手機當地時間），格式 YYYY-MM-DD
export function todayISO() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

// 2026-12-18 → 2026/12/18（五）
export function formatDate(iso, { weekday = true } = {}) {
  if (!iso) return '沒有日期';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const text = `${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
  if (!weekday) return text;
  const w = new Date(y, m - 1, d).getDay();
  return `${text}（${WEEKDAYS[w]}）`;
}

// ----- 評分與每道菜的標記 -----

export const VERDICTS = {
  good: { emoji: '😋', text: '好吃' },
  ok: { emoji: '😐', text: '普通' },
  bad: { emoji: '👎', text: '不推' },
};

export const RATING_TEXT = { 1: '很雷', 2: '不太行', 3: '普通', 4: '好吃', 5: '超好吃！' };

// 評分 → 泡泡顏色等級
export function ratingLevel(rating) {
  if (!rating) return 'none';
  if (rating >= 4) return 'good';
  if (rating === 3) return 'ok';
  return 'bad';
}

export function starsText(rating) {
  const r = rating || 0;
  return '★'.repeat(r) + '☆'.repeat(5 - r);
}

// 店名第一個字（泡泡裡顯示）
export function firstChar(name) {
  const ch = Array.from(String(name || '').trim())[0];
  return ch ? ch.toUpperCase() : '？';
}

// ----- 確認視窗 -----

export function confirmDialog(message, { okText = '確定', cancelText = '取消', danger = false } = {}) {
  return new Promise((resolve) => {
    const el = html(`
      <div class="dialog-backdrop">
        <div class="dialog" role="alertdialog" aria-modal="true">
          <div class="dialog-message"></div>
          <div class="dialog-buttons">
            <button type="button" class="btn btn-ghost" data-act="cancel"></button>
            <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok"></button>
          </div>
        </div>
      </div>`);
    el.querySelector('.dialog-message').textContent = message;
    el.querySelector('[data-act="cancel"]').textContent = cancelText;
    el.querySelector('[data-act="ok"]').textContent = okText;
    const close = (result) => {
      el.remove();
      resolve(result);
    };
    el.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'ok') close(true);
      else if (act === 'cancel' || e.target === el) close(false);
    });
    document.body.appendChild(el);
  });
}
