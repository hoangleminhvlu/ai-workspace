// Đăng ký học phần (SV): tự chọn Lớp HP + nhóm TH theo Thời khóa biểu, hoặc đăng ký Môn để được xếp lớp. Chỉ trong thời hạn
// đăng ký do Quản trị đào tạo nhập; lớp chưa có sĩ số chưa nhận đăng ký. AI Platform kiểm tra lại mọi quy tắc trong một giao
// dịch (sĩ số, nhóm TH, một lớp mỗi môn, trùng lịch, khóa áp dụng) – cảnh báo trùng lịch ở đây chỉ để báo trước.
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ClipboardCheck, LogOut, Search, Send, X } from 'lucide-react';
import { eduAPI } from '../../services/api';
import { Button, Notice, inputCls } from '../identity/shared';
import { classesClash, formatDateTime, groupLectures, scheduleText, seatsText } from './utils';

function ClassOption({ c, checked, onChange, name, disabled, clash }) {
  const full = c.capacity != null && c.seats_left === 0;
  const closed = c.status !== 'open' || c.capacity == null;
  return (
    <label className={`flex items-start gap-2.5 sm:gap-2 p-3 sm:p-2 rounded-lg border text-[14px] sm:text-xs ${checked ? 'border-blue-500 bg-blue-600/5' : 'border-line'} ${disabled || full || closed ? 'opacity-60' : 'cursor-pointer hover:bg-hover'}`}>
      <input type="radio" name={name} checked={checked} disabled={disabled || full || closed} onChange={onChange} className="mt-0.5 w-5 h-5 sm:w-auto sm:h-auto shrink-0" />
      <span className="flex-1 min-w-0">
        <span className="font-mono font-semibold text-fg-strong max-sm:break-all">{c.class_code}</span>
        <span className="block text-fg-muted max-sm:break-words">{scheduleText(c.schedule)}</span>
        {clash && <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400"><AlertTriangle size={13} className="shrink-0 sm:w-[11px] sm:h-[11px]" />Trùng lịch với {clash}</span>}
      </span>
      <span className={`shrink-0 text-[12px] sm:text-[11px] ${full ? 'text-red-600 dark:text-red-400' : 'text-fg-muted'}`}>
        {c.capacity == null ? 'Chưa mở' : full ? 'Đủ sĩ số' : seatsText(c)}
      </span>
    </label>
  );
}

function CourseRow({ course, term, open, mine, others, pending, canRegister, onToggle, onDone }) {
  const [classes, setClasses] = useState(null);
  const [lecture, setLecture] = useState('');
  const [lab, setLab] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = async () => {
    const res = await eduAPI.classes({ term, course: course.course_id, limit: 200 });
    if (Array.isArray(res?.classes)) setClasses(res.classes); else setNotice({ type: 'error', text: res?.detail || 'Không tải được Lớp HP.' });
  };
  const toggle = () => { onToggle(); if (!open && !classes) load(); };
  const groups = useMemo(() => groupLectures(classes || []), [classes]);
  const chosen = groups.find(g => g.lecture.class_code === lecture);
  const clashOf = (c) => others.find(o => classesClash(c, o))?.class_code;

  const run = async (call, ok) => {
    setBusy(true);
    const res = await call();
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Thao tác không thành công.' }); return; }
    setNotice({ type: 'success', text: ok });
    await load();
    onDone();
  };

  return (
    <div className="border border-line rounded-xl bg-card">
      {/* Điện thoại: tên môn, mã môn, khóa xếp thành từng dòng; trạng thái đăng ký xuống dòng dưới */}
      <button onClick={toggle} className="w-full flex flex-wrap sm:flex-nowrap items-center gap-x-2 gap-y-1 px-3 sm:px-4 py-3 sm:py-2.5 text-left">
        {open ? <ChevronDown size={16} className="shrink-0 sm:w-3.5 sm:h-3.5" /> : <ChevronRight size={16} className="shrink-0 sm:w-3.5 sm:h-3.5" />}
        <span className="flex-1 min-w-0">
          <span className="max-sm:block text-[15px] sm:text-xs font-semibold text-fg-strong">{course.name || course.course_id}</span>
          <span className="max-sm:block sm:ml-2 text-[12px] sm:text-[11px] font-mono text-fg-muted">{course.course_id} · {course.credits ?? '–'} TC · {course.class_count} lớp</span>
          {course.cohorts?.length > 0 && <span className="max-sm:block sm:ml-2 text-[12px] sm:text-[11px] text-fg-subtle">Khóa {course.cohorts.join(', ')}</span>}
        </span>
        {mine.length > 0 && <span className="flex items-center gap-1 text-[12px] sm:text-[11px] text-emerald-600 dark:text-emerald-400 max-sm:basis-full max-sm:pl-6 max-sm:break-all"><CheckCircle2 size={12} className="shrink-0" />{mine.join(' + ')}</span>}
        {!mine.length && pending && <span className="text-[12px] sm:text-[11px] text-amber-600 dark:text-amber-400 max-sm:basis-full max-sm:pl-6">Chờ xếp lớp</span>}
      </button>
      {open && (
        <div className="px-3 sm:px-4 pb-4 flex flex-col gap-3">
          <Notice notice={notice} onClose={() => setNotice(null)} />
          {!classes ? <p className="text-[14px] sm:text-xs text-fg-muted">Đang tải…</p> : (
            <>
              <div className="grid gap-2 md:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <span className="text-[13px] sm:text-[11px] font-semibold text-fg-muted">Lớp lý thuyết</span>
                  {groups.map(g => (
                    <ClassOption key={g.lecture.class_code} c={g.lecture} name={`lec-${course.course_id}`} checked={lecture === g.lecture.class_code}
                      disabled={!canRegister} clash={clashOf(g.lecture)} onChange={() => { setLecture(g.lecture.class_code); setLab(''); }} />
                  ))}
                  {!groups.length && <span className="text-[14px] sm:text-xs text-fg-muted">Môn chưa có lớp.</span>}
                </div>
                {chosen?.labs.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[13px] sm:text-[11px] font-semibold text-fg-muted">Nhóm thực hành của lớp {chosen.lecture.class_code}</span>
                    {chosen.labs.map(l => (
                      <ClassOption key={l.class_code} c={l} name={`lab-${course.course_id}`} checked={lab === l.class_code}
                        disabled={!canRegister} clash={clashOf(l)} onChange={() => setLab(l.class_code)} />
                    ))}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2 max-sm:[&>*]:flex-1">
                <Button variant="primary" icon={ClipboardCheck} busy={busy}
                  disabled={!canRegister || !lecture || (chosen?.labs.length > 0 && !lab)}
                  onClick={() => run(() => eduAPI.enroll(lecture, lab), mine.length ? 'Đã đổi lớp.' : 'Đã đăng ký lớp.')}>
                  {mine.length ? 'Đổi sang lớp đã chọn' : 'Đăng ký lớp đã chọn'}
                </Button>
                {mine.length > 0 && (
                  <Button variant="ghostDanger" icon={LogOut} busy={busy} disabled={!canRegister}
                    onClick={() => window.confirm(`Rút khỏi môn ${course.course_id} (${mine.join(', ')})?`) && run(() => eduAPI.withdraw(term, course.course_id), 'Đã rút môn.')}>
                    Rút môn
                  </Button>
                )}
                {!mine.length && !pending && (
                  <Button icon={Send} busy={busy} disabled={!canRegister} title="Không chọn được lớp (ngoài khóa áp dụng, lớp đầy...): đăng ký Môn để được xếp lớp"
                    onClick={() => run(() => eduAPI.requestCourse(term, course.course_id), 'Đã đăng ký Môn, chờ xếp lớp.')}>
                    Đăng ký Môn (chờ xếp lớp)
                  </Button>
                )}
                {!mine.length && pending && (
                  <Button icon={X} busy={busy} disabled={!canRegister}
                    onClick={() => run(() => eduAPI.cancelRequest(term, course.course_id), 'Đã hủy đăng ký Môn.')}>
                    Hủy đăng ký Môn
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function RegisterPanel({ term, termInfo, me, onChanged }) {
  const [courses, setCourses] = useState(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);

  useEffect(() => {
    let alive = true;
    setCourses(null);
    setOpen('');
    if (term) eduAPI.termCourses(term).then(res => { if (alive) setCourses(Array.isArray(res?.courses) ? res.courses : []); });
    return () => { alive = false; };
  }, [term]);

  const myClasses = (me.classes || []).filter(c => c.term_id === term && c.role === 'student');
  const mineOf = (courseId) => myClasses.filter(c => c.course_id === courseId).map(c => c.class_code).sort();
  const pendingOf = (courseId) => (me.course_requests || []).some(r => r.term_id === term && r.course_id === courseId && r.status === 'requested');
  const canRegister = Boolean(termInfo?.registration_open);
  const list = (courses || []).filter(c => (!q || `${c.course_id} ${c.name}`.toLowerCase().includes(q.toLowerCase()))
    && (!onlyMine || mineOf(c.course_id).length || pendingOf(c.course_id)));

  return (
    <div className="flex flex-col gap-3">
      {termInfo && (canRegister ? (
        <Notice notice={{ type: 'success', text: `Đang trong thời hạn đăng ký học phần: ${formatDateTime(termInfo.reg_start)} – ${formatDateTime(termInfo.reg_end)}.` }} />
      ) : (
        <Notice notice={{ type: 'info', text: termInfo.reg_start && termInfo.reg_end
          ? `Ngoài thời hạn đăng ký học phần (${formatDateTime(termInfo.reg_start)} – ${formatDateTime(termInfo.reg_end)}). Bạn chỉ xem được danh sách lớp.`
          : 'Học kỳ này chưa mở đăng ký học phần (Quản trị đào tạo chưa nhập thời hạn). Bạn chỉ xem được danh sách lớp.' }} />
      ))}
      {/* Điện thoại: ô tìm kiếm chiếm cả dòng */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative max-sm:basis-full">
          <Search size={16} className="absolute left-3 sm:left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle sm:w-[13px] sm:h-[13px]" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm mã, tên môn" className={`${inputCls} pl-9 sm:pl-8 w-64`} />
        </div>
        <label className="flex items-center gap-1.5 min-h-11 sm:min-h-0 text-[14px] sm:text-xs text-fg-muted">
          <input type="checkbox" className="w-5 h-5 sm:w-auto sm:h-auto" checked={onlyMine} onChange={e => setOnlyMine(e.target.checked)} />Chỉ môn của tôi
        </label>
        <span className="text-[13px] sm:text-[11px] text-fg-subtle">{list.length} môn</span>
      </div>
      {!courses && <p className="text-[14px] sm:text-xs text-fg-muted">Đang tải…</p>}
      {list.map(c => (
        <CourseRow key={c.course_id} course={c} term={term} open={open === c.course_id} canRegister={canRegister}
          mine={mineOf(c.course_id)} pending={pendingOf(c.course_id)}
          others={myClasses.filter(x => x.course_id !== c.course_id)}
          onToggle={() => setOpen(o => (o === c.course_id ? '' : c.course_id))} onDone={onChanged} />
      ))}
    </div>
  );
}
