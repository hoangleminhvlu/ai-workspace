// Thanh tab dưới cùng của giao diện gọn (điện thoại): AI | Trao đổi | Tra cứu | Lớp học (Bản Giáo dục) | Tôi.
// Hiện ở mọi trang khi đã đăng nhập; ở trang chủ "/" chỉ hiện sau khi App vào Workspace.
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Sparkles, MessagesSquare, Search, GraduationCap, UserCircle } from 'lucide-react';
import useCompactUI from './compactUI';
import useEduInfo from '../pages/edu/useEduInfo';

const sessionRole = () => {
  try { return JSON.parse(localStorage.getItem('tara_user') || 'null')?.userRole || ''; } catch { return ''; }
};

export default function CompactTabBar() {
  const { compact, workspaceReady, signedIn } = useCompactUI();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const visible = compact && signedIn && (pathname !== '/' || workspaceReady);
  const edu = useEduInfo(visible);

  // <html class="compact-ui">: khung h-app chừa chỗ cho thanh tab (index.css)
  useEffect(() => {
    document.documentElement.classList.toggle('compact-ui', visible);
    return () => document.documentElement.classList.remove('compact-ui');
  }, [visible]);

  if (!visible) return null;

  const role = sessionRole();
  const tabs = [
    { key: 'ai', label: 'AI', icon: Sparkles, to: '/', match: p => p === '/' },
    role !== 'visitor' && { key: 'comm', label: 'Trao đổi', icon: MessagesSquare, to: '/comm', match: p => p.startsWith('/comm') },
    { key: 'lookup', label: 'Tra cứu', icon: Search, to: '/history', match: p => p === '/history' || p === '/data' || p === '/knowledge' },
    edu?.enabled && edu.can_read && { key: 'edu', label: 'Lớp học', icon: GraduationCap, to: '/edu', match: p => p.startsWith('/edu') },
    { key: 'me', label: 'Tôi', icon: UserCircle, to: '/identity?tab=me', match: p => p === '/identity' },
  ].filter(Boolean);

  return (
    <nav aria-label="Điều hướng chính"
      className="fixed inset-x-0 bottom-0 z-20 bg-panel border-t border-line flex items-stretch pb-[env(safe-area-inset-bottom)]">
      {tabs.map(t => {
        const active = t.match(pathname);
        return (
          <button key={t.key} onClick={() => { if (!active || t.key === 'me') navigate(t.to); }}
            aria-current={active ? 'page' : undefined}
            className={`flex-1 h-14 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${active ? 'text-blue-600 dark:text-blue-400' : 'text-fg-muted hover:text-fg'}`}>
            <t.icon size={20} strokeWidth={active ? 2.4 : 1.8} />
            <span>{t.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
