// 資料庫：存在手機瀏覽器的 IndexedDB 裡，不會上傳
//
// 資料結構（之後要加帳號、同步到伺服器也能沿用）：
//   places  店家  { id, name, address, lat, lng, rating(1–5 或 null), source, osm, createdAt, updatedAt }
//   visits  每次去 { id, placeId, date('YYYY-MM-DD'), dishes:[{ name, verdict:'good'|'ok'|'bad'|null }],
//                   comment, photoIds:[...], createdAt, updatedAt }
//   photos  照片  { id, placeId, visitId, blob, thumb, width, height, createdAt }
//   meta    其他設定 { key, value }
// 每筆資料都有唯一 id 和建立／修改時間。

const DB_NAME = 'my-food-map';
const DB_VERSION = 1;

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('places')) {
        db.createObjectStore('places', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('visits')) {
        const s = db.createObjectStore('visits', { keyPath: 'id' });
        s.createIndex('placeId', 'placeId');
      }
      if (!db.objectStoreNames.contains('photos')) {
        const s = db.createObjectStore('photos', { keyPath: 'id' });
        s.createIndex('placeId', 'placeId');
        s.createIndex('visitId', 'visitId');
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function promisify(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('資料庫寫入被取消'));
  });
}

// 請瀏覽器把資料當成「重要、不要自動清除」
let persistAsked = false;
function askPersist() {
  if (persistAsked) return;
  persistAsked = true;
  navigator.storage?.persist?.().catch(() => {});
}

// ----- 讀取 -----

export async function getAllPlaces() {
  const db = await openDb();
  return promisify(db.transaction('places').objectStore('places').getAll());
}

export async function getPlace(id) {
  const db = await openDb();
  return promisify(db.transaction('places').objectStore('places').get(id));
}

export async function getVisitsOfPlace(placeId) {
  const db = await openDb();
  const visits = await promisify(
    db.transaction('visits').objectStore('visits').index('placeId').getAll(IDBKeyRange.only(placeId))
  );
  return sortVisits(visits);
}

export function sortVisits(visits) {
  // 新的在前：先比日期，同一天再比建立時間
  return visits.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
}

export async function getPhotosOfVisit(visitId) {
  const db = await openDb();
  return promisify(
    db.transaction('photos').objectStore('photos').index('visitId').getAll(IDBKeyRange.only(visitId))
  );
}

export async function getPhotosOfPlace(placeId) {
  const db = await openDb();
  return promisify(
    db.transaction('photos').objectStore('photos').index('placeId').getAll(IDBKeyRange.only(placeId))
  );
}

// ----- 寫入 -----

// 一次存好：店家（可省略）、一次造訪、新照片，並刪掉被移除的照片
export async function saveAll({ place = null, visit = null, newPhotos = [], removedPhotoIds = [] }) {
  const db = await openDb();
  const tx = db.transaction(['places', 'visits', 'photos'], 'readwrite');
  if (place) tx.objectStore('places').put(place);
  if (visit) tx.objectStore('visits').put(visit);
  const photoStore = tx.objectStore('photos');
  newPhotos.forEach((p) => photoStore.put(p));
  removedPhotoIds.forEach((id) => photoStore.delete(id));
  await done(tx);
  askPersist();
}

export async function savePlace(place) {
  return saveAll({ place });
}

export async function deleteVisit(visitId) {
  const db = await openDb();
  const photoKeys = await promisify(
    db.transaction('photos').objectStore('photos').index('visitId').getAllKeys(IDBKeyRange.only(visitId))
  );
  const tx = db.transaction(['visits', 'photos'], 'readwrite');
  tx.objectStore('visits').delete(visitId);
  photoKeys.forEach((k) => tx.objectStore('photos').delete(k));
  await done(tx);
}

export async function deletePlace(placeId) {
  const db = await openDb();
  const readTx = db.transaction(['visits', 'photos']);
  const [visitKeys, photoKeys] = await Promise.all([
    promisify(readTx.objectStore('visits').index('placeId').getAllKeys(IDBKeyRange.only(placeId))),
    promisify(readTx.objectStore('photos').index('placeId').getAllKeys(IDBKeyRange.only(placeId))),
  ]);
  const tx = db.transaction(['places', 'visits', 'photos'], 'readwrite');
  tx.objectStore('places').delete(placeId);
  visitKeys.forEach((k) => tx.objectStore('visits').delete(k));
  photoKeys.forEach((k) => tx.objectStore('photos').delete(k));
  await done(tx);
}

// 每間店去過幾次、最近一次日期（地圖和清單用）
export async function getVisitSummary() {
  const db = await openDb();
  const visits = await promisify(db.transaction('visits').objectStore('visits').getAll());
  const summary = new Map();
  for (const v of visits) {
    const s = summary.get(v.placeId) || { count: 0, lastDate: '' };
    s.count += 1;
    if ((v.date || '') > s.lastDate) s.lastDate = v.date || '';
    summary.set(v.placeId, s);
  }
  return summary;
}
