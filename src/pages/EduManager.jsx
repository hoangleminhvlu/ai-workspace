/**
 * iThunder AI Workspace - Bản Giáo dục (V6.12.06)
 * Lớp Học phần theo Học kỳ: lớp của tôi, Thời khóa biểu, đăng ký học phần (SV), quản lý lớp (Quản trị đào tạo,
 * Trưởng Bộ môn, người giám sát môn), Tốt nghiệp (đề tài, GVHD, Hội đồng), Thực tập (Xưởng thực tập), DevOps Lab (máy chủ Lab, DevOps của SV), Lưu trữ AI-LMS (tệp đã di trú, chỉ đọc), quản trị đào tạo (học kỳ, thời hạn đăng ký, Bộ môn). AI Platform kiểm tra quyền ở
 * từng API (/api/edu/*); trang chỉ ẩn / hiện tab theo vai trò.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Archive, ArrowLeft, Award, BookOpen, Briefcase, CalendarDays, ClipboardList, GraduationCap, Server, Settings2 } from 'lucide-react';
import { eduAPI, setStepUpHandler } from '../services/api';
import { Notice, controlCls } from './identity/shared';
import StepUpDialog from './identity/StepUpDialog';
import { loadEduInfo } from './edu/useEduInfo';
import { STUDENT_ROLES, TERM_STATUS_LABEL, termName } from './edu/utils';
import MyClassesPanel from './edu/MyClassesPanel';
import TimetablePanel from './edu/TimetablePanel';
import RegisterPanel from './edu/RegisterPanel';
import ManagePanel from './edu/ManagePanel';
import AdminPanel from './edu/AdminPanel';
import GraduationPanel from './edu/GraduationPanel';
import InternshipPanel from './edu/InternshipPanel';
import DevOpsPanel from './edu/DevOpsPanel';
import ArchivePanel from './edu/ArchivePanel';

export default function EduManager() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [info, setInfo] = useState(undefined);   // undefined: đang tải; null: không dùng được
  const [me, setMe] = useState(null);
  const [terms, setTerms] = useState([]);
  const [notice, setNotice] = useState(null);
  const [stepUpRequest, setStepUpRequest] = useState(null);

  useEffect(() => {
    setStepUpHandler((message) => new Promise(resolve => setStepUpRequest({ message, resolve })));
    return () => setStepUpHandler(null);
  }, []);

  const reload = useCallback(async () => {
    const [meRes, termsRes] = await Promise.all([eduAPI.me(), eduAPI.terms()]);
    if (meRes?.status === 'SUCCESS') setMe(meRes); else setNotice({ type: 'error', text: meRes?.detail || 'Không tải được lớp của bạn.' });
    if (Array.isArray(termsRes?.terms)) setTerms(termsRes.terms);
  }, []);

  useEffect(() => {
    loadEduInfo().then(res => {
      setInfo(res);
      if (res?.enabled && res.can_read) reload();
    });
  }, [reload]);

  const role = info?.role || '';
  const departments = me?.departments || [];
  const supervises = (me?.classes || []).some(c => c.role === 'supervisor');
  const tabs = useMemo(() => [
    { key: 'mine', label: 'Lớp của tôi', icon: BookOpen, show: true },
    { key: 'timetable', label: 'Thời khóa biểu', icon: CalendarDays, show: true },
    { key: 'register', label: 'Đăng ký học phần', icon: GraduationCap, show: STUDENT_ROLES.includes(role) },
    { key: 'graduation', label: 'Tốt nghiệp', icon: Award, show: true },
    { key: 'internship', label: 'Thực tập', icon: Briefcase, show: true },
    { key: 'devops', label: 'DevOps Lab', icon: Server, show: true },
    { key: 'manage', label: 'Quản lý lớp', icon: ClipboardList, show: Boolean(info?.can_manage || departments.length || supervises) },
    { key: 'archive', label: 'Lưu trữ AI-LMS', icon: Archive, show: Boolean(info?.can_manage || departments.length || supervises || (me?.classes || []).some(c => c.role === 'teacher' || c.role === 'coteacher')) },
    { key: 'admin', label: 'Quản trị đào tạo', icon: Settings2, show: Boolean(info?.can_manage) },
  ].filter(t => t.show), [role, info, departments.length, supervises, me]);
  const active = tabs.find(t => t.key === searchParams.get('tab'))?.key || 'mine';

  const defaultTerm = info?.current_term?.term_id || terms[0]?.term_id || '';
  const term = searchParams.get('term') || defaultTerm;
  const termInfo = terms.find(t => t.term_id === term) || null;
  const setParam = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value); else next.delete(key);
    setSearchParams(next);
  };

  const finishStepUp = (confirmed) => { stepUpRequest?.resolve(confirmed); setStepUpRequest(null); };

  return (
    <div className="w-screen h-app flex flex-col bg-app text-fg font-sans antialiased overflow-hidden pb-safe px-safe">
      <header className="h-header border-b border-line bg-panel px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button onClick={() => navigate('/')} aria-label="Về AI Workspace" className="p-2.5 -ml-1 sm:p-1.5 sm:ml-0 rounded-lg hover:bg-hover text-fg-muted hover:text-fg-strong transition-all">
            <ArrowLeft size={18} className="sm:w-4 sm:h-4" />
          </button>
          <span className="text-base font-semibold text-fg-strong sm:text-sm sm:font-bold sm:uppercase sm:tracking-wider sm:text-fg truncate">Lớp Học phần</span>
        </div>
        {/* Điện thoại: ô chọn học kỳ co lại (tối đa ~nửa thanh tiêu đề), tên học kỳ dài bị cắt */}
        {terms.length > 0 && (
          <label className="flex items-center gap-2 text-[11px] text-fg-muted shrink-0 max-sm:shrink max-sm:min-w-0 max-sm:max-w-[55%]">
            <span className="hidden sm:inline">Học kỳ</span>
            <select value={term} onChange={e => setParam('term', e.target.value)} className={`${controlCls} py-1.5 max-w-[14rem] max-sm:max-w-full max-sm:min-w-0`} aria-label="Chọn học kỳ">
              {terms.map(t => (
                <option key={t.term_id} value={t.term_id}>
                  {termName(t)}{t.status === 'teaching' ? ' (đang dạy)' : t.registration_open ? ' (đang đăng ký)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>

      {info?.enabled && (
        <nav className="border-b border-line bg-panel px-3 sm:px-6 flex gap-1 shrink-0 overflow-x-auto overscroll-x-contain" role="tablist">
          {tabs.map(t => (
            <button key={t.key} role="tab" aria-selected={active === t.key} onClick={() => setParam('tab', t.key)}
              className={`shrink-0 flex items-center gap-1.5 px-3 min-h-11 sm:min-h-0 py-2.5 text-[14px] sm:text-xs font-semibold border-b-2 -mb-px whitespace-nowrap transition-colors ${active === t.key ? 'border-blue-600 text-fg-strong' : 'border-transparent text-fg-muted hover:text-fg'}`}>
              <t.icon size={16} className="sm:w-[13px] sm:h-[13px]" />{t.label}
            </button>
          ))}
        </nav>
      )}

      <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-6 flex flex-col gap-3 sm:gap-4">
        <Notice notice={notice} onClose={() => setNotice(null)} />
        {info === undefined && <p className="text-[14px] sm:text-xs text-fg-muted">Đang tải…</p>}
        {info === null && <Notice notice={{ type: 'error', text: 'Không kết nối được AI Platform, hoặc AI Platform chưa có Bản Giáo dục.' }} />}
        {info && !info.enabled && <Notice notice={{ type: 'info', text: 'AI Platform của Tổ chức không bật Bản Giáo dục (EDITION=edu).' }} />}
        {info?.enabled && !info.can_read && <Notice notice={{ type: 'info', text: 'Vai trò của bạn không được xem danh mục đào tạo.' }} />}
        {termInfo && active !== 'admin' && (
          <p className="text-[13px] sm:text-[11px] text-fg-muted">
            {termName(termInfo)} · {TERM_STATUS_LABEL[termInfo.status] || termInfo.status} · {termInfo.course_count} môn, {termInfo.class_count} lớp
          </p>
        )}
        {me && active === 'mine' && <MyClassesPanel me={me} term={term} navigate={navigate} />}
        {me && active === 'timetable' && <TimetablePanel classes={(me.classes || []).filter(c => c.term_id === term)} term={termInfo} />}
        {me && active === 'register' && <RegisterPanel term={term} termInfo={termInfo} me={me} onChanged={reload} />}
        {me && active === 'graduation' && <GraduationPanel term={term} me={me.owner_id} />}
        {me && active === 'internship' && <InternshipPanel term={term} />}
        {me && active === 'devops' && <DevOpsPanel term={term} />}
        {me && active === 'archive' && <ArchivePanel />}
        {me && active === 'manage' && <ManagePanel term={term} me={me} info={info} />}
        {me && active === 'admin' && <AdminPanel terms={terms} onChanged={reload} />}
      </main>

      {stepUpRequest && <StepUpDialog request={stepUpRequest} minutes={10} onDone={finishStepUp} />}
    </div>
  );
}
