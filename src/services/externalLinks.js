/**
 * Liên kết ngoài trong ứng dụng Windows (Tauri 2). WebView2 của Tauri không tự mở trình duyệt cho liên kết target="_blank"
 * (Code-Server / JupyterLab của DevOps Lab, liên kết trong câu trả lời AI, trang tải ứng dụng...): bấm vào không có tác
 * dụng. Bắt cú bấm (chuột trái, chuột giữa) trên mọi <a target="_blank"> hoặc liên kết tới tên miền khác và mở bằng trình
 * duyệt mặc định qua tauri-plugin-opener (quyền opener:default: http, https, mailto, tel).
 * Bản Web giữ hành vi của trình duyệt; Android / iOS (Capacitor) đã tự mở trình duyệt ngoài.
 */
const EXTERNAL_SCHEMES = ['http:', 'https:', 'mailto:', 'tel:'];

const externalUrl = (anchor) => {
  if (!anchor || anchor.hasAttribute('download')) return null;
  let url;
  try { url = new URL(anchor.href, window.location.href); } catch { return null; }
  if (!EXTERNAL_SCHEMES.includes(url.protocol)) return null;
  const newTab = (anchor.getAttribute('target') || '').toLowerCase() === '_blank';
  return newTab || url.origin !== window.location.origin ? url.href : null;
};

async function openExternal(href) {
  try {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(href);
  } catch (error) {
    console.error('[AI Workspace] Không mở được liên kết ngoài:', href, error);
  }
}

export function initExternalLinks() {
  if (typeof window === 'undefined' || !window.__TAURI_INTERNALS__) return;
  const handler = (e) => {
    if (e.defaultPrevented || (e.type === 'auxclick' && e.button !== 1)) return;
    const anchor = e.target instanceof Element ? e.target.closest('a[href]') : null;
    const href = externalUrl(anchor);
    if (!href) return;
    e.preventDefault();
    openExternal(href);
  };
  document.addEventListener('click', handler);
  document.addEventListener('auxclick', handler);
}
