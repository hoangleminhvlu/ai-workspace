// Thanh quản trị của bản DGX Spark: chỉ hiện với Quản trị viên, ở mọi trang. Vai trò khác dùng giao diện chung như trên máy khác.
// Chỉ ẩn / hiện ở giao diện: quyền thật do AI Platform kiểm tra ở từng API.
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Activity, BookOpen, LayoutDashboard, LogOut, MessageSquare, Plug, UserCircle, Users } from 'lucide-react';
import iThunderAPI, { notifyAuthChanged, systemAPI } from '../services/api';
import useCompactUI from '../mobile/compactUI';
import ZoomControl from '../components/ZoomControl';
import { ROLE_BADGE } from '../workspace/constants';
import { isAdminSession, markConsoleOpened, sessionUser } from './adminConsole';
import { machineLoad } from './machineLoad';
import Meter from './Meter';

const LOAD_INTERVAL_MS = 10000;

// "Làm việc" là giao diện chung của mọi bản AI Workspace: các trang mở từ đó vẫn sáng mục này
const WORK_PAGES = ['/', '/data', '/history', '/comm', '/edu', '/agents'];
const ITEMS = [
  { to: '/admin', label: 'Quản trị', Icon: LayoutDashboard },
  { to: '/', label: 'Làm việc', Icon: MessageSquare },
  null,
  { to: '/analytics', label: 'Hệ thống', Icon: Activity },
  { to: '/identity?tab=users', label: 'Người dùng', Icon: Users },
  { to: '/knowledge', label: 'Tri thức', Icon: BookOpen },
  { to: '/mcp', label: 'Kết nối', Icon: Plug },
];

function Item({ active, item, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-current={active ? 'page' : undefined}
      className={`w-full rounded-lg py-2 flex flex-col items-center gap-1 text-[11px] font-medium transition-colors ${active ? 'bg-active text-blue-600 dark:text-blue-400' : 'text-fg-muted hover:bg-hover hover:text-fg-strong'}`}>
      <item.Icon size={20} strokeWidth={active ? 2.3 : 1.8} />
      <span>{item.label}</span>
    </button>
  );
}

function MachineMeters({ onOpen }) {
  const [load, setLoad] = useState(null);
  useEffect(() => {
    let alive = true, timer = null;
    const read = async () => {
      const res = await systemAPI.getMetrics();
      if (!alive) return;
      setLoad(res?.status === 'SUCCESS' ? machineLoad(res) : null);
      if (res?.httpStatus !== 403) timer = setTimeout(read, LOAD_INTERVAL_MS);   // 403: vai trò không được giám sát
    };
    read();
    return () => { alive = false; clearTimeout(timer); };
  }, []);
  if (!load) return null;
  return (
    <button type="button" onClick={onOpen} aria-label="Tải của máy, mở trang Hệ thống" className="w-full flex flex-col gap-2 rounded-lg px-1.5 py-2 text-left hover:bg-hover">
      <Meter label="GPU" percent={load.gpu} detail={load.gpuName} />
      <Meter label="Bộ nhớ" percent={load.memory} detail={load.memoryText} />
    </button>
  );
}

export default function DgxRail() {
  const { compact, workspaceReady, signedIn } = useCompactUI();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [menu, setMenu] = useState(false);
  const menuRef = useRef(null);
  const visible = !compact && signedIn && isAdminSession() && (pathname !== '/' || workspaceReady);

  useEffect(() => { if (visible && pathname !== '/') markConsoleOpened(); }, [visible, pathname]);

  // <html class="dgx-ui">: các trang w-screen chừa chỗ cho thanh này (index.css)
  useEffect(() => {
    document.documentElement.classList.toggle('dgx-ui', visible);
    return () => document.documentElement.classList.remove('dgx-ui');
  }, [visible]);

  useEffect(() => {
    if (!menu) return undefined;
    const close = (e) => { if (e.key === 'Escape' || (e.type === 'pointerdown' && !menuRef.current?.contains(e.target))) setMenu(false); };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', close); };
  }, [menu]);

  if (!visible) return null;

  const user = sessionUser();
  const go = (to) => { setMenu(false); navigate(to); };
  const isActive = (to) => (to === '/' ? WORK_PAGES.some(p => pathname === p || (p !== '/' && pathname.startsWith(`${p}/`))) : pathname === to.split('?')[0]);
  const logout = async () => {
    setMenu(false);
    try { await iThunderAPI.logout(); } catch { /* AI Platform không nhận được: vẫn xóa phiên trên máy */ }
    localStorage.removeItem('tara_token');
    localStorage.removeItem('tara_user');
    sessionStorage.clear();
    notifyAuthChanged();
    window.location.assign('/');      // tải lại: không giữ hội thoại của người dùng trước trong bộ nhớ
  };

  return (
    <nav aria-label="Quản trị AI Platform" className="fixed inset-y-0 left-0 z-20 w-(--rail-w) bg-panel border-r border-line flex flex-col gap-1 p-2">
      <div className="min-h-0 flex-1 overflow-y-auto flex flex-col gap-1">
        {ITEMS.map(item => (item
          ? <Item key={item.to} item={item} active={isActive(item.to)} onClick={() => go(item.to)} />
          : <hr key="line" className="my-2 border-line" />))}
      </div>
      <MachineMeters onOpen={() => go('/analytics')} />
      <div ref={menuRef} className="relative">
        <Item item={{ label: 'Tài khoản', Icon: UserCircle }} active={menu} onClick={() => setMenu(m => !m)} />
        {menu && (
          <div className="absolute bottom-0 left-full ml-3 w-64 rounded-xl border border-line bg-panel p-3 shadow-xl flex flex-col gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-fg-strong break-words">{user.userName}</p>
              <p className="text-xs text-fg-muted">{ROLE_BADGE[user.userRole]?.label || user.userRole}</p>
            </div>
            <ZoomControl />
            <div className="flex flex-col border-t border-line pt-2">
              <button type="button" onClick={() => go('/identity?tab=me')} className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-fg hover:bg-hover"><UserCircle size={16} />Hồ sơ của tôi</button>
              <button type="button" onClick={logout} className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-hover"><LogOut size={16} />Đăng xuất</button>
            </div>
          </div>
        )}
      </div>
    </nav>
  );
}
