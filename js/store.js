// 店家清單：資料改變後呼叫 refresh()，地圖和清單會跟著更新
import { getAllPlaces } from './db.js';

let places = [];

export function getPlaces() {
  return places;
}

export async function refresh() {
  places = await getAllPlaces();
  document.dispatchEvent(new CustomEvent('places-changed', { detail: places }));
  return places;
}
