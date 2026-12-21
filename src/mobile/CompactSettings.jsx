// Tab "Tôi" (Hồ sơ của tôi): chọn Giao diện gọn trên màn hình rộng, và Đăng xuất khi đang ở giao diện gọn
// (trên điện thoại thanh bên của AI Workspace không còn là lối vào chính).
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Smartphone } from 'lucide-react';
import iThunderAPI, { notifyAuthChanged } from '../services/api';
import useCompactUI, { setCompactPreference } from './compactUI';

export default function CompactSettings() {
  const navigate = useNavigate();
  const { compact, narrow, preferred } = useCompactUI();
  const [busy, setBusy] = useState(false);

  const logout = async () => {
    setBusy(true);
    try { await iThunderAPI.logout(); } catch { /* Backend không nhận được: vẫn xóa phiên cục bộ */ }
    localStorage.removeItem('tara_token');
    localStorage.removeItem('tara_user');
    sessionStorage.clear();
    notifyAuthChanged();
    navigate('/', { replace: true });
  };

  return (
    <section className="bg-panel border border-line rounded-xl p-4 flex flex-col gap-3">
      <h3 className="text-xs font-bold uppercase tracking-wider text-fg-subtle flex items-center gap-1.5">
        <Smartphone size={13} />Giao diện
      </h3>
      {narrow ? (
        <p className="text-xs text-fg-muted leading-relaxed">
          Điện thoại dùng giao diện gọn: AI Cá nhân, Trao đổi trực tuyến, Tra cứu (Lịch sử, Kho Dữ liệu: xem và tải lên) và Hồ sơ.
          Các chức năng quản trị dùng trên máy tính hoặc máy tính bảng.
        </p>
      ) : (
        <label className="flex items-start gap-2 text-sm text-fg cursor-pointer">
          <input type="checkbox" className="accent-blue-600 mt-1" checked={preferred} onChange={e => setCompactPreference(e.target.checked)} />
          <span>
            Giao diện gọn
            <span className="block text-xs text-fg-muted">Thanh tab dưới cùng, ẩn các trang quản trị, Kho chỉ xem và tải lên. Ghi nhớ trên máy này.</span>
          </span>
        </label>
      )}
      {compact && (
        <button onClick={logout} disabled={busy}
          className="self-start flex items-center gap-1.5 text-sm text-red-600 hover:text-red-700 dark:text-red-400 font-medium px-3 py-1.5 rounded-lg border border-line hover:bg-hover disabled:opacity-50">
          <LogOut size={14} />Đăng xuất
        </button>
      )}
    </section>
  );
}
