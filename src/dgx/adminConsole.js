// Quản trị viên đăng nhập trên DGX Spark thì vào thẳng trang Quản trị (/admin), một lần cho mỗi phiên: sau đó mở "Làm việc" ("/") bình thường.
export const sessionUser = () => { try { return JSON.parse(localStorage.getItem('tara_user') || 'null') || {}; } catch { return {}; } };
export const isAdminSession = () => sessionUser().userRole === 'admin';

let opened = false;
if (typeof window !== 'undefined') {
  window.addEventListener('tara:auth', () => { if (!localStorage.getItem('tara_token')) opened = false; });
}

export function shouldOpenConsole(role) {
  if (role !== 'admin' || opened) return false;
  opened = true;
  return true;
}
// Mở thẳng một trang khác (tải lại khi đang ở đó): không kéo về /admin khi người dùng sang "Làm việc"
export const markConsoleOpened = () => { opened = true; };
