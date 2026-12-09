// Thực tập theo Học kỳ: Xưởng thực tập (doanh nghiệp / đơn vị), SV học Lớp HP môn Thực tập đăng ký Xưởng, người hướng dẫn
// DN duyệt + xác nhận + nhận xét (không chấm), GV phụ trách lớp chấm điểm và công bố; báo cáo thực tập lưu riêng.
import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Check, Download, ExternalLink, Eye, EyeOff, Pencil, Plus, Save, Send, Trash2, Undo2, Upload, X } from 'lucide-react';
import { eduAPI } from '../../services/api';
import { Button, Field, Modal, Notice, Section, controlCls, inputCls } from '../identity/shared';
import { INTERN_STATUS_CLS, INTERN_STATUS_LABEL, fileSize, fmtScore, personText, splitOwnerIds } from './utils';

const Badge = ({ status }) => (
  <span className={`shrink-0 px-2 py-0.5 rounded-md border text-[12px] sm:text-[10px] font-semibold ${INTERN_STATUS_CLS[status]}`}>{INTERN_STATUS_LABEL[status]}</span>
);

function Files({ i, canEdit, onChanged, setNotice }) {
  const [key, setKey] = useState(0);
  const download = (f) => eduAPI.download(`/internships/${i.id}/files/${encodeURIComponent(f.name)}`, f.name);
  const upload = async (files) => {
    if (!files.length) return;
    const res = await eduAPI.internFiles(i.id, files);
    setKey(k => k + 1);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không tải lên được.' }); return; }
    onChanged();
  };
  const remove = async (f) => {
    if (!window.confirm(`Xóa tệp ${f.name}?`)) return;
    const res = await eduAPI.removeInternFile(i.id, f.name);
    if (res?.status === 'SUCCESS') onChanged(); else setNotice({ type: 'error', text: res?.detail || 'Không xóa được.' });
  };
  return (
    <div className="flex flex-col gap-1">
      {(i.files || []).map(f => (
        <span key={f.name} className="flex items-center gap-2 text-[13px] sm:text-[11px]">
          <button onClick={() => download(f)} className="flex items-center gap-1 max-sm:min-w-0 py-1.5 sm:py-0 max-sm:text-left max-sm:break-all text-blue-600 dark:text-blue-400 hover:underline"><Download size={11} className="shrink-0" />{f.name}</button>
          <span className="shrink-0 text-fg-subtle">{fileSize(f.size)}</span>
          {canEdit && <button onClick={() => remove(f)} aria-label={`Xóa ${f.name}`} className="shrink-0 p-2 -my-1 sm:p-0 sm:my-0 text-red-600 dark:text-red-400"><Trash2 size={16} className="sm:w-[11px] sm:h-[11px]" /></button>}
        </span>
      ))}
      {canEdit && (
        <label className="flex items-center gap-2 text-[13px] sm:text-[11px] text-fg-muted"><Upload size={12} className="shrink-0" />
          <input key={key} type="file" multiple onChange={e => upload([...e.target.files])} aria-label="Tải báo cáo thực tập" className="max-sm:min-w-0 text-[14px] sm:text-xs" />
        </label>
      )}
    </div>
  );
}

function ProgramCard({ p, names, manage, onEdit, onChanged, setNotice }) {
  const toggle = async () => {
    const res = await eduAPI.updateProgram(p.id, { status: p.status === 'open' ? 'closed' : 'open' });
    if (res?.status === 'SUCCESS') onChanged(); else setNotice({ type: 'error', text: res?.detail || 'Không cập nhật được.' });
  };
  const remove = async () => {
    if (!window.confirm(`Xóa Xưởng ${p.code}?`)) return;
    const res = await eduAPI.deleteProgram(p.id);
    if (res?.status === 'SUCCESS') onChanged(); else setNotice({ type: 'error', text: res?.detail || 'Không xóa được.' });
  };
  return (
    <article className="border border-line rounded-xl bg-card p-3.5 sm:p-4 flex flex-col gap-1.5">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-[15px] sm:text-sm font-bold text-fg-strong">{p.name}</h4>
          <p className="text-[13px] sm:text-[11px] text-fg-muted flex items-center gap-1"><Building2 size={11} className="shrink-0" />{p.host || p.code}{p.duration && ` · ${p.duration}`}{p.cost && ` · ${p.cost}`}</p>
        </div>
        <span className={`shrink-0 px-2 py-0.5 rounded-md border text-[12px] sm:text-[10px] font-semibold ${p.status === 'open' ? INTERN_STATUS_CLS.accepted : INTERN_STATUS_CLS.withdrawn}`}>
          {p.status === 'open' ? 'Đang nhận SV' : 'Đã đóng'}</span>
      </header>
      {p.description && <p className="text-[14px] sm:text-xs text-fg whitespace-pre-wrap line-clamp-4">{p.description}</p>}
      <p className="text-[13px] sm:text-[11px] text-fg-muted">
        {p.accepted} đang thực tập · {p.applied} chờ duyệt{p.capacity != null && ` · ${p.capacity} chỗ`}
        {p.mentors.length > 0 && <> · hướng dẫn: {p.mentors.map(m => personText(names, m)).join(', ')}</>}
      </p>
      {p.url && <a href={p.url} target="_blank" rel="noopener noreferrer" className="text-[13px] sm:text-[11px] text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 self-start max-sm:py-1 max-sm:break-all"><ExternalLink size={11} className="shrink-0" />{p.url}</a>}
      {manage && (
        <div className="flex max-sm:flex-wrap gap-2 pt-1">
          <Button icon={Pencil} onClick={() => onEdit(p)}>Sửa</Button>
          <Button icon={p.status === 'open' ? EyeOff : Eye} onClick={toggle}>{p.status === 'open' ? 'Đóng nhận SV' : 'Mở nhận SV'}</Button>
          <Button variant="ghostDanger" icon={Trash2} onClick={remove} aria-label={`Xóa ${p.code}`} />
        </div>
      )}
    </article>
  );
}

function ProgramModal({ term, program, onClose }) {
  const [f, setF] = useState(() => ({
    code: program?.code || '', name: program?.name || '', host: program?.host || '', description: program?.description || '',
    duration: program?.duration || '', cost: program?.cost || '', url: program?.url || '',
    mentors: (program?.mentors || []).join(', '), capacity: program?.capacity ?? '',
  }));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    const body = { ...f, mentors: splitOwnerIds(f.mentors), capacity: f.capacity === '' ? null : Number(f.capacity) };
    setBusy(true);
    const res = program ? await eduAPI.updateProgram(program.id, body) : await eduAPI.createProgram(term, body);
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không lưu được.' }); return; }
    onClose();
  };
  return (
    <Modal title={program ? `Xưởng ${program.code}` : 'Tạo Xưởng thực tập'} onClose={onClose} width="max-w-2xl">
      <Notice notice={notice} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Mã Xưởng"><input value={f.code} disabled={Boolean(program)} onChange={set('code')} placeholder="AITECH" className={`${inputCls} font-mono`} /></Field>
        <Field label="Tên"><input value={f.name} onChange={set('name')} className={inputCls} /></Field>
        <Field label="Doanh nghiệp / đơn vị"><input value={f.host} onChange={set('host')} className={inputCls} /></Field>
      </div>
      <Field label="Mô tả công việc, yêu cầu"><textarea rows={4} value={f.description} onChange={set('description')} className={inputCls} /></Field>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Thời lượng"><input value={f.duration} onChange={set('duration')} placeholder="08 tuần" className={inputCls} /></Field>
        <Field label="Chi phí"><input value={f.cost} onChange={set('cost')} placeholder="Miễn phí" className={inputCls} /></Field>
        <Field label="Số chỗ (trống: không giới hạn)"><input type="number" min="0" value={f.capacity} onChange={set('capacity')} className={inputCls} /></Field>
        <Field label="Liên kết"><input value={f.url} onChange={set('url')} placeholder="https://…" className={inputCls} /></Field>
      </div>
      <Field label="Người hướng dẫn phía DN (mã tài khoản đối tác)" hint="Duyệt SV, xác nhận hoàn thành, nhận xét; không chấm điểm.">
        <input value={f.mentors} onChange={set('mentors')} className={`${inputCls} font-mono`} />
      </Field>
      <div className="flex justify-end gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
        <Button onClick={onClose}>Hủy</Button>
        <Button variant="primary" icon={Save} busy={busy} onClick={save}>{program ? 'Lưu' : 'Tạo Xưởng'}</Button>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ SV
function StudentView({ term, data, onChanged, setNotice }) {
  const open = data.programs.filter(p => p.status === 'open');
  const [pick, setPick] = useState({});
  const [busy, setBusy] = useState(false);
  const apply = async (cls) => {
    const sel = pick[cls] || {};
    setBusy(true);
    const res = await eduAPI.applyInternship(term, { class_code: cls, program_id: Number(sel.program || open[0]?.id), topic: sel.topic || '' });
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không đăng ký được.' }); return; }
    setNotice({ type: 'success', text: 'Đã đăng ký, chờ Xưởng / GV duyệt.' });
    onChanged();
  };
  const withdraw = async (i) => {
    if (!window.confirm('Rút đăng ký Xưởng này?')) return;
    const res = await eduAPI.withdrawInternship(i.id);
    if (res?.status === 'SUCCESS') onChanged(); else setNotice({ type: 'error', text: res?.detail || 'Không rút được.' });
  };
  return (
    <Section title="Thực tập của tôi">
      {data.student.classes.map(cls => {
        const i = data.student.internships.find(x => x.class_code === cls);
        const active = i && ['applied', 'accepted'].includes(i.status);
        return (
          <article key={cls} className="border border-line rounded-xl bg-card p-3.5 sm:p-4 flex flex-col gap-2">
            <header className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-[15px] sm:text-sm font-bold text-fg-strong">{i ? i.program_name : 'Chưa đăng ký Xưởng thực tập'}</h4>
                <p className="text-[13px] sm:text-[11px] text-fg-muted font-mono break-all">{cls}{i?.topic && <span className="font-sans"> · {i.topic}</span>}</p>
              </div>
              {i && <Badge status={i.status} />}
            </header>
            {i?.decision_note && <p className="text-[13px] sm:text-[11px] text-fg-muted">Ghi chú duyệt: {i.decision_note}</p>}
            {i?.status === 'accepted' && <>
              {i.company_note && <p className="text-[13px] sm:text-[11px] text-fg-muted border-l-2 border-line pl-2">Nhận xét của DN{i.company_confirmed ? ' (đã xác nhận hoàn thành)' : ''}: {i.company_note}</p>}
              <Files i={i} canEdit onChanged={onChanged} setNotice={setNotice} />
              {i.published
                ? <p className="text-[14px] sm:text-xs">Điểm thực tập: <b className="text-emerald-700 dark:text-emerald-300">{fmtScore(i.score)}</b>{i.feedback && <span className="text-fg-muted"> · {i.feedback}</span>}</p>
                : <p className="text-[13px] sm:text-[11px] text-fg-subtle">Điểm hiển thị khi GV công bố.</p>}
            </>}
            {i?.status === 'applied' && <Button icon={Undo2} onClick={() => withdraw(i)} className="self-stretch sm:self-start">Rút đăng ký</Button>}
            {!active && (open.length ? (
              <div className="flex flex-wrap items-end gap-2 border-t border-line pt-2">
                <Field label="Xưởng thực tập">
                  <select value={pick[cls]?.program || open[0].id} onChange={e => setPick(x => ({ ...x, [cls]: { ...x[cls], program: e.target.value } }))} className={`${controlCls} py-1 max-sm:py-2.5`}>
                    {open.map(p => <option key={p.id} value={p.id}>{p.code} – {p.name}</option>)}
                  </select>
                </Field>
                <Field label="Chủ đề mong muốn"><input value={pick[cls]?.topic || ''} onChange={e => setPick(x => ({ ...x, [cls]: { ...x[cls], topic: e.target.value } }))} className={`${inputCls} py-1 max-sm:py-2.5 min-w-[14rem]`} /></Field>
                <Button variant="primary" icon={Send} busy={busy} onClick={() => apply(cls)} className="max-sm:basis-full">Đăng ký</Button>
              </div>
            ) : <p className="text-[13px] sm:text-[11px] text-fg-muted">Chưa có Xưởng thực tập nào đang nhận SV.</p>)}
          </article>
        );
      })}
    </Section>
  );
}

// ------------------------------------------------------------------------------------------------ DN, GV
function InternRow({ i, names, role, onChanged, setNotice }) {
  const [note, setNote] = useState(role === 'company' ? i.company_note || '' : '');
  const [score, setScore] = useState(i.score ?? '');
  const [feedback, setFeedback] = useState(i.feedback || '');
  const [busy, setBusy] = useState(false);
  const act = async (fn, ok) => {
    setBusy(true);
    const res = await fn();
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Thao tác không thành công.' }); return; }
    setNotice({ type: 'success', text: ok });
    onChanged();
  };
  return (
    // Điện thoại: dòng hiển thị thành thẻ (tiêu đề cột ẩn); giữ một dòng để không tách trạng thái nhận xét, điểm đang nhập
    <tr className="border-t border-line align-top max-sm:flex max-sm:flex-wrap max-sm:items-start max-sm:gap-x-3 max-sm:gap-y-2 max-sm:p-3">
      <td className="p-2 whitespace-nowrap max-sm:p-0 max-sm:flex-1 max-sm:min-w-0 max-sm:whitespace-normal"><span className="font-mono">{i.owner_id}</span><span className="block text-fg-muted">{names?.[i.owner_id]}</span>
        <span className="text-[12px] sm:text-[10px] text-fg-subtle font-mono">{i.class_code}</span></td>
      <td className="p-2 max-sm:p-0 max-sm:order-1 max-sm:basis-full"><span className="sm:hidden text-fg-muted">Xưởng </span>{i.program_code}<span className="block text-fg-muted">{i.topic}</span></td>
      <td className="p-2 max-sm:p-0"><Badge status={i.status} /></td>
      <td className="p-2 max-sm:p-0 max-sm:order-2 max-sm:basis-full max-sm:empty:hidden"><Files i={i} onChanged={onChanged} setNotice={setNotice} /></td>
      <td className="p-2 max-sm:p-0 max-sm:order-3 max-sm:basis-full">
        {i.status === 'applied' && (
          <span className="flex gap-1 max-sm:gap-2 max-sm:[&>*]:flex-1">
            <Button variant="primary" icon={Check} busy={busy} onClick={() => act(() => eduAPI.internDecision(i.id, true), `Đã nhận ${i.owner_id}.`)}>Nhận</Button>
            <Button icon={X} busy={busy} onClick={() => act(() => eduAPI.internDecision(i.id, false), `Đã từ chối ${i.owner_id}.`)}>Từ chối</Button>
          </span>
        )}
        {i.status === 'accepted' && role === 'company' && (
          <span className="flex flex-col gap-1">
            <textarea rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="Nhận xét quá trình thực tập" aria-label={`Nhận xét ${i.owner_id}`} className={`${inputCls} py-1 max-sm:py-2.5 min-w-[14rem] max-sm:min-w-0`} />
            <span className="flex gap-1 max-sm:flex-wrap max-sm:gap-2 max-sm:[&>*]:grow">
              <Button variant="primary" icon={Check} busy={busy} onClick={() => act(() => eduAPI.companyReview(i.id, true, note), 'Đã xác nhận hoàn thành và gửi nhận xét.')}>Xác nhận hoàn thành</Button>
              {i.company_confirmed && <Button icon={Undo2} busy={busy} onClick={() => act(() => eduAPI.companyReview(i.id, false, note), 'Đã bỏ xác nhận.')}>Bỏ xác nhận</Button>}
            </span>
          </span>
        )}
        {i.status === 'accepted' && role === 'manager' && (
          <span className="flex flex-col gap-1">
            {i.company_note && <span className="text-[13px] sm:text-[11px] text-fg-muted max-w-[18rem]">DN{i.company_confirmed ? ' ✓' : ''}: {i.company_note}</span>}
            <span className="flex flex-wrap gap-1 max-sm:gap-2 items-center">
              <input type="number" min="0" max="10" step="0.25" value={score} onChange={e => setScore(e.target.value)} aria-label={`Điểm ${i.owner_id}`} className="w-16 bg-elevated border border-line rounded-md px-2 py-1 max-sm:py-2 text-[14px] sm:text-xs" />
              <input value={feedback} onChange={e => setFeedback(e.target.value)} placeholder="Nhận xét GV" aria-label={`Nhận xét GV ${i.owner_id}`} className="w-40 max-sm:w-auto max-sm:flex-1 max-sm:min-w-0 bg-elevated border border-line rounded-md px-2 py-1 max-sm:py-2 text-[14px] sm:text-xs" />
              <Button icon={Save} busy={busy} onClick={() => act(() => eduAPI.gradeInternship(i.id, score === '' ? null : Number(score), feedback), `Đã lưu điểm ${i.owner_id}.`)} aria-label={`Lưu điểm ${i.owner_id}`} className="sm:!px-2 sm:!py-1" />
              {i.published && <span className="text-[12px] sm:text-[10px] text-emerald-600 dark:text-emerald-400">đã công bố</span>}
            </span>
          </span>
        )}
      </td>
    </tr>
  );
}

function InternTable({ rows, names, role, onChanged, setNotice }) {
  return (
    <div className="border border-line rounded-lg overflow-x-auto">
      <table className="w-full text-[14px] sm:text-xs max-sm:block">
        <thead className="bg-elevated text-fg-muted text-left max-sm:hidden">
          <tr><th className="p-2">SV</th><th className="p-2">Xưởng, chủ đề</th><th className="p-2">Trạng thái</th><th className="p-2">Báo cáo</th>
            <th className="p-2">{role === 'company' ? 'Duyệt, nhận xét' : 'Duyệt, chấm điểm'}</th></tr>
        </thead>
        <tbody className="max-sm:block">
          {rows.map(i => <InternRow key={`${i.id}-${i.updated_at}`} i={i} names={names} role={role} onChanged={onChanged} setNotice={setNotice} />)}
          {!rows.length && <tr className="max-sm:block"><td colSpan={5} className="p-3 text-center text-fg-muted max-sm:block">Chưa có SV đăng ký.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export default function InternshipPanel({ term }) {
  const [data, setData] = useState(null);
  const [notice, setNotice] = useState(null);
  const [modal, setModal] = useState(null);
  const load = useCallback(async () => {
    const res = await eduAPI.internships(term);
    if (res?.status === 'SUCCESS') setData(res); else setNotice({ type: 'error', text: res?.detail || 'Không tải được dữ liệu Thực tập.' });
  }, [term]);
  useEffect(() => { setData(null); if (term) load(); }, [term, load]);
  if (!data) return <><Notice notice={notice} onClose={() => setNotice(null)} /><p className="text-[14px] sm:text-xs text-fg-muted">Đang tải…</p></>;
  const rows = data.managed?.internships || [];
  const classes = [...new Set(rows.filter(i => i.status === 'accepted').map(i => i.class_code))];
  const publish = async (cls, value) => {
    const res = await eduAPI.publishInternships(term, cls, value);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không cập nhật được.' }); return; }
    setNotice({ type: 'success', text: `${value ? 'Đã công bố' : 'Đã ẩn'} điểm thực tập lớp ${cls} (${res.updated} SV).` });
    load();
  };

  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {data.student && <StudentView term={term} data={data} onChanged={load} setNotice={setNotice} />}
      {data.mentoring.length > 0 && (
        <Section title="Hướng dẫn thực tập (phía doanh nghiệp)">
          <p className="text-[13px] sm:text-[11px] text-fg-muted">Duyệt SV vào Xưởng, xác nhận hoàn thành và nhận xét; điểm do GV phụ trách lớp chấm.</p>
          <InternTable rows={data.mentoring} names={data.names} role="company" onChanged={load} setNotice={setNotice} />
        </Section>
      )}
      {data.managed && (
        <Section title={data.managed.classes ? `Lớp Thực tập ${data.managed.classes.join(', ')}` : 'Quản lý Thực tập của học kỳ'}>
          <div className="flex flex-wrap gap-2 [&>*]:grow sm:[&>*]:grow-0">
            {classes.map(cls => {
              const pub = rows.some(i => i.class_code === cls && i.status === 'accepted' && i.published);
              return <Button key={cls} icon={pub ? EyeOff : Eye} onClick={() => publish(cls, !pub)}>{pub ? 'Ẩn điểm' : 'Công bố điểm'} {cls}</Button>;
            })}
          </div>
          <InternTable rows={rows} names={data.names} role="manager" onChanged={load} setNotice={setNotice} />
        </Section>
      )}
      <Section title={`Xưởng thực tập HK${term} (${data.programs.length})`}>
        {data.manage && <Button variant="primary" icon={Plus} onClick={() => setModal({})} className="self-stretch sm:self-start">Tạo Xưởng thực tập</Button>}
        {!data.programs.length && <p className="text-[14px] sm:text-xs text-fg-muted">Học kỳ chưa có Xưởng thực tập.</p>}
        <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
          {data.programs.map(p => <ProgramCard key={p.id} p={p} names={data.names} manage={data.manage} onEdit={setModal} onChanged={load} setNotice={setNotice} />)}
        </div>
      </Section>
      {modal && <ProgramModal term={term} program={modal.id ? modal : null} onClose={() => { setModal(null); load(); }} />}
    </div>
  );
}
