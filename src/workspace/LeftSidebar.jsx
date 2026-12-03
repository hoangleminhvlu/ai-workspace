// Thanh bên trái của AI Workspace: chức năng, Kho Tri thức (RAG), Định danh, người dùng và Đăng xuất.
// Tách từ App.jsx: trạng thái và xử lý vẫn nằm ở App, thành phần này chỉ hiển thị và gọi lại qua props.
import {
  LogOut, Database, Eye, X, Users, UserCircle, MessagesSquare, FolderKanban, Globe, History, Activity, GraduationCap, Sun, Moon
} from 'lucide-react';
import { getStoragePermission } from '../services/api';
import { STORE_GROUPS, storeGroup, storeLabel, storeDescription, ROLE_BADGE } from './constants';
import { CLIENT_APP } from '../auth/gatewayUtils';
import ZoomControl from '../components/ZoomControl';
import useEduInfo from '../pages/edu/useEduInfo';

// Điện thoại (< 768px): ngăn kéo trượt từ trái, rộng tối đa 20rem / 85% màn hình, chừa tai thỏ và thanh Home; mục menu
// cao 44px, chữ 15px, nhãn nhóm không viết hoa. Màn hình rộng giữ nguyên giao diện cũ.
const SECTION = 'px-1 text-[13px] font-semibold text-fg-subtle md:px-0 md:text-[10px] md:font-bold md:uppercase md:tracking-wider';
const ITEM = 'w-full flex items-center gap-3 md:gap-2 px-3 py-3 md:py-2.5 rounded-xl md:rounded-lg text-[15px] md:text-xs font-medium hover:bg-hover text-fg md:text-fg-muted transition-all';
const ICON = 'shrink-0 text-fg-subtle md:w-[13px] md:h-[13px]';

export default function LeftSidebar({ activeDomain, activeOther, handleClosePublicCloud, handleLogout, handleSelectDomain, identityPermissions, isLeftSidebarOpen, navigate, onClose, orgInfo, otherStores, personalStore, setShowPublicClouds, setTheme, theme, userData, workspaceOrgName }) {
  const edu = useEduInfo();   // Bản Giáo dục: chỉ hiện mục "Giáo dục" khi AI Platform bật EDITION=edu
  return (
    <aside aria-hidden={!isLeftSidebarOpen || undefined}
      className={`md:h-full bg-panel border-r border-line flex flex-col justify-between transition-all duration-300 shrink-0 pt-safe pb-safe max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-40 max-md:w-[min(20rem,85vw)] max-md:shadow-2xl ${isLeftSidebarOpen ? 'md:w-64 opacity-100' : 'md:w-0 md:opacity-0 max-md:-translate-x-full max-md:invisible pointer-events-none'}`}>
      {/* Dòng tiêu đề cao bằng thanh tiêu đề của cửa sổ AI Chat/Work (h-14). Tổ chức đang làm việc đã hiện ở cửa sổ AI Chat/Work;
          ở đây chỉ còn trong chú thích khi rê chuột, kèm cách chuyển sang Tổ chức khác. */}
      <div className="h-14 pl-4 pr-1.5 md:px-4 border-b border-line flex items-center justify-between gap-2 shrink-0"
        title={`AI Workspace của ${workspaceOrgName}${orgInfo.orgId ? ` (${orgInfo.orgId})` : ''}. Cần làm việc với Tổ chức khác? ${CLIENT_APP ? 'Hãy Đăng xuất rồi chọn Tổ chức khác trên trang Đăng nhập.' : orgInfo.switchEnabled ? 'Hãy Đăng xuất rồi chọn Tổ chức ngay trên trang Đăng nhập.' : 'Hãy Đăng xuất rồi truy cập AI Gateway của Tổ chức đó.'}`}>
        <h2 className="min-w-0 truncate text-base md:text-sm font-bold text-fg-strong tracking-wide">
          iThunder AI Workspace
          <span className="md:hidden block text-[12px] font-normal tracking-normal text-fg-subtle truncate">{workspaceOrgName}</span>
        </h2>
        <button onClick={onClose} aria-label="Đóng thanh bên" className="md:hidden p-2.5 rounded-lg text-fg-muted hover:text-fg-strong hover:bg-hover shrink-0">
          <X size={20} />
        </button>
      </div>

      {/* Phần giữa cuộn được; khung người dùng + Đăng xuất (shrink-0) luôn nằm ở đáy thanh bên */}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col p-3 md:p-4 gap-5 md:gap-4">
        {/* Logo giữ nguyên một dòng riêng, kích thước 80px; nằm trong phần cuộn được nên màn hình thấp vẫn tới được mọi nút menu */}
        <img src="/logo.png" alt="iThunder Logo" className="hidden md:block w-40 h-20 object-contain shrink-0" />
        <div className="flex flex-col gap-2">
          <span className={SECTION}>Chức năng</span>
          <div className="flex flex-col gap-1">
            {/* Trang Kho Tri thức và Tích hợp MCP mở bằng lệnh nhanh /knowledge, /mcp trong khung Chat */}
            {/* Ẩn với Khách (tài khoản dùng chung); Backend vẫn kiểm tra COMM_ROLES ở từng API */}
            {userData.userRole !== 'visitor' && (
              <button onClick={() => navigate('/comm')} className={ITEM}>
                <MessagesSquare size={18} className={ICON} />
                <span>Trao đổi trực tuyến</span>
              </button>
            )}
            {edu?.enabled && edu.can_read && (
              <button onClick={() => navigate('/edu')} className={ITEM}>
                <GraduationCap size={18} className={ICON} />
                <span>Lớp Học phần</span>
              </button>
            )}
            <button onClick={() => navigate('/history')} className={ITEM}>
              <History size={18} className={ICON} />
              <span>Lịch sử Làm việc</span>
            </button>
            {/* admin, manager (Quản trị Đơn vị); Backend vẫn kiểm tra quyền ở từng API (SYSTEM_MONITOR_ROLES, AI_USAGE_ROLES) */}
            {['admin', 'manager'].includes(userData.userRole) && (
              <button onClick={() => navigate('/analytics')} className={ITEM}>
                <Activity size={18} className={ICON} />
                <span>Giám sát Hệ thống</span>
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className={SECTION}>Kho Tri thức (RAG)</span>
          <div className="flex flex-col gap-1">

            {/* Chỉ Kho Cá nhân hiện đầy đủ (số tệp); các Kho còn lại (Tổ chức, Dự án được tham gia, phân vùng Public đã mở)
                chọn qua danh sách theo tên để thanh bên không tràn chiều cao khi người dùng có nhiều Kho */}
            {personalStore && (
              <button onClick={() => handleSelectDomain(personalStore)}
                className={`w-full flex items-center justify-between px-3 py-3 md:py-2.5 rounded-xl md:rounded-lg text-[15px] md:text-xs font-medium transition-all ${activeDomain === personalStore.storage_key ? 'bg-blue-600/15 md:border md:border-blue-500/40 text-fg-strong' : 'hover:bg-hover text-fg md:text-fg-muted'}`}>
                <span className="flex items-center gap-3 md:gap-2 min-w-0">
                  <Database size={18} className={`shrink-0 md:w-[13px] md:h-[13px] ${activeDomain === personalStore.storage_key ? 'text-blue-600 dark:text-blue-400' : 'text-fg-subtle'}`} />
                  <span className="truncate" title={storeDescription(personalStore) || undefined}>{personalStore.display_name}</span>
                </span>
                <span className="text-[12px] md:text-[10px] text-fg-subtle md:bg-elevated md:text-fg-muted md:px-1.5 md:py-0.5 md:rounded-md md:font-mono shrink-0">{personalStore.file_count} tệp</span>
              </button>
            )}

            {otherStores.length > 0 && (
              <div className={`flex flex-col gap-1.5 rounded-xl md:rounded-lg p-3 md:p-2 mt-1 ${activeOther ? 'bg-blue-600/10 md:border md:border-blue-500/40' : 'md:border md:border-line'}`}>
                <label htmlFor="sidebar-store-select" className="text-[13px] md:text-[10px] font-semibold text-fg-subtle flex items-center gap-1.5 md:gap-1">
                  <FolderKanban size={14} className="md:w-[11px] md:h-[11px]" />Kho Tổ chức và Dự án ({otherStores.length})
                </label>
                <select id="sidebar-store-select" value={activeOther ? activeOther.storage_key : ''}
                  onChange={e => { const col = otherStores.find(c => c.storage_key === e.target.value); if (col) handleSelectDomain(col); }}
                  className="w-full bg-elevated border border-line text-base md:text-xs rounded-lg md:rounded-md px-3 md:px-2 py-2.5 md:py-1.5 text-fg focus:outline-none focus:ring-2 focus:ring-blue-500/40">
                  <option value="" disabled>Chọn Kho Tri thức...</option>
                  {STORE_GROUPS.map(g => {
                    const list = otherStores.filter(c => storeGroup(c) === g.id);
                    return list.length > 0 && (
                      <optgroup key={g.id} label={g.label}>
                        {list.map(c => (
                          <option key={c.storage_key} value={c.storage_key}>
                            {storeLabel(c)}{getStoragePermission(c, userData.userRole) === 'read' ? ' (chỉ khai thác)' : ''}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>
                {activeOther && (
                  <div className="flex items-center gap-1.5 text-[13px] md:text-[10px] text-fg-muted min-w-0">
                    <span className="truncate flex-1" title={`${storeLabel(activeOther)}${storeDescription(activeOther) ? ` – ${storeDescription(activeOther)}` : ''}`}>
                      {storeDescription(activeOther) || activeOther.display_name}
                    </span>
                    {getStoragePermission(activeOther, userData.userRole) === 'read' && (
                      <Eye size={11} className="text-amber-600 dark:text-amber-400 shrink-0" title="Chỉ khai thác" aria-label="Chỉ khai thác" />
                    )}
                    <span className="shrink-0 text-fg-subtle md:text-fg-muted md:bg-elevated md:px-1.5 md:py-0.5 md:rounded-md md:font-mono">{activeOther.file_count} tệp</span>
                    {activeOther.opened && (
                      <button onClick={() => handleClosePublicCloud(activeOther)} title="Gỡ khỏi danh mục" aria-label={`Gỡ ${storeLabel(activeOther)} khỏi danh mục`}
                        className="p-2 -m-1 md:p-1 md:m-0 rounded-md text-fg-subtle hover:text-red-600 dark:hover:text-red-400 hover:bg-hover shrink-0">
                        <X size={16} className="md:w-[11px] md:h-[11px]" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            <button onClick={() => setShowPublicClouds(true)}
              className="w-full flex items-center gap-3 md:gap-2 px-3 py-3 md:py-2 mt-1 rounded-xl md:rounded-lg text-[15px] md:text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:bg-hover transition-all">
              <Globe size={18} className="shrink-0 md:w-[13px] md:h-[13px]" />
              <span>{userData.userRole === 'admin' ? 'Mở Kho phân vùng...' : 'Mở phân vùng Public...'}</span>
            </button>

          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className={SECTION}>Định danh</span>
          <div className="flex flex-col gap-1">
            {/* Chỉ hiện với vai trò có quyền identity.users.read; Backend vẫn kiểm tra quyền ở từng API */}
            {identityPermissions.includes('identity.users.read') && (
              <button onClick={() => navigate('/identity?tab=users')} className={ITEM}>
                <Users size={18} className={ICON} />
                <span>Quản trị Định danh</span>
              </button>
            )}
            <button onClick={() => navigate('/identity?tab=me')} className={ITEM}>
              <UserCircle size={18} className={ICON} />
              <span>Hồ sơ cá nhân</span>
            </button>
          </div>
        </div>
      </div>

      <div className="px-4 py-3 md:py-2.5 border-t border-line md:bg-app shrink-0 flex flex-col gap-2 md:gap-1.5">
        {/* Ứng dụng Windows: phóng to / thu nhỏ AI Workspace (bản Web dùng chức năng của trình duyệt) */}
        <ZoomControl className="pb-1.5 mb-0.5 border-b border-line" />
        {/* Họ tên (Mã ID) và vai trò: không cần tiêu đề, phân biệt bằng màu; rê chuột lên để xem đầy đủ */}
        <div className="flex items-center gap-1.5 md:gap-1 min-w-0 text-[14px] md:text-[12px]"
          title={`${userData.userName}\nMã ID: ${userData.ownerId || '—'}\nVai trò: ${ROLE_BADGE[userData.userRole]?.label || userData.userRole} (${userData.userRole})`}>
          <UserCircle size={14} className="shrink-0 text-fg-subtle" />
          <span className="truncate font-semibold text-fg-strong">{userData.userName}</span>
          {userData.ownerId && <span className="shrink-0 font-mono text-[12px] md:text-[11px] text-fg-subtle md:text-blue-600 md:dark:text-blue-400">({userData.ownerId})</span>}
          {/* Điện thoại: vai trò hiện bằng chữ ngay dòng tên (chỗ của nhãn vai trò dành cho nút đổi giao diện) */}
          <span className="md:hidden shrink-0 text-[12px] text-fg-subtle">· {ROLE_BADGE[userData.userRole]?.label || userData.userRole}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          {/* Điện thoại: đổi giao diện sáng / tối ở đây (thanh tiêu đề đã chật) */}
          {setTheme && (
            <button type="button" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="md:hidden flex items-center gap-2 -ml-2 px-2 py-2 rounded-lg text-[14px] text-fg-muted hover:bg-hover">
              {theme === 'dark' ? <Sun size={18} className="text-amber-400" /> : <Moon size={18} className="text-indigo-600" />}
              {theme === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'}
            </button>
          )}
          <span className={`max-md:hidden px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider truncate ${(ROLE_BADGE[userData.userRole] || ROLE_BADGE.visitor).cls}`}
            title={`Vai trò: ${ROLE_BADGE[userData.userRole]?.label || userData.userRole}`}>
            {ROLE_BADGE[userData.userRole]?.label || userData.userRole}
          </span>
        <button
          onClick={handleLogout}
          title="Đăng xuất hệ thống"
          className="shrink-0 flex items-center gap-1.5 text-[14px] md:text-xs text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 font-medium px-2.5 py-2 -mr-2.5 md:mr-0 md:px-2 md:py-1 rounded-lg md:rounded-md hover:bg-hover transition-all"
        >
          <LogOut size={16} className="md:w-[13px] md:h-[13px]"/> <span>Đăng xuất</span>
        </button>
        </div>
      </div>
    </aside>
  );
}
