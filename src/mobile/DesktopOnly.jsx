// Trang quản trị trong giao diện gọn: thay bằng thẻ "dùng trên máy tính" thay vì báo lỗi.
// Màn hình rộng đang tự bật Giao diện gọn thì có nút trở lại giao diện đầy đủ.
import { useLocation, useNavigate } from 'react-router-dom';
import { Monitor, Sparkles } from 'lucide-react';
import useCompactUI, { DESKTOP_ONLY_PAGES, setCompactPreference } from './compactUI';

export function DesktopOnlyCard({ title }) {
  const navigate = useNavigate();
  const { narrow } = useCompactUI();
  return (
    <div className="w-screen h-app flex items-center justify-center bg-app text-fg font-sans antialiased p-6">
      <div className="max-w-sm w-full bg-panel border border-line rounded-2xl p-6 flex flex-col items-center gap-3 text-center shadow-lg">
        <Monitor size={32} className="text-blue-600 dark:text-blue-400" />
        <h1 className="text-base font-bold text-fg-strong">{title}</h1>
        <p className="text-sm text-fg-muted leading-relaxed">
          Chức năng này dùng trên máy tính hoặc máy tính bảng (AI Workspace bản Windows, Linux, macOS, iPad hoặc Web).
          Trên điện thoại, AI Workspace dành cho tra cứu và làm việc với AI Cá nhân, Nhóm.
        </p>
        <button onClick={() => navigate('/')}
          className="mt-1 flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold">
          <Sparkles size={14} />Về AI Workspace
        </button>
        {!narrow && (
          <button onClick={() => setCompactPreference(false)} className="text-xs text-blue-600 dark:text-blue-400 hover:underline">
            Dùng giao diện đầy đủ
          </button>
        )}
      </div>
    </div>
  );
}

export default function DesktopOnlyRoute({ children }) {
  const { compact } = useCompactUI();
  const { pathname } = useLocation();
  if (!compact) return children;
  return <DesktopOnlyCard title={DESKTOP_ONLY_PAGES[pathname] || 'Chức năng quản trị'} />;
}
