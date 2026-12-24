// 照片：存檔前先壓縮，另外做一張小縮圖給清單和卡片用
import { uid } from './ui.js';

const FULL_MAX = 1600;   // 大圖：長邊最多 1600 像素
const FULL_QUALITY = 0.82;
const THUMB_MAX = 360;   // 縮圖：長邊最多 360 像素
const THUMB_QUALITY = 0.72;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('這張照片讀不出來'));
    };
    img.src = url;
  });
}

function resizeToBlob(img, maxSide, quality) {
  const w0 = img.naturalWidth;
  const h0 = img.naturalHeight;
  const scale = Math.min(1, maxSide / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale));
  const h = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // 透明背景的圖轉成 JPEG 時用白底
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      canvas.width = 0; // 釋放記憶體（iPhone 上很重要）
      canvas.height = 0;
      if (blob) resolve({ blob, width: w, height: h });
      else reject(new Error('照片壓縮失敗'));
    }, 'image/jpeg', quality);
  });
}

// 把手機選的照片變成要存的資料（還沒寫進資料庫）
export async function preparePhoto(file) {
  const img = await loadImage(file);
  const full = await resizeToBlob(img, FULL_MAX, FULL_QUALITY);
  const thumb = await resizeToBlob(img, THUMB_MAX, THUMB_QUALITY);
  return {
    id: uid(),
    blob: full.blob,
    thumb: thumb.blob,
    width: full.width,
    height: full.height,
    createdAt: Date.now(),
  };
}

// 管理畫面上顯示照片用的暫時網址，用完要釋放
export class UrlBag {
  constructor() {
    this.urls = [];
  }
  url(blob) {
    const u = URL.createObjectURL(blob);
    this.urls.push(u);
    return u;
  }
  release() {
    this.urls.forEach((u) => URL.revokeObjectURL(u));
    this.urls = [];
  }
}
