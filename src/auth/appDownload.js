// Khuyến nghị dùng ứng dụng Windows Desktop / Android Mobile trước khi đăng nhập bằng trình duyệt (Web App).
// Web luôn phải kiểm tra người thật (FaceID Liveness); ứng dụng có khóa thiết bị nên chỉ cần nhìn thẳng (xem deviceKey.js).
import { clientKind } from '../services/api';
import { DGX } from '../dgx/edition';

// releases/latest: GitHub tự chuyển tới bản phát hành mới nhất (tên tệp ZIP có số phiên bản nên không gắn cứng vào mã nguồn)
export const RELEASE_URL = 'https://github.com/hoangleminhvlu/ai-workspace/releases/latest';
export const GUIDE_URL = 'https://github.com/hoangleminhvlu/ai-workspace/wiki';
// Tài liệu công khai (kho ai-os-reference): TL1 tải thẳng tệp PDF bản mới nhất, TL2 / TL3 xem trong thư mục aios-docs
export const DOCS_URL = 'https://github.com/hoangleminhvlu/ai-os-reference/tree/main/aios-docs';
export const TL1_PDF_URL = 'https://github.com/hoangleminhvlu/ai-os-reference/raw/main/aios-docs/iThunder_AI_OS_TL1_Huong_dan_su_dung_AI_Workspace.pdf';

const NOTICE_KEY = 'tara_web_notice';

// Chỉ nhắc trên trình duyệt; người dùng đã chọn "Tiếp tục bằng Web App" thì không nhắc lại trong cùng thẻ (tab)
export const isWebClient = () => !DGX && clientKind() === 'web';

// Web App đã đóng: trình duyệt chỉ thấy trang giới thiệu + tải ứng dụng (WebPortal), không đăng nhập được.
// Mở lại cho một Tổ chức bằng WEB_APP_ACCESS: true trong window.TARA_CONFIG (index.html trên máy chủ Web của Tổ chức đó).
// Ứng dụng Desktop / Mobile không bị ảnh hưởng. Đây là chặn giao diện, không phải phân quyền: AI Platform vẫn kiểm tra như cũ.
export const webAppEnabled = () => window.TARA_CONFIG?.WEB_APP_ACCESS === true;
export const webAppClosed = () => isWebClient() && !webAppEnabled();
export const shouldShowWebNotice = () => {
  if (!isWebClient()) return false;
  try { return sessionStorage.getItem(NOTICE_KEY) !== '1'; } catch { return true; }
};
export const dismissWebNotice = () => {
  try { sessionStorage.setItem(NOTICE_KEY, '1'); } catch { /* trình duyệt chặn lưu trữ: nhắc lại khi tải lại trang */ }
};

// 'windows' | 'linux' | 'android' | 'ios' | 'mac' | 'other': chọn ứng dụng phù hợp với thiết bị đang mở (gợi ý hiển thị, không dùng để phân quyền)
export const devicePlatform = () => {
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'android';
  // iPadOS tự nhận là Macintosh nhưng có màn hình cảm ứng
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'mac';
  if (/Windows NT/i.test(ua)) return 'windows';
  // Sau Android (UA Android cũng chứa "Linux"); ChromeOS (CrOS) không chạy được gói .deb / AppImage
  if (/Linux/i.test(ua) && !/CrOS/i.test(ua)) return 'linux';
  return 'other';
};

// iPhone, iPad, máy Mac: ứng dụng đang phát triển, người dùng đăng ký cài đặt qua email (AppleInstallRequest.jsx)
export const isApplePlatform = (platform = devicePlatform()) => platform === 'ios' || platform === 'mac';
