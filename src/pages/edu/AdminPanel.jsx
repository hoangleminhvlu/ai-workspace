// Quản trị đào tạo (EDU_ADMIN_ROLES): trạng thái học kỳ, thời hạn đăng ký học phần (chưa có ngày = chưa mở), gán Môn cho Bộ môn
import React, { useCallback, useEffect, useState } from 'react';
import { Building2, CalendarClock, Save, Search } from 'lucide-react';
import { eduAPI } from '../../services/api';
import { Button, Notice, Section, controlCls, inputCls } from '../identity/shared';
import { TERM_STATUS_LABEL, fromLocalInput, termName, toLocalInput } from './utils';

function TermRow({ t, onSaved }) {
  const [status, setStatus] = useState(t.status);
  const [start, setStart] = useState(toLocalInput(t.reg_start));
  const [end, setEnd] = useState(toLocalInput(t.reg_end));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dirty = status !== t.status || start !== toLocalInput(t.reg_start) || end !== toLocalInput(t.reg_end);
  const save = async () => {
    const patch = {};
    if (status !== t.status) patch.status = status;
    if (start !== toLocalInput(t.reg_start)) patch.reg_start = fromLocalInput(start);
    if (end !== toLocalInput(t.reg_end)) patch.reg_end = fromLocalInput(end);
    setBusy(true);
    const res = await eduAPI.updateTerm(t.term_id, patch);
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setError(res?.detail || 'Không lưu được.'); return; }
    setError('');
    onSaved();
  };
  return (
    // Điện thoại: dòng hiển thị thành thẻ (tiêu đề cột ẩn, ô nhập có nhãn); giữ một dòng để không tách trạng thái đang sửa
    <tr className="border-t border-line align-top max-sm:flex max-sm:flex-wrap max-sm:items-end max-sm:gap-x-3 max-sm:gap-y-2 max-sm:py-3">
      <td className="p-2 whitespace-nowrap max-sm:p-0 max-sm:flex-1"><b>{t.term_id}</b><span className="block text-[12px] sm:text-[10px] text-fg-muted">{termName(t)}</span></td>
      <td className="p-2 whitespace-nowrap text-fg-muted max-sm:p-0 max-sm:self-start">{t.course_count} môn · {t.class_count} lớp</td>
      <td className="p-2 max-sm:p-0 max-sm:basis-full">
        <span className="sm:hidden block text-[12px] text-fg-subtle mb-1">Trạng thái</span>
        <select value={status} onChange={e => setStatus(e.target.value)} className={`${controlCls} py-1 max-sm:py-2.5 max-sm:w-full`} aria-label={`Trạng thái học kỳ ${t.term_id}`}>
          {Object.entries(TERM_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </td>
      <td className="p-2 max-sm:p-0 max-sm:flex-1 max-sm:min-w-[10rem]"><span className="sm:hidden block text-[12px] text-fg-subtle mb-1">Bắt đầu đăng ký</span><input type="datetime-local" value={start} onChange={e => setStart(e.target.value)} className={`${controlCls} py-1 max-sm:py-2.5 max-sm:w-full`} aria-label={`Bắt đầu đăng ký ${t.term_id}`} /></td>
      <td className="p-2 max-sm:p-0 max-sm:flex-1 max-sm:min-w-[10rem]"><span className="sm:hidden block text-[12px] text-fg-subtle mb-1">Kết thúc đăng ký</span><input type="datetime-local" value={end} onChange={e => setEnd(e.target.value)} className={`${controlCls} py-1 max-sm:py-2.5 max-sm:w-full`} aria-label={`Kết thúc đăng ký ${t.term_id}`} /></td>
      <td className="p-2 whitespace-nowrap max-sm:p-0 max-sm:flex-1 max-sm:self-center max-sm:whitespace-normal">
        {t.registration_open
          ? <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Đang mở</span>
          : <span className="text-fg-muted">{t.reg_start && t.reg_end ? 'Ngoài thời hạn' : 'Chưa có ngày'}</span>}
        {error && <span className="block text-[12px] sm:text-[10px] text-red-600 dark:text-red-400 mt-1 max-w-[14rem] whitespace-normal">{error}</span>}
      </td>
      <td className="p-2 max-sm:p-0"><Button variant="primary" icon={Save} busy={busy} disabled={!dirty} onClick={save}>Lưu</Button></td>
    </tr>
  );
}

function CourseDeptRow({ c, onSaved }) {
  const [dept, setDept] = useState(c.department || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true);
    const res = await eduAPI.setDepartment(c.course_id, dept.trim());
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setError(res?.detail || 'Không lưu được.'); return; }
    setError((res.warnings || []).join(' '));
    onSaved();
  };
  return (
    // Điện thoại: dòng hiển thị thành thẻ (tiêu đề cột ẩn)
    <tr className="border-t border-line max-sm:flex max-sm:flex-wrap max-sm:gap-x-2 max-sm:gap-y-1.5 max-sm:py-3">
      <td className="p-2 font-mono max-sm:p-0">{c.course_id}</td>
      <td className="p-2 max-sm:p-0 max-sm:flex-1 max-sm:min-w-0">{c.name}<span className="block text-[12px] sm:text-[10px] text-fg-subtle">{c.category}</span></td>
      <td className="p-2 max-sm:p-0 max-sm:basis-full">
        <div className="flex gap-1.5">
          <input value={dept} onChange={e => setDept(e.target.value)} list="edu-departments" placeholder="Bộ môn" aria-label={`Bộ môn của ${c.course_id}`} className={`${controlCls} py-1 max-sm:py-2.5 w-28 max-sm:w-auto max-sm:flex-1 max-sm:min-w-0`} />
          <Button variant="primary" icon={Save} busy={busy} disabled={dept.trim() === (c.department || '')} onClick={save} aria-label={`Lưu Bộ môn ${c.course_id}`} />
        </div>
        {error && <span className="block text-[12px] sm:text-[10px] text-amber-600 dark:text-amber-400 mt-1">{error}</span>}
      </td>
    </tr>
  );
}

const PAGE = 50;

export default function AdminPanel({ terms, onChanged }) {
  const [allTerms, setAllTerms] = useState(false);
  const shownTerms = allTerms ? terms : terms.filter(t => t.status !== 'archived');
  const hiddenTerms = terms.length - shownTerms.length;
  const [depts, setDepts] = useState([]);
  const [filter, setFilter] = useState('');      // '' = chưa gán; '*' = tất cả; mã Bộ môn
  const [q, setQ] = useState('');
  const [courses, setCourses] = useState({ total: 0, courses: [] });
  const [offset, setOffset] = useState(0);
  const [notice, setNotice] = useState(null);

  const loadDepts = useCallback(() => eduAPI.departments().then(res => setDepts(Array.isArray(res?.departments) ? res.departments : [])), []);
  const loadCourses = useCallback(async () => {
    const params = { q: q.trim(), limit: PAGE, offset };
    if (filter !== '*') params.department = filter;
    const res = await eduAPI.courses(params);
    if (Array.isArray(res?.courses)) setCourses(res); else setNotice({ type: 'error', text: res?.detail || 'Không tải được danh mục môn.' });
  }, [q, filter, offset]);

  useEffect(() => { loadDepts(); }, [loadDepts]);
  useEffect(() => { loadCourses(); }, [loadCourses]);

  const named = depts.filter(d => d.department);
  const unassigned = depts.find(d => !d.department)?.course_count || 0;

  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <Section title="Học kỳ và thời hạn đăng ký học phần" icon={CalendarClock}>
        <p className="text-[13px] sm:text-[11px] text-fg-muted">
          Sinh viên chỉ tự đăng ký, rút lớp, đăng ký Môn trong khoảng thời gian này; chưa nhập ngày thì chưa mở đăng ký.
          Học kỳ "Đã kết thúc" hoặc "Lưu trữ" luôn đóng đăng ký.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-[14px] sm:text-xs max-sm:block">
            <thead className="text-fg-muted text-left max-sm:hidden">
              <tr><th className="p-2">Học kỳ</th><th className="p-2">Danh mục</th><th className="p-2">Trạng thái</th><th className="p-2">Bắt đầu đăng ký</th><th className="p-2">Kết thúc đăng ký</th><th className="p-2">Đăng ký</th><th className="p-2" /></tr>
            </thead>
            <tbody className="max-sm:block">
              {shownTerms.map(t => <TermRow key={`${t.term_id}-${t.status}-${t.reg_start}-${t.reg_end}`} t={t} onSaved={onChanged} />)}
            </tbody>
          </table>
        </div>
        {(hiddenTerms > 0 || allTerms) && (
          <button onClick={() => setAllTerms(v => !v)} className="self-start py-2 -my-2 sm:py-0 sm:my-0 text-[13px] sm:text-[11px] text-blue-600 dark:text-blue-400 hover:underline">
            {allTerms ? 'Ẩn học kỳ lưu trữ' : `Hiện ${hiddenTerms} học kỳ lưu trữ`}
          </button>
        )}
      </Section>

      <Section title="Môn học theo Bộ môn" icon={Building2}>
        <p className="text-[13px] sm:text-[11px] text-fg-muted">
          Trưởng Bộ môn (vai trò manager gắn Bộ môn, vd. manager:CNDL) quản lý mọi môn của Bộ môn: sĩ số, xếp lớp, phân công GV,
          người giám sát; được thêm vào Kho Môn.
        </p>
        <div className="flex flex-wrap gap-1.5 text-[13px] sm:text-[11px]">
          <button onClick={() => { setFilter(''); setOffset(0); }} className={`px-3 py-2 sm:px-2 sm:py-1 rounded-md border ${filter === '' ? 'border-blue-500 text-fg-strong' : 'border-line text-fg-muted'}`}>Chưa gán ({unassigned})</button>
          {named.map(d => (
            <button key={d.department} onClick={() => { setFilter(d.department); setOffset(0); }}
              className={`px-3 py-2 sm:px-2 sm:py-1 rounded-md border ${filter === d.department ? 'border-blue-500 text-fg-strong' : 'border-line text-fg-muted'}`}>{d.department} ({d.course_count})</button>
          ))}
          <button onClick={() => { setFilter('*'); setOffset(0); }} className={`px-3 py-2 sm:px-2 sm:py-1 rounded-md border ${filter === '*' ? 'border-blue-500 text-fg-strong' : 'border-line text-fg-muted'}`}>Tất cả</button>
        </div>
        <datalist id="edu-departments">{named.map(d => <option key={d.department} value={d.department} />)}</datalist>
        <div className="relative w-64 max-sm:w-full">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
          <input value={q} onChange={e => { setQ(e.target.value); setOffset(0); }} placeholder="Tìm mã, tên môn" className={`${inputCls} pl-8`} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[14px] sm:text-xs max-sm:block">
            <thead className="text-fg-muted text-left max-sm:hidden"><tr><th className="p-2">Mã môn</th><th className="p-2">Tên môn</th><th className="p-2">Bộ môn</th></tr></thead>
            <tbody className="max-sm:block">
              {courses.courses.map(c => <CourseDeptRow key={`${c.course_id}-${c.department}`} c={c} onSaved={() => { loadDepts(); loadCourses(); }} />)}
              {!courses.courses.length && <tr className="max-sm:block"><td colSpan={3} className="p-3 text-center text-fg-muted max-sm:block">Không có môn.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="flex max-sm:flex-wrap items-center gap-2 text-[13px] sm:text-[11px] text-fg-muted">
          <Button disabled={offset === 0} onClick={() => setOffset(o => Math.max(0, o - PAGE))}>Trước</Button>
          <span>{courses.total ? `${offset + 1}–${Math.min(offset + PAGE, courses.total)} / ${courses.total}` : '0'}</span>
          <Button disabled={offset + PAGE >= courses.total} onClick={() => setOffset(o => o + PAGE)}>Sau</Button>
          <span className="ml-2 max-sm:ml-0 max-sm:basis-full">Gán hàng loạt: scripts/edu/departments.py (gợi ý theo category, nhập CSV).</span>
        </div>
      </Section>
    </div>
  );
}
