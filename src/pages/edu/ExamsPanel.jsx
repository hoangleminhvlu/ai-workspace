// Thi / Kiểm tra của một Lớp HP. GV / người quản lý môn: tạo ca thi, mã đề + đáp án, Xếp lịch, danh sách thi (điểm danh,
// chấm điểm), công bố điểm, đóng, xóa. SV: lịch thi; trong giờ thi, từ máy có IP được phép (và đã được điểm danh nếu bắt
// buộc): Bắt đầu nhận mã đề, tải đề, làm phiếu trắc nghiệm / nộp tệp, nộp lại tới hết giờ (+ gia hạn); xem điểm đã công bố.
import React, { useEffect, useState } from 'react';
import {
  CalendarClock, ClipboardCheck, Download, Eye, EyeOff, FileText, Lock, MapPin, Pencil, Play, Plus, Send, ShieldCheck, Trash2, Upload,
} from 'lucide-react';
import { eduAPI } from '../../services/api';
import Markdown from '../../components/Markdown';
import { Button, Notice, inputCls } from '../identity/shared';
import ExamForm from './ExamForm';
import ExamRoomModal from './ExamRoomModal';
import {
  ASSIGNMENT_STATUS_CLS, COMPONENT_LABEL, EXAM_KIND_LABEL, EXAM_PHASE_CLS, EXAM_PHASE_LABEL, EXAM_STATUS_LABEL, examTimeText,
  fmtScore, formatDateTime,
} from './utils';

const STATUS_CLS = { draft: ASSIGNMENT_STATUS_CLS.draft, scheduled: ASSIGNMENT_STATUS_CLS.published, closed: ASSIGNMENT_STATUS_CLS.closed };

function useNow(ms) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

const left = (iso, now) => {
  const s = Math.max(0, Math.round((new Date(iso).getTime() - now) / 1000));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60);
  return h ? `${h} giờ ${m} phút` : m ? `${m} phút ${s % 60} giây` : `${s} giây`;
};

function Meta({ e }) {
  return (
    <p className="text-[13px] sm:text-[11px] text-fg-muted flex flex-wrap gap-x-3 gap-y-0.5">
      <span>{EXAM_KIND_LABEL[e.kind]} · {COMPONENT_LABEL[e.component]} · tối đa {fmtScore(e.max_score)} · hệ số {fmtScore(e.weight)}</span>
      <span className="flex items-center gap-1"><CalendarClock size={11} />{examTimeText(e)}{e.grace_minutes ? ` (+${e.grace_minutes}′ gia hạn nộp)` : ''}</span>
      {e.room && <span className="flex items-center gap-1"><MapPin size={11} />{e.room}</span>}
    </p>
  );
}

const PhaseBadge = ({ e }) => (
  <span className={`shrink-0 px-2 py-0.5 rounded-md border text-[12px] sm:text-[10px] font-semibold ${EXAM_PHASE_CLS[e.phase]}`}>{EXAM_PHASE_LABEL[e.phase]}</span>
);

// ------------------------------------------------------------------------------------------------ GV
function StaffCard({ e, onEdit, onRoom, onChanged, setNotice }) {
  const [busy, setBusy] = useState(false);
  const patch = async (p, ok) => {
    setBusy(true);
    const res = await eduAPI.updateExam(e.id, p);
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không cập nhật được ca thi.' }); return; }
    setNotice({ type: 'success', text: ok });
    onChanged();
  };
  const remove = async () => {
    const force = e.started > 0 || e.submitted > 0 || e.graded > 0;
    if (!window.confirm(force ? `Ca thi "${e.title}" đã có ${e.started} SV làm bài. Xóa cả ca thi, đề, bài làm và điểm?` : `Xóa ca thi "${e.title}"?`)) return;
    setBusy(true);
    const res = await eduAPI.deleteExam(e.id, force);
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không xóa được.' }); return; }
    onChanged();
  };
  const noVariants = !(e.variants || []).length;
  return (
    <article className="border border-line rounded-xl bg-card p-3.5 sm:p-4 flex flex-col gap-2">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-[15px] sm:text-sm font-bold text-fg-strong">{e.title}</h4>
          <Meta e={e} />
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className={`px-2 py-0.5 rounded-md border text-[12px] sm:text-[10px] font-semibold ${STATUS_CLS[e.status]}`}>{EXAM_STATUS_LABEL[e.status]}</span>
          {e.status !== 'draft' && <PhaseBadge e={e} />}
        </div>
      </header>
      <p className="text-[13px] sm:text-[11px] text-fg-muted">
        Lớp dự thi <span className="font-mono">{e.class_codes.join(', ')}</span> · {e.variants.length} mã đề
        {e.variants.length > 0 && <span className="font-mono"> ({e.variants.map(v => v.code).join(', ')})</span>}
        {' · '}{e.allowed_ips?.length ? `IP ${e.allowed_ips.join(', ')}` : 'mọi IP'}
        {' · '}giám thị {e.proctors?.length ? e.proctors.join(', ') : '–'}{e.require_checkin ? ' · bắt buộc điểm danh' : ''}
      </p>
      <p className="text-[13px] sm:text-[11px] text-fg-muted">
        Điểm danh <b className="text-fg">{e.checked_in}</b> · bắt đầu <b className="text-fg">{e.started}</b> · đã nộp <b className="text-fg">{e.submitted}</b>
        {' '}· GV đã chấm <b className="text-fg">{e.graded}</b> · {e.scores_published ? <span className="text-emerald-600 dark:text-emerald-400">Đã công bố điểm</span> : 'Chưa công bố điểm'}
        {e.legacy_key && <span className="text-fg-subtle"> · nhập từ AI-LMS</span>}
      </p>
      {e.status === 'draft' && noVariants && <p className="text-[13px] sm:text-[11px] text-amber-600 dark:text-amber-400">Chưa có mã đề: mở “Đề, cấu hình” để thêm đề trước khi Xếp lịch.</p>}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button variant="primary" icon={ClipboardCheck} onClick={() => onRoom(e)}>Danh sách thi, chấm điểm</Button>
        <Button icon={Pencil} onClick={() => onEdit(e)}>Đề, cấu hình</Button>
        {e.status === 'draft' && <Button icon={Send} busy={busy} disabled={noVariants || !e.start_at} onClick={() => patch({ status: 'scheduled' }, 'Đã xếp lịch: SV thấy lịch thi, làm bài trong giờ thi.')}>Xếp lịch thi</Button>}
        {e.status === 'scheduled' && <Button icon={Lock} busy={busy} onClick={() => patch({ status: 'closed' }, 'Đã đóng ca thi, ngừng nhận bài.')}>Đóng ca thi</Button>}
        {e.status === 'closed' && <Button icon={Send} busy={busy} onClick={() => patch({ status: 'scheduled' }, 'Đã mở lại ca thi.')}>Mở lại</Button>}
        {e.status !== 'draft' && (e.scores_published
          ? <Button icon={EyeOff} busy={busy} onClick={() => patch({ scores_published: false }, 'Đã ẩn điểm thi với sinh viên.')}>Ẩn điểm</Button>
          : <Button icon={Eye} busy={busy} onClick={() => patch({ scores_published: true }, 'Đã công bố điểm thi cho sinh viên.')}>Công bố điểm</Button>)}
        <Button variant="ghostDanger" icon={Trash2} busy={busy} onClick={remove} aria-label={`Xóa ${e.title}`} />
      </div>
    </article>
  );
}

// ------------------------------------------------------------------------------------------------ SV
function QuizSheet({ questions, options, answers, onChange, disabled }) {
  const toggle = (q, o) => {
    const cur = answers[q] || [];
    onChange({ ...answers, [q]: cur.includes(o) ? cur.filter(x => x !== o) : [...cur, o].sort() });
  };
  const answered = questions.filter(q => (answers[q] || []).length).length;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[13px] sm:text-[11px] text-fg-muted">Phiếu trả lời: đã chọn <b className="text-fg">{answered}/{questions.length}</b> câu. Câu có thể có nhiều phương án đúng – chọn mọi phương án bạn cho là đúng.</p>
      <div className="grid gap-x-4 gap-y-2 sm:gap-y-1 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
        {questions.map(q => (
          <div key={q} className="flex flex-wrap sm:flex-nowrap items-center gap-1.5" role="group" aria-label={`Câu ${q.slice(2)}`}>
            <span className="w-8 sm:w-10 text-right text-[13px] sm:text-[11px] font-mono text-fg-muted">{q.slice(2)}.</span>
            {[...options].map(o => {
              const on = (answers[q] || []).includes(o);
              return (
                <button key={o} type="button" disabled={disabled} onClick={() => toggle(q, o)} aria-pressed={on} aria-label={`Câu ${q.slice(2)} phương án ${o}`}
                  className={`w-10 h-10 sm:w-7 sm:h-7 rounded-full border text-[13px] sm:text-[11px] font-bold transition-colors ${on ? 'bg-blue-600 border-blue-600 text-white' : 'border-line text-fg-muted hover:bg-hover'} disabled:opacity-60`}>
                  {o}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function StudentCard({ e, me, yourIp, onChanged }) {
  const t = e.attempt;
  const started = Boolean(t?.started_at);
  const submitted = Boolean(t && t.attempt > 0);
  const live = ['open', 'grace'].includes(e.phase) && e.status === 'scheduled';
  const canWork = started && live && !e.submit_reason;
  const now = useNow(live || e.phase === 'before' ? 1000 : 60000);
  const [answers, setAnswers] = useState(t?.answers || {});
  const [files, setFiles] = useState([]);
  const [text, setText] = useState(t?.text || '');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [inputKey, setInputKey] = useState(0);

  const start = async () => {
    setBusy(true);
    const res = await eduAPI.startExam(e.id);
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không bắt đầu được.' }); return; }
    onChanged();
  };
  const send = async () => {
    setBusy(true);
    const res = await eduAPI.submitExam(e.id, { files, text, answers, keepFiles: submitted && !files.length });
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không nộp được bài.' }); return; }
    setNotice({ type: 'success', text: `Đã nộp bài (lần ${res.attempt.attempt})${res.attempt.late ? ' trong thời gian gia hạn' : ''}. Có thể nộp lại tới hết giờ.` });
    setFiles([]); setInputKey(k => k + 1);
    onChanged();
  };
  const paper = (f) => eduAPI.download(`/exams/${e.id}/variants/${encodeURIComponent(t.variant)}/files/${encodeURIComponent(f.name)}`, f.name);
  const own = (f) => eduAPI.download(`/exams/${e.id}/attempts/${encodeURIComponent(me)}/files/${encodeURIComponent(f.name)}`, f.name);
  const deadline = e.phase === 'grace' && e.end_at ? new Date(new Date(e.end_at).getTime() + e.grace_minutes * 60000).toISOString() : e.end_at;

  return (
    <article className={`border rounded-xl bg-card p-3.5 sm:p-4 flex flex-col gap-2 ${live ? 'border-emerald-400 dark:border-emerald-700' : 'border-line'}`}>
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-[15px] sm:text-sm font-bold text-fg-strong">{e.title}</h4>
          <Meta e={e} />
        </div>
        {t?.graded
          ? <span className="shrink-0 text-[15px] sm:text-sm font-bold text-emerald-700 dark:text-emerald-300">{fmtScore(t.score)}<span className="text-[13px] sm:text-[11px] font-normal text-fg-muted"> / {fmtScore(e.max_score)}</span></span>
          : <PhaseBadge e={e} />}
      </header>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {e.phase === 'before' && e.start_at && <p className="text-[13px] sm:text-[11px] text-sky-700 dark:text-sky-300">Còn {left(e.start_at, now)} tới giờ thi.</p>}
      {live && <p className="text-[13px] sm:text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">{e.phase === 'grace' ? 'Đang gia hạn nộp bài' : 'Đang thi'} · còn {left(deadline, now)}</p>}
      {e.instructions && (live || e.phase === 'before') && (
        <div className="prose prose-sm dark:prose-invert max-w-none text-[14px] sm:text-xs border-l-2 border-line pl-3"><Markdown>{e.instructions}</Markdown></div>
      )}
      {t?.checked_in && <p className="text-[13px] sm:text-[11px] text-emerald-700 dark:text-emerald-300 flex items-center gap-1"><ShieldCheck size={12} />Đã được giám thị điểm danh</p>}

      {!started && live && (e.start_reason
        ? <p className="text-[13px] sm:text-[11px] text-red-600 dark:text-red-400">{e.start_reason}</p>
        : <div className="flex max-sm:flex-wrap items-center gap-2">
          <Button variant="primary" icon={Play} busy={busy} onClick={start}>Bắt đầu làm bài</Button>
          <span className="text-[13px] sm:text-[11px] text-fg-muted">Bạn sẽ nhận một mã đề; mã đề không đổi được.</span>
        </div>)}

      {started && (
        <p className="text-[13px] sm:text-[11px] text-fg-muted">Bắt đầu {formatDateTime(t.started_at)} · mã đề <b className="font-mono text-fg">{t.variant}</b></p>
      )}
      {started && t.paper?.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {t.paper.map(f => (
            <button key={f.name} onClick={() => paper(f)} className="flex items-center gap-1 py-1.5 sm:py-0 max-sm:text-left max-sm:break-all text-[14px] sm:text-xs text-blue-600 dark:text-blue-400 hover:underline">
              <FileText size={12} className="shrink-0" />Tải đề: {f.name}
            </button>
          ))}
        </div>
      )}
      {canWork && e.kind === 'quiz' && (
        <QuizSheet questions={t.questions || []} options={e.quiz_options || 'ABCD'} answers={answers} onChange={setAnswers} disabled={busy} />
      )}
      {canWork && e.kind === 'file' && (
        <div className="flex flex-col gap-2">
          <input key={inputKey} type="file" multiple onChange={ev => setFiles([...ev.target.files])} className="text-[14px] sm:text-xs text-fg-muted" aria-label="Chọn tệp bài thi" />
          {submitted && !files.length && t.files?.length > 0 && <span className="text-[12px] sm:text-[10px] text-fg-subtle">Không chọn tệp mới: giữ các tệp đã nộp.</span>}
          <textarea value={text} onChange={ev => setText(ev.target.value)} rows={4} placeholder="Bài làm / ghi chú (không bắt buộc khi có tệp)" className={inputCls} />
        </div>
      )}
      {canWork && (
        <div className="flex max-sm:flex-wrap items-center gap-2">
          <Button variant="primary" icon={Upload} busy={busy} onClick={send}
            disabled={e.kind === 'quiz' ? !Object.values(answers).some(a => a?.length) : (!files.length && !text.trim() && !t.files?.length)}>
            {submitted ? 'Nộp lại' : 'Nộp bài'}
          </Button>
          {e.phase === 'grace' && <span className="text-[13px] sm:text-[11px] text-amber-600 dark:text-amber-400">Bài nộp lúc này được đánh dấu nộp trong gia hạn.</span>}
        </div>
      )}
      {started && live && e.submit_reason && <p className="text-[13px] sm:text-[11px] text-red-600 dark:text-red-400">{e.submit_reason}</p>}

      {submitted && (
        <div className="text-[13px] sm:text-[11px] text-fg-muted flex flex-col gap-0.5 border-t border-line pt-2">
          <span className="text-emerald-700 dark:text-emerald-300">Đã nộp {formatDateTime(t.submitted_at)}{t.attempt > 1 ? ` (lần ${t.attempt})` : ''}{t.late ? ' · trong gia hạn' : ''}</span>
          {(t.files || []).map(f => (
            <button key={f.name} onClick={() => own(f)} className="flex items-center gap-1 py-1.5 sm:py-0 max-sm:text-left max-sm:break-all text-blue-600 dark:text-blue-400 hover:underline self-start"><Download size={11} className="shrink-0" />{f.name}</button>
          ))}
          {!canWork && e.kind === 'quiz' && <span>Đã chọn {Object.keys(t.answers || {}).length} câu.</span>}
        </div>
      )}
      {!submitted && e.phase === 'after' && <p className="text-[13px] sm:text-[11px] text-red-600 dark:text-red-400">Không có bài nộp.</p>}
      {t?.graded && t.feedback && (
        <div className="border-l-2 border-emerald-500 pl-3 prose prose-sm dark:prose-invert max-w-none text-[14px] sm:text-xs"><Markdown>{t.feedback}</Markdown></div>
      )}
      {live && <p className="text-[12px] sm:text-[10px] text-fg-subtle">IP máy của bạn: <span className="font-mono">{yourIp}</span></p>}
    </article>
  );
}

export default function ExamsPanel({ classCode, data, siblings, me, onChanged }) {
  const [form, setForm] = useState(null);
  const [room, setRoom] = useState(null);
  const [notice, setNotice] = useState(null);
  const live = (data?.exams || []).some(e => ['before', 'open', 'grace'].includes(e.phase) && e.status === 'scheduled');
  useEffect(() => {
    // SV: tải lại để cập nhật trạng thái (tới giờ thi, điểm danh) khi đang có ca thi sắp / đang diễn ra
    if (!data || data.manage || !live) return undefined;
    const t = setInterval(onChanged, 20000);
    return () => clearInterval(t);
  }, [data, live, onChanged]);
  if (!data) return <p className="text-[14px] sm:text-xs text-fg-muted">Đang tải…</p>;
  const list = data.exams || [];

  if (!data.manage) {
    return (
      <div className="flex flex-col gap-3">
        {!list.length && <p className="text-[14px] sm:text-xs text-fg-muted">Lớp chưa có lịch thi.</p>}
        <div className="grid gap-3 lg:grid-cols-2">
          {list.map(e => <StudentCard key={`${e.id}-${e.attempt?.started_at || ''}-${e.attempt?.attempt || 0}-${e.attempt?.graded}`} e={e} me={me} yourIp={data.your_ip} onChanged={onChanged} />)}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <div className="flex flex-col items-stretch sm:flex-row sm:items-center sm:justify-between gap-2">
        <p className="text-[13px] sm:text-[11px] text-fg-muted">Đề và bài thi lưu riêng; SV chỉ tải đề trong giờ thi, từ IP được phép, sau khi bấm Bắt đầu. SV không thấy đáp án; thấy điểm sau khi Công bố điểm.</p>
        <Button variant="primary" icon={Plus} onClick={() => setForm({})}>Tạo ca thi</Button>
      </div>
      {!list.length && <p className="text-[14px] sm:text-xs text-fg-muted">Lớp chưa có ca thi.</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        {list.map(e => <StaffCard key={e.id} e={e} onEdit={setForm} onRoom={setRoom} onChanged={onChanged} setNotice={setNotice} />)}
      </div>
      {form && <ExamForm exam={form.id ? form : null} classCode={classCode} siblings={siblings} onClose={() => { setForm(null); onChanged(); }} onSaved={onChanged} />}
      {room && <ExamRoomModal exam={room} onClose={() => { setRoom(null); onChanged(); }} onChanged={onChanged} />}
    </div>
  );
}
