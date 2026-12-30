/**
 * TARA AI Workspace - Main iThunder AI OS Entry Point (V6.11.03)
 * Tập tin tạo lập môi trường AI Workspace cho người dùng.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Building2, FileKey2, FileSpreadsheet, FolderKanban, History, ShieldCheck, UserCircle, Users } from 'lucide-react';
import { identityAPI, setStepUpHandler } from '../services/api';
import { Notice } from './identity/shared';
import StepUpDialog from './identity/StepUpDialog';
import UsersPanel from './identity/UsersPanel';
import RolesPanel from './identity/RolesPanel';
import AuditPanel from './identity/AuditPanel';
import InvitesPanel from './identity/InvitesPanel';
import MyProfilePanel from './identity/MyProfilePanel';
import ImportPanel from './identity/ImportPanel';
import UnitsPanel from './identity/UnitsPanel';
import CloudsPanel from './identity/CloudsPanel';
import useCompactUI from '../mobile/compactUI';
import CompactSettings from '../mobile/CompactSettings';

const SHARED_VISITOR_UID = "1162000";

// Mỗi tab chỉ hiện khi Backend cấp quyền tương ứng; Backend vẫn kiểm tra lại quyền ở từng API
const TABS = [
  { key: 'users', label: 'Người dùng', icon: Users, permission: 'identity.users.read' },
  { key: 'clouds', label: 'Phân vùng', icon: FolderKanban, permission: 'identity.users.read' },
  { key: 'units', label: 'Đơn vị', icon: Building2, permission: 'identity.users.read' },
  { key: 'roles', label: 'Vai trò', icon: ShieldCheck, permission: 'identity.users.read' },
  { key: 'import', label: 'Nạp / Xuất CSV', icon: FileSpreadsheet, permission: 'identity.import' },
  // AI Platform chỉ trả quyền này khi có tệp mời (bật kênh bảo mật); bản cũ không có
  { key: 'invites', label: 'Tệp mời', icon: FileKey2, permission: 'identity.channel.invite' },
  { key: 'audit', label: 'Nhật ký', icon: History, permission: 'identity.audit.read' },
  { key: 'me', label: 'Hồ sơ của tôi', icon: UserCircle, permission: null },
];

export default function IdentityManager() {
  const navigate = useNavigate();
  // Giao diện gọn (điện thoại): chỉ "Hồ sơ của tôi" (tab Tôi); quản trị định danh dùng trên máy tính / máy tính bảng
  const { compact } = useCompactUI();
  const [searchParams, setSearchParams] = useSearchParams();
  const [me, setMe] = useState(null);           // { user_id, user_role, permissions, scope_units, led_clouds, assign_policy, role_changed }
  const [catalog, setCatalog] = useState(null); // /api/identity/roles
  const [pool, setPool] = useState(null);
  const [notice, setNotice] = useState(null);
  const [stepUpRequest, setStepUpRequest] = useState(null);   // { message, resolve }

  const permissions = me?.permissions || [];
  const scopeUnits = me?.scope_units ?? null;
  const assignPolicy = me?.assign_policy ?? null;
  const ledClouds = me?.led_clouds || [];
  // Phạm vi quản trị (không phải Quản trị toàn tổ chức): Quản trị Đơn vị và/hoặc Trưởng nhóm phân vùng Projects
  const scopeNotice = Array.isArray(scopeUnits) && (scopeUnits.length > 0 || ledClouds.length > 0) && [
    scopeUnits.length > 0 && `Bạn là Quản trị Đơn vị: ${scopeUnits.join(', ')}. Bạn quản trị người dùng có vai trò thuộc đơn vị này và cấp vai trò cho người dùng mới gia nhập (chỉ có vai trò Khách – visitor).`,
    ledClouds.length > 0 && `Bạn là Trưởng nhóm của ${ledClouds.map(c => `${c.name} (${c.key})`).join(', ')}: bạn đổi được vai trò của ${me.scope_members_count} thành viên trong các phân vùng này, với vai trò không cao hơn vai trò "${me.user_role}" của bạn.`,
    'Bạn chỉ thấy các phân vùng mình tham gia; nhật ký chỉ gồm thao tác của bạn.',
  ].filter(Boolean).join(' ');
  const tabs = TABS.filter(t => (!t.permission || permissions.includes(t.permission)) && (!compact || t.key === 'me'));
  const requested = searchParams.get('tab');
  const active = tabs.find(t => t.key === requested)?.key || tabs[0]?.key || 'me';
  const unitFilter = searchParams.get('unit') || '';
  const setUnitFilter = (unit) => setSearchParams(unit ? { tab: 'users', unit } : { tab: 'users' });

  // api.js gọi handler này khi gặp HTTP 428; Promise trả true khi người dùng đã xác nhận PassCode
  useEffect(() => {
    setStepUpHandler((message) => new Promise(resolve => setStepUpRequest({ message, resolve })));
    return () => setStepUpHandler(null);
  }, []);

  const finishStepUp = (confirmed) => {
    stepUpRequest?.resolve(confirmed);
    setStepUpRequest(null);
  };

  const loadCatalog = useCallback(async () => {
    // Danh mục đơn vị (ou) đi kèm danh mục vai trò: gợi ý đơn vị khi gán vai trò, bộ lọc người dùng theo đơn vị
    const [roles, poolRes, units] = await Promise.all([identityAPI.getRoles(), identityAPI.getAccountPool(), identityAPI.listUnits()]);
    if (Array.isArray(roles?.roles)) setCatalog({ ...roles, units: Array.isArray(units?.units) ? units.units : [] });
    if (typeof poolRes?.free === 'number') setPool(poolRes);
  }, []);

  useEffect(() => {
    identityAPI.getMyPermissions()
      .then(res => {
        if (!Array.isArray(res?.permissions)) { setNotice({ type: 'error', text: res?.detail || 'Không xác định được quyền của bạn.' }); return; }
        setMe(res);
        if (res.permissions.includes('identity.users.read')) loadCatalog().catch(() => {});
      })
      .catch(() => setNotice({ type: 'error', text: 'Không kết nối được AI Gateway.' }));
  }, [loadCatalog]);

  const refreshCatalog = () => loadCatalog().catch(() => {});

  return (
    <div className="w-screen h-app flex flex-col bg-app text-fg font-sans antialiased overflow-hidden">
      <header className="h-14 border-b border-line bg-panel px-6 max-md:px-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={() => navigate('/')} aria-label="Về AI Workspace" className="p-1.5 rounded-lg hover:bg-hover text-fg-muted hover:text-fg-strong transition-all">
            <ArrowLeft size={16} />
          </button>
          <span className="text-sm font-bold uppercase tracking-wider text-fg truncate">
            {compact ? 'Tôi' : permissions.includes('identity.users.read') ? 'Quản trị Định danh' : 'Hồ sơ Định danh'}
          </span>
          {catalog && <span className="hidden md:inline text-xs text-fg-muted truncate">{catalog.org_name}</span>}
        </div>
        {pool && scopeUnits === null && (
          <div className="hidden sm:flex items-center gap-3 text-[11px] font-mono text-fg-muted">
            <span><b className="text-emerald-600 dark:text-emerald-400">{pool.active}</b> hoạt động</span>
            <span><b className="text-amber-600 dark:text-amber-400">{pool.inactive}</b> chưa có PassCode</span>
            {pool.suspended > 0 && <span><b className="text-rose-600 dark:text-rose-400">{pool.suspended}</b> tạm khóa</span>}
            <span><b className="text-fg">{pool.free}</b> tài khoản trống</span>
          </div>
        )}
      </header>

      {tabs.length > 1 && <nav className="border-b border-line bg-panel px-6 flex gap-1 shrink-0 overflow-x-auto" role="tablist">
        {tabs.map(t => (
          <button key={t.key} role="tab" aria-selected={active === t.key} onClick={() => setSearchParams({ tab: t.key })}
            className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold border-b-2 -mb-px whitespace-nowrap transition-colors ${active === t.key ? 'border-blue-600 text-fg-strong' : 'border-transparent text-fg-muted hover:text-fg'}`}>
            <t.icon size={13} />{t.label}
          </button>
        ))}
      </nav>}

      <main className="flex-1 overflow-y-auto p-6 max-md:p-4 flex flex-col gap-4">
        <Notice notice={notice} onClose={() => setNotice(null)} />
        {me?.role_changed && (
          <Notice notice={{ type: 'info', text: `Vai trò của bạn trên OpenLDAP hiện là "${me.user_role}" (khác lúc đăng nhập). Đăng nhập lại để Workspace áp dụng vai trò mới.` }} />
        )}
        {scopeNotice && active !== 'me' && <Notice notice={{ type: 'info', text: scopeNotice }} />}
        {me && active === 'users' && <UsersPanel catalog={catalog} permissions={permissions} actorId={me.user_id} scopeUnits={scopeUnits} assignPolicy={assignPolicy} pool={pool} onCatalogChanged={refreshCatalog} unit={unitFilter} onUnitChange={setUnitFilter} />}
        {me && active === 'clouds' && <CloudsPanel />}
        {me && active === 'units' && <UnitsPanel onOpenUnit={setUnitFilter} />}
        {me && active === 'roles' && <RolesPanel catalog={catalog} />}
        {me && active === 'import' && <ImportPanel onChanged={refreshCatalog} />}
        {me && active === 'invites' && <InvitesPanel />}
        {me && active === 'audit' && <AuditPanel />}
        {/* Giao diện (và Đăng xuất khi ở giao diện gọn): đầu trang trên điện thoại, cuối trang trên màn hình rộng */}
        {active === 'me' && compact && <CompactSettings />}
        {me && active === 'me' && <MyProfilePanel sharedVisitor={me.user_id === SHARED_VISITOR_UID} />}
        {active === 'me' && !compact && <CompactSettings />}
      </main>

      {stepUpRequest && <StepUpDialog request={stepUpRequest} minutes={me?.step_up_minutes || 10} onDone={finishStepUp} />}
    </div>
  );
}
