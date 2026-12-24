// 全站共用設定
export const APP_VERSION = '0.2.2';

// 地圖底圖：OpenStreetMap（免費、不需要 API key）
export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

// 第一次打開、還沒有任何店家時的地圖位置（台灣全島）
export const DEFAULT_VIEW = { lat: 23.7, lng: 120.95, zoom: 7 };
