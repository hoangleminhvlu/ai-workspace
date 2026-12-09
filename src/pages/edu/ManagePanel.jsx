// Quản lý lớp của một môn trong học kỳ: sĩ số / trạng thái lớp, danh sách lớp, xếp SV (đăng ký Môn đang chờ hoặc theo mã),
// đăng ký giảng dạy, người giám sát. Môn được quản lý: Quản trị đào tạo – mọi môn; Trưởng Bộ môn – môn của Bộ môn;
// người giám sát – môn mình giám sát. Xếp vượt sĩ số / trùng lịch và đổi học kỳ chỉ Quản trị đào tạo.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Save, Shuffle, UserCheck, UserPlus, Users } from 'lucide-react';
import { eduAPI } from '../../services/api';
import { Button, Field, Notice, Section, controlCls, inputCls } from '../identity/shared';
import { CLASS_STATUS_LABEL, KIND_LABEL, formatDateTime, groupLectures, scheduleText, splitOwnerIds } from './utils';
import RosterModal from './RosterModal';

function ClassRow({ c, onSaved, onRoster }) {
  const [capacity, setCapacity] = useState(c.capacity ?? '');
  const [status, setStatus] = useState(c.status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dirty = String(capacity) !== String(c.capacity ?? '') || status !== c.status;
  const save = async () => {
    const patch = {};
    if (String(capacity) !== String(c.capacity ?? '')) patch.capacity = capacity === '' ? null : Number(capacity);
    if (status !== c.status) patch.status = status;
    setBusy(true);
    const res = await eduAPI.updateClass(c.class_code, patch);
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setError(res?.detail || 'Không lưu được.'); return; }
    setError('');
    onSaved();
  };
  return (
    // Điện thoại: dòng hiển thị thành thẻ (tiêu đề cột ẩn, ô nhập có nhãn); giữ một dòng để không tách trạng thái đang sửa
    <tr className="border-t border-line align-top max-sm:flex max-sm:flex-wrap max-sm:items-end max-sm:gap-x-3 max-sm:gap-y-2 max-sm:py-3">
      <td className="p-2 font-mono whitespace-nowrap max-sm:p-0 max-sm:flex-1 max-sm:min-w-0 max-sm:whitespace-normal max-sm:break-all">{c.class_code}<span className="block text-[12px] sm:text-[10px] text-fg-muted font-sans">{KIND_LABEL[c.kind]}</span></td>
      <td className="p-2 text-fg-muted min-w-[12rem] max-sm:p-0 max-sm:min-w-0 max-sm:basis-full max-sm:order-1">{scheduleText(c.schedule)}</td>
      <td className="p-2 whitespace-nowrap max-sm:p-0 max-sm:self-start"><span className="sm:hidden text-fg-muted">SV </span>{c.enrolled}</td>
      <td className="p-2 max-sm:p-0 max-sm:order-2">
        <span className="sm:hidden block text-[12px] text-fg-subtle mb-1">Sĩ số</span>
        <input type="number" min={1} max={2000} value={capacity} onChange={e => setCapacity(e.target.value)} placeholder="chưa có"
          aria-label={`Sĩ số ${c.class_code}`} className={`${controlCls} w-24 py-1 max-sm:py-2.5`} />
      </td>
      <td className="p-2 max-sm:p-0 max-sm:order-2">
        <span className="sm:hidden block text-[12px] text-fg-subtle mb-1">Trạng thái</span>
        <select value={status} onChange={e => setStatus(e.target.value)} aria-label={`Trạng thái ${c.class_code}`} className={`${controlCls} py-1 max-sm:py-2.5`}>
          {Object.entries(CLASS_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {error && <span className="block text-[12px] sm:text-[10px] text-red-600 dark:text-red-400 mt-1">{error}</span>}
      </td>
      <td className="p-2 whitespace-nowrap max-sm:p-0 max-sm:order-2 max-sm:ml-auto">
        <div className="flex gap-1.5">
          <Button variant="primary" icon={Save} busy={busy} disabled={!dirty} onClick={save} aria-label={`Lưu ${c.class_code}`} />
          <Button icon={Users} onClick={() => onRoster(c)}>Danh sách</Button>
        </div>
      </td>
    </tr>
  );
}

function PlaceResult({ result }) {
  if (!result) return null;
  const placed = result.placed || [];
  const failed = result.failed || [];
  const unchanged = placed.filter(p => p.unchanged).length;
  return (
    <div className="text-[14px] sm:text-xs flex flex-col gap-1">
      <span className="text-emerald-700 dark:text-emerald-400">Đã xếp {placed.length - unchanged} SV{unchanged ? ` (${unchanged} đã có lớp)` : ''}.</span>
      {placed.flatMap(p => (p.forced || []).map(f => <span key={`${p.owner_id}${f}`} className="text-amber-600 dark:text-amber-400">{p.owner_id}: {f}</span>))}
      {failed.map(f => <span key={f.owner_id} className="text-red-600 dark:text-red-400">{f.owner_id}: {f.reason}</span>)}
      {(result.warnings || []).map(w => <span key={w} className="text-amber-600 dark:text-amber-400">{w}</span>)}
    </div>
  );
}

function ClassPicker({ classes, lecture, lab, onChange }) {
  const groups = groupLectures(classes);
  const chosen = groups.find(g => g.lecture.class_code === lecture);
  return (
    <div className="flex flex-wrap gap-2 max-sm:basis-full">
      <select value={lecture} onChange={e => onChange(e.target.value, '')} className={`${controlCls} max-sm:w-full max-sm:min-w-0`} aria-label="Lớp lý thuyết">
        <option value="">Tự chia (lớp có sĩ số, còn nhiều chỗ)</option>
        {groups.map(g => <option key={g.lecture.class_code} value={g.lecture.class_code}>{g.lecture.class_code} – {g.lecture.enrolled}/{g.lecture.capacity ?? '?'}</option>)}
      </select>
      {chosen?.labs.length > 0 && (
        <select value={lab} onChange={e => onChange(lecture, e.target.value)} className={`${controlCls} max-sm:w-full max-sm:min-w-0`} aria-label="Nhóm thực hành">
          <option value="">Chọn nhóm TH…</option>
          {chosen.labs.map(l => <option key={l.class_code} value={l.class_code}>{l.class_code} – {l.enrolled}/{l.capacity ?? '?'}</option>)}
        </select>
      )}
    </div>
  );
}

const EMPTY = { requests: [], names: {} };

export default function ManagePanel({ term, me, info }) {
  const isAdmin = Boolean(info?.can_manage);
  const [termCourses, setTermCourses] = useState(null);
  const [course, setCourse] = useState('');
  const [q, setQ] = useState('');
  const [classes, setClasses] = useState([]);
  const [requests, setRequests] = useState(EMPTY);
  const [teach, setTeach] = useState(EMPTY);
  const [sups, setSups] = useState({ supervisors: [], names: {} });
  const [supText, setSupText] = useState('');
  const [roster, setRoster] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [picked, setPicked] = useState([]);
  const [target, setTarget] = useState({ lecture: '', lab: '' });
  const [manual, setManual] = useState('');
  const [manualTarget, setManualTarget] = useState({ lecture: '', lab: '' });
  const [force, setForce] = useState(false);

  useEffect(() => {
    let alive = true;
    setTermCourses(null);
    setCourse('');
    if (term) eduAPI.termCourses(term).then(res => { if (alive) setTermCourses(Array.isArray(res?.courses) ? res.courses : []); });
    return () => { alive = false; };
  }, [term]);

  // Môn được quản lý trong học kỳ
  const scope = useMemo(() => {
    const all = termCourses || [];
    if (isAdmin) return all;
    const supervised = new Set((me.classes || []).filter(c => c.term_id === term && c.role === 'supervisor').map(c => c.course_id));
    const depts = new Set(me.departments || []);
    return all.filter(c => supervised.has(c.course_id) || (c.department && depts.has(c.department)));
  }, [termCourses, isAdmin, me, term]);
  const current = scope.find(c => c.course_id === course);
  useEffect(() => { if (scope.length === 1 && !course) setCourse(scope[0].course_id); }, [scope, course]);
  const canEditSupervisors = isAdmin || Boolean(current?.department && (me.departments || []).includes(current.department));

  const loadCourse = useCallback(async (courseId) => {
    if (!courseId) return;
    const [cls, req, tr, sp] = await Promise.all([
      eduAPI.classes({ term, course: courseId, limit: 200 }),
      eduAPI.courseRequests({ term, course: courseId, status: 'requested' }),
      eduAPI.teachRequests(term),
      eduAPI.supervisors(term, courseId),
    ]);
    setClasses(Array.isArray(cls?.classes) ? cls.classes : []);
    setRequests(req?.status === 'SUCCESS' ? req : EMPTY);
    setTeach(tr?.status === 'SUCCESS' ? { ...tr, requests: tr.requests.filter(r => r.course_id === courseId) } : EMPTY);
    setSups(sp?.status === 'SUCCESS' ? sp : { supervisors: [], names: {} });
    setSupText(sp?.status === 'SUCCESS' ? sp.supervisors.join(', ') : '');
    setPicked([]);
  }, [term]);

  useEffect(() => {
    setResult(null);
    setTarget({ lecture: '', lab: '' });
    setManualTarget({ lecture: '', lab: '' });
    if (course) loadCourse(course);
  }, [course, loadCourse]);

  const run = async (call, ok) => {
    setBusy(true);
    const res = await call();
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Thao tác không thành công.' }); return null; }
    setNotice(ok ? { type: 'success', text: ok } : null);
    await loadCourse(course);
    return res;
  };
  const place = async (body) => {
    const res = await run(() => eduAPI.place({ term_id: term, course_id: course, ...body }));
    if (res) setResult(res);
  };
  const approveTeach = async (req) => {
    const ro = await eduAPI.roster(req.class_code);
    const staff = ro?.status === 'SUCCESS' ? ro.staff.map(s => s.owner_id) : [];
    await run(() => eduAPI.setTeachers(req.class_code, [...staff, req.owner_id]),
      `Đã phân công ${req.owner_id} ${staff.length ? 'cùng dạy' : 'phụ trách'} lớp ${req.class_code}.`);
  };

  const filtered = scope.filter(c => !q || `${c.course_id} ${c.name}`.toLowerCase().includes(q.toLowerCase()));
  const lectures = groupLectures(classes);
  const needsLab = (t) => Boolean(t.lecture) && lectures.find(g => g.lecture.class_code === t.lecture)?.labs.length > 0 && !t.lab;

  if (termCourses && !scope.length) {
    return <p className="text-[14px] sm:text-xs text-fg-muted">Bạn không quản lý môn nào trong học kỳ này{(me.departments || []).length ? ` (Bộ môn ${me.departments.join(', ')} chưa có môn mở, hoặc môn chưa được gán Bộ môn)` : ''}.</p>;
  }

  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-52 max-sm:w-full"><input value={q} onChange={e => setQ(e.target.value)} placeholder="Lọc mã, tên môn" className={inputCls} /></div>
        <select value={course} onChange={e => setCourse(e.target.value)} className={`${controlCls} min-w-[18rem] max-sm:min-w-0 max-sm:w-full`} aria-label="Chọn môn">
          <option value="">{termCourses ? `Chọn môn (${filtered.length})…` : 'Đang tải…'}</option>
          {filtered.map(c => <option key={c.course_id} value={c.course_id}>{c.course_id} – {c.name}{c.department ? ` [${c.department}]` : ''}</option>)}
        </select>
        {course && <Button icon={RefreshCw} onClick={() => loadCourse(course)} className="max-sm:flex-1">Tải lại</Button>}
        {(me.departments || []).length > 0 && <span className="text-[13px] sm:text-[11px] text-fg-muted">Trưởng Bộ môn: {me.departments.join(', ')}</span>}
      </div>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {termCourses && !current && <p className="text-[14px] sm:text-xs text-fg-muted">Chọn một môn để xem Lớp HP, sĩ số, đăng ký Môn chờ xếp lớp, đăng ký dạy và người giám sát.</p>}
      {current && (
        <>
          <Section title={`Lớp Học phần của ${current.name || current.course_id} (${classes.length})`}>
            <p className="text-[13px] sm:text-[11px] text-fg-muted">Lớp chưa có sĩ số thì sinh viên chưa tự đăng ký được (vẫn xếp lớp được).</p>
            <div className="overflow-x-auto">
              <table className="w-full text-[14px] sm:text-xs max-sm:block">
                <thead className="text-fg-muted text-left max-sm:hidden">
                  <tr><th className="p-2">Lớp</th><th className="p-2">Thời khóa biểu</th><th className="p-2">SV</th><th className="p-2">Sĩ số</th><th className="p-2">Trạng thái</th><th className="p-2" /></tr>
                </thead>
                <tbody className="max-sm:block">
                  {classes.map(c => <ClassRow key={`${c.class_code}-${c.capacity}-${c.status}-${c.enrolled}`} c={c} onSaved={() => loadCourse(course)} onRoster={setRoster} />)}
                </tbody>
              </table>
            </div>
          </Section>

          <Section title={`Đăng ký Môn chờ xếp lớp (${requests.requests.length})`} icon={Shuffle}>
            {requests.requests.length === 0 ? <p className="text-[14px] sm:text-xs text-fg-muted">Không có sinh viên chờ xếp lớp.</p> : (
              <>
                <div className="max-h-72 sm:max-h-56 overflow-y-auto overscroll-contain border border-line rounded-lg">
                  {requests.requests.map(r => (
                    <label key={r.owner_id} className="flex max-sm:flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2.5 sm:py-1.5 text-[14px] sm:text-xs border-b border-line last:border-0">
                      <input type="checkbox" className="w-5 h-5 sm:w-auto sm:h-auto" checked={picked.includes(r.owner_id)}
                        onChange={e => setPicked(p => (e.target.checked ? [...p, r.owner_id] : p.filter(x => x !== r.owner_id)))} />
                      <span className="font-mono">{r.owner_id}</span><span>{requests.names?.[r.owner_id] || ''}</span>
                      <span className="ml-auto text-fg-subtle text-[12px] sm:text-xs">{formatDateTime(r.requested_at)}</span>
                    </label>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ClassPicker classes={classes} lecture={target.lecture} lab={target.lab} onChange={(lecture, lab) => setTarget({ lecture, lab })} />
                  <Button variant="primary" icon={Shuffle} busy={busy} className="max-sm:basis-full" disabled={needsLab(target) || (Boolean(target.lecture) && !picked.length)}
                    onClick={() => place(target.lecture
                      ? { owner_ids: picked, class_code: target.lecture, lab_code: target.lab }
                      : picked.length ? { owner_ids: picked } : {})}>
                    {target.lecture ? `Xếp ${picked.length} SV vào lớp đã chọn` : picked.length ? `Tự chia ${picked.length} SV đã chọn` : 'Tự chia tất cả'}
                  </Button>
                </div>
              </>
            )}
            <PlaceResult result={result} />
          </Section>

          <Section title="Xếp sinh viên theo mã định danh" icon={UserPlus}>
            <Field label="Mã định danh (OwnerID), cách nhau bởi dấu phẩy, khoảng trắng hoặc xuống dòng">
              <textarea rows={2} value={manual} onChange={e => setManual(e.target.value)} className={inputCls} placeholder="SV001, SV002" />
            </Field>
            <div className="flex flex-wrap items-center gap-2">
              <ClassPicker classes={classes} lecture={manualTarget.lecture} lab={manualTarget.lab} onChange={(lecture, lab) => setManualTarget({ lecture, lab })} />
              {isAdmin && manualTarget.lecture && (
                <label className="flex items-center gap-2 sm:gap-1.5 min-h-11 sm:min-h-0 text-[14px] sm:text-xs text-fg-muted" title="Chỉ Quản trị đào tạo; có ghi nhật ký">
                  <input type="checkbox" className="w-5 h-5 shrink-0 sm:w-auto sm:h-auto" checked={force} onChange={e => setForce(e.target.checked)} />Cho phép vượt sĩ số / trùng lịch
                </label>
              )}
              <Button variant="primary" icon={UserPlus} busy={busy} className="max-sm:basis-full" disabled={!splitOwnerIds(manual).length || needsLab(manualTarget)}
                onClick={() => place({ owner_ids: splitOwnerIds(manual), class_code: manualTarget.lecture, lab_code: manualTarget.lab,
                  force: Boolean(force && manualTarget.lecture) })}>
                Xếp lớp
              </Button>
            </div>
          </Section>

          <Section title={`Đăng ký giảng dạy (${teach.requests.length})`} icon={UserCheck}>
            {teach.requests.length === 0 && <p className="text-[14px] sm:text-xs text-fg-muted">Không có giảng viên đăng ký dạy môn này.</p>}
            {teach.requests.map(r => (
              <div key={`${r.class_code}-${r.owner_id}`} className="flex flex-wrap items-center gap-2 text-[14px] sm:text-xs">
                <span className="font-mono">{r.class_code}</span>
                <span>{teach.names?.[r.owner_id] || r.owner_id} <span className="font-mono text-fg-muted">({r.owner_id})</span></span>
                {r.note && <span className="text-fg-muted italic">“{r.note}”</span>}
                <Button icon={UserCheck} busy={busy} onClick={() => approveTeach(r)}>Phân công</Button>
              </div>
            ))}
          </Section>

          <Section title="Giám sát học vụ của môn trong học kỳ">
            <p className="text-[14px] sm:text-xs">
              {sups.supervisors.length ? sups.supervisors.map(o => `${sups.names?.[o] || o} (${o})`).join(', ') : 'Chưa có người giám sát.'}
            </p>
            {canEditSupervisors && (
              <div className="flex gap-2">
                <input value={supText} onChange={e => setSupText(e.target.value)} className={inputCls} placeholder="GV001, GV002" aria-label="Người giám sát" />
                <Button variant="primary" icon={Save} busy={busy}
                  onClick={() => run(() => eduAPI.setSupervisors(term, course, splitOwnerIds(supText)), 'Đã lưu người giám sát.')}>Lưu</Button>
              </div>
            )}
          </Section>
        </>
      )}
      {roster && (
        <RosterModal classCode={roster.class_code} title={`${roster.class_code} – ${current?.name || ''}`} canManage
          onClose={() => setRoster(null)} onChanged={() => loadCourse(course)} />
      )}
    </div>
  );
}
