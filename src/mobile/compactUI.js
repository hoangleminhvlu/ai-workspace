/**
 * Giao diện gọn của AI Workspace cho điện thoại (GĐ1, 6.12.14).
 *
 * Điện thoại (khung nhìn hẹp hơn 768px, kể cả ứng dụng Android / iOS và Web mở trên điện thoại) luôn dùng giao diện gọn:
 * thanh tab dưới cùng AI | Trao đổi | Tra cứu | Lớp học (Bản Giáo dục) | Tôi, Kho chỉ xem và tải lên, ẩn các trang quản trị.
 * Máy tính bảng và máy tính (từ 768px) dùng giao diện đầy đủ, Admin / Manager quản trị như trên Desktop; người dùng có thể
 * tự bật "Giao diện gọn" ở tab Tôi (ghi nhớ trên máy trạm).
 *
 * Chỉ là ẩn / hiện ở giao diện: quyền thật vẫn do AI Platform kiểm tra ở từng API.
 */
import { useSyncExternalStore } from 'react';

export const NARROW_QUERY = '(max-width: 767.98px)';
const PREF_KEY = 'tara_compact_ui';          // 'on': bật giao diện gọn trên màn hình rộng
const CHANGE_EVENT = 'tara:compact';

const narrowMedia = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(NARROW_QUERY) : null);

const readPref = () => {
  try { return localStorage.getItem(PREF_KEY) === 'on'; } catch { return false; }
};

// Trang chủ "/" chỉ hiện thanh tab khi App đã vào Workspace (không hiện ở Đăng nhập, FaceID, Đăng ký)
let workspaceReady = false;

export const isNarrowScreen = () => Boolean(narrowMedia()?.matches);
export const isCompactUI = () => isNarrowScreen() || readPref();

export const setCompactPreference = (on) => {
  try { if (on) localStorage.setItem(PREF_KEY, 'on'); else localStorage.removeItem(PREF_KEY); } catch { /* không lưu được */ }
  window.dispatchEvent(new Event(CHANGE_EVENT));
};

export const setWorkspaceReady = (ready) => {
  if (workspaceReady === Boolean(ready)) return;
  workspaceReady = Boolean(ready);
  window.dispatchEvent(new Event(CHANGE_EVENT));
};

const hasSession = () => {
  try {
    const token = localStorage.getItem('tara_token');
    return Boolean(token && token !== 'None' && localStorage.getItem('tara_user'));
  } catch { return false; }
};

const subscribe = (callback) => {
  const media = narrowMedia();
  media?.addEventListener?.('change', callback);
  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener('tara:auth', callback);
  window.addEventListener('storage', callback);
  return () => {
    media?.removeEventListener?.('change', callback);
    window.removeEventListener(CHANGE_EVENT, callback);
    window.removeEventListener('tara:auth', callback);
    window.removeEventListener('storage', callback);
  };
};

// Một chuỗi để useSyncExternalStore so sánh được: "narrow|pref|ready|session"
const snapshot = () => [isNarrowScreen(), readPref(), workspaceReady, hasSession()].map(Number).join('');

/** { compact, narrow, preferred, workspaceReady, signedIn } — cập nhật khi xoay màn hình, đổi tùy chọn, đăng nhập / đăng xuất. */
export default function useCompactUI() {
  const value = useSyncExternalStore(subscribe, snapshot, () => '0000');
  const [narrow, preferred, ready, signedIn] = value.split('').map(c => c === '1');
  return { compact: narrow || preferred, narrow, preferred, workspaceReady: ready, signedIn };
}

// Trang chỉ dùng trên máy tính / máy tính bảng (giao diện đầy đủ)
export const DESKTOP_ONLY_PAGES = {
  '/knowledge': 'Quản trị Phân vùng Kho Tri thức',
  '/analytics': 'Giám sát Hệ thống',
  '/mcp': 'Tích hợp MCP',
  '/agents': 'Trợ lý AI lập trình',
  '/comm/archive': 'Lưu trữ nhóm',
};

// Lệnh nhanh dùng được trong giao diện gọn (các lệnh mở trang quản trị và /rag-sync bị ẩn)
export const COMPACT_SLASH_COMMANDS = ['/menu', '/history', '/thread', '/data', '/comm'];

// Tab của Bản Giáo dục ẩn trong giao diện gọn: quản lý lớp, lưu trữ, quản trị đào tạo, DevOps Lab (SSH, lập trình)
export const COMPACT_HIDDEN_EDU_TABS = ['devops', 'manage', 'archive', 'admin'];
