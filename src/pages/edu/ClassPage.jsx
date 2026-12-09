/**
 * iThunder AI Workspace - Bản Giáo dục (V6.12.06): trang một Lớp Học phần (/edu/class/:code)
 * Bài tập (giao, nộp, chấm AI), Thi / Kiểm tra (ca thi, mã đề, giám thị, chấm) và Bảng điểm theo trọng số môn. AI Platform kiểm tra quyền ở từng API (/api/edu/...):
 * GV của lớp, người giám sát môn, Trưởng Bộ môn, Quản trị đào tạo quản lý; SV của lớp nộp bài, xem điểm đã công bố.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ClipboardList, FileCheck2, FolderOpen, MessagesSquare, Sheet } from 'lucide-react';
import { eduAPI, requestOpenDomain, setStepUpHandler } from '../../services/api';
import { Button, Notice } from '../identity/shared';
import StepUpDialog from '../identity/StepUpDialog';
import { RoleBadge } from './MyClassesPanel';
import AssignmentsPanel from './AssignmentsPanel';
import ExamsPanel from './ExamsPanel';
import GradebookPanel from './GradebookPanel';
import { KIND_LABEL, scheduleText } from './utils';

export default function ClassPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = ['grades', 'exams'].includes(searchParams.get('tab')) ? searchParams.get('tab') : 'assignments';
  const [cls, setCls] = useState(null);
  const [me, setMe] = useState(null);
  const [assignments, setAssignments] = useState(null);
  const [grades, setGrades] = useState(null);
  const [exams, setExams] = useState(null);
  const [siblings, setSiblings] = useState([]);
  const [notice, setNotice] = useState(null);
  const [stepUpRequest, setStepUpRequest] = useState(null);

  useEffect(() => {
    setStepUpHandler((message) => new Promise(resolve => setStepUpRequest({ message, resolve })));
    return () => setStepUpHandler(null);
  }, []);

  const loadAssignments = useCallback(async () => {
    const res = await eduAPI.assignments(code);
    if (res?.status === 'SUCCESS') setAssignments(res); else setNotice({ type: 'error', text: res?.detail || 'Không tải được bài tập.' });
  }, [code]);
  const loadGrades = useCallback(async () => {
    const res = await eduAPI.gradebook(code);
    if (res?.status === 'SUCCESS') setGrades(res); else setNotice({ type: 'error', text: res?.detail || 'Không tải được bảng điểm.' });
  }, [code]);

  const loadExams = useCallback(async () => {
    const res = await eduAPI.exams(code);
    if (res?.status === 'SUCCESS') setExams(res); else setNotice({ type: 'error', text: res?.detail || 'Không tải được lịch thi.' });
  }, [code]);

  useEffect(() => {
    eduAPI.classDetail(code).then(res => {
      if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không có Lớp Học phần này.' }); return; }
      setCls(res.class);
      eduAPI.classes({ term: res.class.term_id, course: res.class.course_id, limit: 200 })
        .then(r => setSiblings(Array.isArray(r?.classes) ? r.classes.map(c => c.class_code) : []));
    });
    eduAPI.me().then(res => { if (res?.status === 'SUCCESS') setMe(res); });
  }, [code]);
  useEffect(() => {
    if (tab === 'assignments') loadAssignments(); else if (tab === 'exams') loadExams(); else loadGrades();
  }, [tab, loadAssignments, loadExams, loadGrades]);

  const mine = (me?.classes || []).find(c => c.class_code === code);
  const reload = () => { loadAssignments(); if (tab === 'grades' || grades) loadGrades(); };
  const tabs = [
    { key: 'assignments', label: 'Bài tập', icon: ClipboardList },
    { key: 'exams', label: 'Thi / Kiểm tra', icon: FileCheck2 },
    { key: 'grades', label: 'Bảng điểm', icon: Sheet },
  ];

  return (
    <div className="w-screen h-app flex flex-col bg-app text-fg font-sans antialiased overflow-hidden pb-safe px-safe">
      {/* Tiêu đề nhiều dòng (tên môn, lịch, các nút) nên chỉ chừa tai thỏ bằng pt-safe, không dùng chiều cao cố định h-header.
          Điện thoại: nút Nhóm trao đổi / Kho Dữ liệu xuống dòng riêng, chia đôi bề ngang. */}
      <header className="border-b border-line bg-panel pt-safe shrink-0">
        <div className="min-h-14 px-3 sm:px-6 py-2 flex flex-wrap items-center gap-2 sm:gap-3">
          <button onClick={() => navigate(cls ? `/edu?term=${cls.term_id}` : '/edu')} aria-label="Quay lại Lớp Học phần" className="p-2.5 -ml-1 sm:p-1.5 sm:ml-0 rounded-md text-fg-muted hover:bg-hover"><ArrowLeft size={18} className="sm:w-4 sm:h-4" /></button>
          <div className="min-w-0 flex-1">
            <h1 className="text-base sm:text-sm font-semibold sm:font-bold text-fg-strong truncate">{cls?.course_name || cls?.course_id || code}</h1>
            <p className="text-[12px] sm:text-[11px] text-fg-muted font-mono truncate">{code}{cls ? ` · ${KIND_LABEL[cls.kind] || cls.kind} · ${scheduleText(cls.schedule)}` : ''}</p>
          </div>
          {mine && <RoleBadge role={mine.role} />}
          {mine?.conv_id && <Button icon={MessagesSquare} className="max-sm:flex-1" onClick={() => navigate(`/comm?c=${mine.conv_id}`)}>Nhóm trao đổi</Button>}
          {cls?.cloud_gid && mine && <Button icon={FolderOpen} className="max-sm:flex-1" onClick={() => { requestOpenDomain(`Classes/${cls.cloud_gid}`); navigate('/'); }}>Kho Dữ liệu</Button>}
        </div>
      </header>
      <nav className="border-b border-line bg-panel px-3 sm:px-6 flex gap-1 shrink-0 overflow-x-auto overscroll-x-contain" role="tablist">
        {tabs.map(t => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setSearchParams({ tab: t.key })}
            className={`shrink-0 flex items-center gap-1.5 px-3 min-h-11 sm:min-h-0 py-2.5 text-[14px] sm:text-xs font-semibold border-b-2 -mb-px whitespace-nowrap ${tab === t.key ? 'border-blue-600 text-fg-strong' : 'border-transparent text-fg-muted hover:text-fg'}`}>
            <t.icon size={16} className="sm:w-[13px] sm:h-[13px]" />{t.label}
          </button>
        ))}
      </nav>
      <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-6 flex flex-col gap-3 sm:gap-4">
        <Notice notice={notice} onClose={() => setNotice(null)} />
        {tab === 'assignments' && <AssignmentsPanel classCode={code} data={assignments} siblings={siblings} me={me?.owner_id} onChanged={reload} />}
        {tab === 'exams' && <ExamsPanel classCode={code} data={exams} siblings={siblings} me={me?.owner_id} onChanged={loadExams} />}
        {tab === 'grades' && <GradebookPanel data={grades} onChanged={loadGrades} />}
      </main>
      {stepUpRequest && <StepUpDialog request={stepUpRequest} minutes={10} onDone={(ok) => { stepUpRequest.resolve(ok); setStepUpRequest(null); }} />}
    </div>
  );
}
