/**
 * TARA AI Platform - Main Entry Point (V6.09.11)
 * Tập tin khởi chạy và cấu hình môi trường Desktop App độc lập cho máy trạm.
 * Tích hợp sẵn cơ chế chặn phím tắt trình duyệt để tạo trải nghiệm phần mềm Native gốc.
 */

import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { webAppClosed } from './auth/appDownload';
import './index.css';
import { initZoom } from './services/appZoom';
import { initExternalLinks } from './services/externalLinks';
import { isClientApp, resolveLocalGateway } from './services/api';
import { DGX } from './dgx/edition';
import { initSecureChannel } from './auth/secureChannel';

// Ứng dụng Windows: áp dụng mức phóng to đã lưu, phím tắt Ctrl + / Ctrl - / Ctrl 0
initZoom();
// Ứng dụng Windows: liên kết ngoài (target="_blank", tên miền khác) mở bằng trình duyệt mặc định
initExternalLinks();

// Ứng dụng máy trạm (Windows, Android, iOS): bỏ menu chuột phải mặc định của WebView (sao chép liên kết, tải lại...) ngoài các
// ô nhập liệu; công cụ gỡ lỗi đã tắt ở bản phát hành (Tauri release, Capacitor webContentsDebuggingEnabled=false)
if ((DGX || isClientApp()) && !window.location.port) {
  window.addEventListener('contextmenu', (e) => {
    const el = e.target;
    if (el instanceof Element && el.closest('input, textarea, [contenteditable="true"]')) return;
    e.preventDefault();
  });
}

// Web App đã đóng (trình duyệt, không có WEB_APP_ACCESS: true): chỉ tải trang giới thiệu + tải ứng dụng, không tải mã AI Workspace,
// không mở /ws/comm dù trình duyệt còn phiên đăng nhập cũ. Mọi đường dẫn (/knowledge, /edu/...) đều hiện trang này.
const Root = webAppClosed()
  ? lazy(() => import('./auth/WebPortal'))
  : lazy(() => import('./routes'));

const render = () => ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <Suspense fallback={null}>
        <Root />
      </Suspense>
    </BrowserRouter>
  </React.StrictMode>
);

// Ứng dụng Windows: mở kết nối bảo mật qua Contact Point trước (chờ tối đa 4 giây); nơi khác vẽ ngay
// Bản DGX Spark: biết địa chỉ AI Platform trên máy này trước khi khôi phục phiên (chờ tối đa 3 giây)
const prepare = DGX ? Promise.race([resolveLocalGateway(), new Promise(done => setTimeout(done, 3000))]) : initSecureChannel();
prepare.catch(() => {}).finally(render);
