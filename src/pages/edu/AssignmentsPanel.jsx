// Bài tập của một Lớp HP. GV / người quản lý môn: giao, sửa, mở bài nộp, chấm AI, công bố điểm, đóng, xóa.
// SV: xem bài đã giao (lớp + nhóm TH của mình), tải đề, nộp / nộp lại / rút trong hạn, xem điểm và nhận xét đã công bố.
import React, { useState } from 'react';
import { Bot, CalendarClock, Download, Eye, EyeOff, FileText, Lock, Pencil, Plus, Send, Trash2, Undo2, Upload } from 'lucide-react';
import { eduAPI } from '../../services/api';
import Markdown from '../../components/Markdown';
import { Button, Notice, inputCls } from '../identity/shared';
import AssignmentForm from './AssignmentForm';
import SubmissionsModal from './SubmissionsModal';
import {
  ASSIGNMENT_STATUS_CLS, ASSIGNMENT_STATUS_LABEL, COMPONENT_LABEL, fileSize, fmtScore, formatDateTime, isPast,
} from './utils';

const getAttachment = (a, f) => eduAPI.download(`/assignments/${a.id}/files/${encodeURIComponent(f.name)}`, f.name);

function Meta({ a }) {
  return (
    <p className="text-[13px] sm:text-[11px] text-fg-muted flex flex-wrap gap-x-3 gap-y-0.5">
      <span>{COMPONENT_LABEL[a.component]} · tối đa {fmtScore(a.max_score)} · hệ số {fmtScore(a.weight)}</span>
      <span className="flex flex-wrap items-center gap-1"><CalendarClock size={13} className="shrink-0 sm:w-[11px] sm:h-[11px]" />
        {a.open_at && !isPast(a.open_at) ? `Mở ${formatDateTime(a.open_at)} · ` : ''}
        {a.due_at ? <>Hạn <b className={isPast(a.due_at) ? 'text-red-600 dark:text-red-400' : 'text-fg'}>{formatDateTime(a.due_at)}</b></> : 'Không hạn'}
        {a.allow_late ? ' (nhận trễ)' : ''}
      </span>
      {a.class_code && <span className="font-mono max-sm:break-all">{a.class_code}</span>}
    </p>
  );
}

function Attachments({ a }) {
  if (!a.attachments?.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {a.attachments.map(f => (
        <button key={f.name} onClick={() => getAttachment(a, f)} className="flex items-center gap-1 min-h-10 sm:min-h-0 text-left text-[13px] sm:text-[11px] text-blue-600 dark:text-blue-400 hover:underline max-sm:break-all">
          <Download size={14} className="shrink-0 sm:w-[11px] sm:h-[11px]" />{f.name} <span className="text-fg-subtle">{fileSize(f.size)}</span>
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ GV
function StaffCard({ a, onEdit, onSubmissions, onChanged, setNotice }) {
  const [busy, setBusy] = useState(false);
  const patch = async (p, ok) => {
    setBusy(true);
    const res = await eduAPI.updateAssignment(a.id, p);
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không cập nhật được bài tập.' }); return; }
    setNotice({ type: 'success', text: ok });
    onChanged();
  };
  const remove = async () => {
    const force = a.submitted > 0;
    if (!window.confirm(force ? `Bài tập "${a.title}" đã có ${a.submitted} bài nộp. Xóa cả bài tập và mọi bài nộp, điểm?` : `Xóa bài tập "${a.title}"?`)) return;
    setBusy(true);
    const res = await eduAPI.deleteAssignment(a.id, force);
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không xóa được.' }); return; }
    onChanged();
  };
  return (
    <article className="border border-line rounded-xl bg-card p-4 flex flex-col gap-2">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-[15px] sm:text-sm font-bold text-fg-strong max-sm:break-words">{a.title}</h4>
          <Meta a={a} />
        </div>
        <span className={`shrink-0 px-2 py-0.5 rounded-md border text-[12px] sm:text-[10px] font-semibold ${ASSIGNMENT_STATUS_CLS[a.status]}`}>{ASSIGNMENT_STATUS_LABEL[a.status]}</span>
      </header>
      <p className="text-[13px] sm:text-[11px] text-fg-muted">
        Đã nộp <b className="text-fg">{a.submitted}</b> · GV đã chấm <b className="text-fg">{a.graded}</b>
        {a.ai_enabled && <> · AI đã chấm <b className="text-fg">{a.ai_graded}</b>{a.ai_pending > 0 && <span className="animate-pulse"> · đang chấm {a.ai_pending}</span>}</>}
        {' · '}{a.scores_published ? <span className="text-emerald-600 dark:text-emerald-400">Đã công bố điểm</span> : 'Chưa công bố điểm'}
      </p>
      <Attachments a={a} />
      {/* Điện thoại: nút chính chiếm cả dòng, các nút còn lại chia đều */}
      <div className="flex flex-wrap gap-2 pt-1 max-sm:[&>*]:flex-1">
        <Button variant="primary" icon={Bot} className="max-sm:basis-full" onClick={() => onSubmissions(a)}>Bài nộp, chấm điểm</Button>
        <Button icon={Pencil} onClick={() => onEdit(a)}>Sửa</Button>
        {a.status === 'draft' && <Button icon={Send} busy={busy} onClick={() => patch({ status: 'published' }, 'Đã giao bài cho sinh viên.')}>Giao cho SV</Button>}
        {a.status === 'published' && <Button icon={Lock} busy={busy} onClick={() => patch({ status: 'closed' }, 'Đã đóng, ngừng nhận bài.')}>Đóng nhận bài</Button>}
        {a.status === 'closed' && <Button icon={Send} busy={busy} onClick={() => patch({ status: 'published' }, 'Đã mở lại nhận bài.')}>Mở lại</Button>}
        {a.status !== 'draft' && (a.scores_published
          ? <Button icon={EyeOff} busy={busy} onClick={() => patch({ scores_published: false }, 'Đã ẩn điểm với sinh viên.')}>Ẩn điểm</Button>
          : <Button icon={Eye} busy={busy} onClick={() => patch({ scores_published: true }, 'Đã công bố điểm và nhận xét cho sinh viên.')}>Công bố điểm</Button>)}
        <Button variant="ghostDanger" icon={Trash2} busy={busy} onClick={remove} aria-label={`Xóa ${a.title}`} />
      </div>
    </article>
  );
}

// ------------------------------------------------------------------------------------------------ SV
function StudentCard({ a, onChanged }) {
  const s = a.submission;
  const submitted = Boolean(s && s.attempt > 0);
  const [editing, setEditing] = useState(false);
  const [files, setFiles] = useState([]);
  const [text, setText] = useState(s?.text || '');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [showDesc, setShowDesc] = useState(!submitted);

  const send = async () => {
    setBusy(true);
    const res = await eduAPI.submit(a.id, files, text, submitted && !files.length);
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không nộp được bài.' }); return; }
    setNotice({ type: 'success', text: res.submission.late ? 'Đã nộp bài (trễ hạn).' : 'Đã nộp bài.' });
    setEditing(false);
    setFiles([]);
    onChanged();
  };
  const unsubmit = async () => {
    if (!window.confirm('Rút bài đã nộp?')) return;
    setBusy(true);
    const res = await eduAPI.unsubmit(a.id);
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không rút được bài.' }); return; }
    onChanged();
  };
  const ownFile = (f) => eduAPI.download(`/assignments/${a.id}/submissions/${encodeURIComponent(a.me)}/files/${encodeURIComponent(f.name)}`, f.name);

  return (
    <article className="border border-line rounded-xl bg-card p-4 flex flex-col gap-2">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-[15px] sm:text-sm font-bold text-fg-strong max-sm:break-words">{a.title}</h4>
          <Meta a={a} />
        </div>
        {s?.graded
          ? <span className="shrink-0 text-[15px] sm:text-sm font-bold text-emerald-700 dark:text-emerald-300">{fmtScore(s.score)}<span className="text-[13px] sm:text-[11px] font-normal text-fg-muted"> / {fmtScore(a.max_score)}</span></span>
          : <span className={`shrink-0 text-[13px] sm:text-[11px] font-semibold ${submitted ? 'text-emerald-600 dark:text-emerald-400' : isPast(a.due_at) ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`}>
            {submitted ? (s.late ? 'Đã nộp (trễ)' : 'Đã nộp') : isPast(a.due_at) ? 'Chưa nộp – quá hạn' : 'Chưa nộp'}
          </span>}
      </header>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {a.description && (
        <div>
          <button onClick={() => setShowDesc(v => !v)} className="min-h-10 sm:min-h-0 text-[13px] sm:text-[11px] text-blue-600 dark:text-blue-400 flex items-center gap-1"><FileText size={14} className="sm:w-[11px] sm:h-[11px]" />{showDesc ? 'Ẩn yêu cầu' : 'Xem yêu cầu'}</button>
          {showDesc && <div className="prose prose-sm dark:prose-invert max-w-none text-xs mt-1"><Markdown>{a.description}</Markdown></div>}
        </div>
      )}
      <Attachments a={a} />
      {submitted && (
        <div className="text-[13px] sm:text-[11px] text-fg-muted flex flex-col gap-0.5">
          <span>Đã nộp {formatDateTime(s.submitted_at)}{s.attempt > 1 ? ` (lần ${s.attempt})` : ''}</span>
          {s.files.map(f => (
            <button key={f.name} onClick={() => ownFile(f)} className="flex items-center gap-1 min-h-10 sm:min-h-0 text-left text-blue-600 dark:text-blue-400 hover:underline self-start max-sm:break-all">
              <Download size={14} className="shrink-0 sm:w-[11px] sm:h-[11px]" />{f.name}
            </button>
          ))}
          {s.text && <span className="whitespace-pre-wrap max-sm:break-words text-fg">{s.text}</span>}
        </div>
      )}
      {s?.graded && s.feedback && (
        <div className="border-l-2 border-emerald-500 pl-3 prose prose-sm dark:prose-invert max-w-none text-xs"><Markdown>{s.feedback}</Markdown></div>
      )}
      {a.can_submit && (editing || !submitted) && (
        <div className="flex flex-col gap-2 border-t border-line pt-2">
          <input type="file" multiple onChange={e => setFiles([...e.target.files])} className="text-[14px] sm:text-xs text-fg-muted max-w-full" aria-label="Chọn tệp bài nộp" />
          {submitted && !files.length && <span className="text-[12px] sm:text-[10px] text-fg-subtle">Không chọn tệp mới: giữ các tệp đã nộp.</span>}
          <textarea value={text} onChange={e => setText(e.target.value)} rows={3} placeholder="Nội dung / ghi chú bài nộp (không bắt buộc khi có tệp)" className={inputCls} />
          {a.would_be_late && <span className="text-[13px] sm:text-[11px] text-amber-600 dark:text-amber-400">Đã quá hạn: bài sẽ được đánh dấu nộp trễ.</span>}
          <div className="flex gap-2 max-sm:[&>*]:flex-1">
            <Button variant="primary" icon={Upload} busy={busy} disabled={!files.length && !text.trim() && !submitted} onClick={send}>{submitted ? 'Nộp lại' : 'Nộp bài'}</Button>
            {editing && <Button onClick={() => setEditing(false)}>Hủy</Button>}
          </div>
        </div>
      )}
      {a.can_submit && submitted && !editing && (
        <div className="flex gap-2 max-sm:[&>*]:flex-1">
          <Button icon={Upload} onClick={() => setEditing(true)}>Nộp lại</Button>
          {!s.graded && <Button variant="ghostDanger" icon={Undo2} busy={busy} onClick={unsubmit}>Rút bài</Button>}
        </div>
      )}
      {!a.can_submit && a.closed_reason && !submitted && <p className="text-[13px] sm:text-[11px] text-fg-muted">{a.closed_reason}</p>}
    </article>
  );
}

export default function AssignmentsPanel({ classCode, data, siblings, me, onChanged }) {
  const [form, setForm] = useState(null);         // null | {} (mới) | bài tập
  const [subs, setSubs] = useState(null);
  const [notice, setNotice] = useState(null);
  if (!data) return <p className="text-[14px] sm:text-xs text-fg-muted">Đang tải…</p>;
  const list = data.assignments || [];

  if (!data.manage) {
    return (
      <div className="flex flex-col gap-3">
        {!list.length && <p className="text-[14px] sm:text-xs text-fg-muted">Lớp chưa có bài tập nào được giao.</p>}
        <div className="grid gap-3 lg:grid-cols-2">
          {list.map(a => <StudentCard key={`${a.id}-${a.submission?.attempt || 0}-${a.submission?.graded}`} a={{ ...a, me }} onChanged={onChanged} />)}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {/* Điện thoại: nút Giao bài tập xuống dưới đoạn ghi chú, chiếm cả dòng */}
      <div className="flex flex-col items-stretch sm:flex-row sm:items-center justify-between gap-2">
        <p className="text-[13px] sm:text-[11px] text-fg-muted">Bài nộp lưu riêng (SV khác và Trợ lý AI của nhóm lớp không đọc được). Chấm AI chỉ gợi ý điểm; SV thấy điểm sau khi Công bố điểm.</p>
        <Button variant="primary" icon={Plus} onClick={() => setForm({})}>Giao bài tập</Button>
      </div>
      {!list.length && <p className="text-[14px] sm:text-xs text-fg-muted">Lớp chưa có bài tập.</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        {list.map(a => <StaffCard key={a.id} a={a} onEdit={setForm} onSubmissions={setSubs} onChanged={onChanged} setNotice={setNotice} />)}
      </div>
      {form && (
        <AssignmentForm assignment={form.id ? form : null} classCode={classCode} siblings={siblings}
          onClose={() => setForm(null)} onSaved={(closeIt) => { onChanged(); if (closeIt) setForm(null); }} />
      )}
      {subs && <SubmissionsModal assignment={subs} onClose={() => { setSubs(null); onChanged(); }} onChanged={onChanged} />}
    </div>
  );
}
