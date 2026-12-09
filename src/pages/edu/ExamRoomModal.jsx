// Phòng thi: danh sách dự thi của một ca thi. Giám thị: điểm danh / bỏ điểm danh, theo dõi bắt đầu, nộp bài, IP máy trạm
// (không thấy bài làm, điểm). GV / người quản lý môn: thêm bài làm, phiếu trắc nghiệm, chấm AI (tự luận), nhận điểm tự chấm,
// nhập điểm, nhận xét. Trong giờ thi danh sách tự tải lại mỗi 15 giây.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, CheckCheck, ChevronDown, ChevronRight, Download, RefreshCw, Save, UserCheck, UserX } from 'lucide-react';
import { eduAPI } from '../../services/api';
import { Button, Modal, Notice } from '../identity/shared';
import { AIDetail } from './SubmissionsModal';
import { AI_STATUS_LABEL, EXAM_PHASE_CLS, EXAM_PHASE_LABEL, examTimeText, fmtScore, formatDateTime } from './utils';

const time = (iso) => (iso ? new Date(iso).toLocaleTimeString('vi-VN', { timeStyle: 'short' }) : '');

function Answers({ t, exam }) {
  const keys = Object.keys(t.answers || {});
  if (!keys.length) return null;
  return (
    <p className="text-[13px] sm:text-[11px] font-mono text-fg-muted leading-relaxed break-words">
      {keys.sort((a, b) => Number(a.slice(2)) - Number(b.slice(2))).map(q => `${q.slice(2)}:${t.answers[q].join('')}`).join('  ')}
      {exam.kind === 'quiz' && <span className="block font-sans">Phiếu: {fmtScore(t.quiz_score)} điểm</span>}
    </p>
  );
}

const downloadFile = (exam, row, f) => eduAPI.download(`/exams/${exam.id}/attempts/${encodeURIComponent(row.owner_id)}/files/${encodeURIComponent(f.name)}`, `${row.owner_id}_${f.name}`);
const autoScore = (exam, t, totals) => (exam.kind === 'quiz'
  ? (t?.quiz_score != null ? `${fmtScore(t.quiz_score)} / ${fmtScore(totals[t.variant])}` : '')
  : (t?.ai_status === 'done' ? fmtScore(t.ai_score) : ''));

const AIStatus = ({ t }) => (t?.ai_status && t.ai_status !== 'done' ? (
  <span className={t.ai_status === 'failed' ? 'text-red-600 dark:text-red-400' : 'text-fg-muted animate-pulse'} title={t.ai_error}>{AI_STATUS_LABEL[t.ai_status]}</span>
) : null);

// Bài làm (phiếu, văn bản, kết quả chấm AI) và ô nhận xét của GV: dòng mở rộng của bảng / phần mở rộng của thẻ trên điện thoại
function AttemptDetail({ t, exam, draft, onDraft }) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="flex flex-col gap-2 max-sm:min-w-0">
        <Answers t={t} exam={exam} />
        {t.text && <p className="text-[14px] sm:text-xs whitespace-pre-wrap break-words">{t.text}</p>}
        {exam.kind === 'file' && (t.ai_status === 'done' ? <AIDetail s={t} /> : <p className="text-[14px] sm:text-xs text-fg-muted">{t.ai_error || 'Chưa có kết quả chấm AI.'}</p>)}
      </div>
      <label className="flex flex-col gap-1 text-[13px] sm:text-[11px] text-fg-muted">
        Nhận xét của GV (SV thấy khi công bố điểm)
        <textarea rows={4} value={draft.feedback} onChange={e => onDraft({ ...draft, feedback: e.target.value })}
          className="bg-elevated border border-line rounded-md px-3 py-2 sm:px-2 sm:py-1 text-[14px] sm:text-xs text-fg" />
      </label>
    </div>
  );
}

// Điện thoại: thẻ thay cho một dòng của bảng (cùng trạng thái chọn, điểm, nhận xét với bảng)
function RowCard({ row, name, exam, staff, totals, draft, onDraft, picked, onPick, open, onOpen }) {
  const t = row.attempt;
  const submitted = t && t.attempt > 0;
  const auto = autoScore(exam, t, totals);
  return (
    <li className="px-3 py-3 flex flex-col gap-2 text-[14px]">
      <div className="flex items-start gap-3">
        <input type="checkbox" checked={picked} onChange={e => onPick(e.target.checked)} aria-label={`Chọn ${row.owner_id}`} className="w-5 h-5 mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="font-mono font-semibold text-fg-strong break-all">{row.owner_id}</div>
          <div className="text-[13px] text-fg-muted break-words">{name}{row.outside ? ' (không còn trong lớp)' : ''}</div>
        </div>
        {staff && (
          <input type="number" min="0" max={exam.max_score} step="0.25" value={draft.score}
            onChange={e => onDraft({ ...draft, score: e.target.value })} aria-label={`Điểm ${row.owner_id}`} placeholder="Điểm"
            className="w-20 shrink-0 bg-elevated border border-line rounded-md px-2 py-2 text-base" />
        )}
      </div>
      <dl className="grid grid-cols-3 gap-2 text-[13px]">
        <div className="min-w-0">
          <dt className="text-[12px] text-fg-subtle">Điểm danh</dt>
          <dd>{t?.checkin_at ? <span className="text-emerald-700 dark:text-emerald-300">✓ {time(t.checkin_at)}</span> : <span className="text-fg-subtle">Chưa</span>}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[12px] text-fg-subtle">Bắt đầu</dt>
          <dd>{t?.started_at ? <>{time(t.started_at)} · đề <b className="font-mono">{t.variant}</b><span className="block text-[12px] text-fg-subtle font-mono break-all">{t.start_ip}</span></>
            : <span className="text-fg-subtle">—</span>}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[12px] text-fg-subtle">Nộp bài</dt>
          <dd>{submitted ? <>{time(t.submitted_at)}{t.attempt > 1 ? ` (lần ${t.attempt})` : ''}
            {t.late && <span className="block text-amber-600 dark:text-amber-400">Gia hạn</span>}
            <span className="block text-[12px] text-fg-subtle font-mono break-all">{t.submit_ip}</span></> : <span className="text-fg-subtle">Chưa nộp</span>}</dd>
        </div>
      </dl>
      {staff && (t?.files?.length > 0 || auto || (t?.ai_status && t.ai_status !== 'done')) && (
        <div className="flex flex-col gap-1 text-[13px]">
          {(t?.files || []).map(f => (
            <button key={f.name} onClick={() => downloadFile(exam, row, f)} className="flex items-center gap-1.5 py-1.5 text-left break-all text-blue-600 dark:text-blue-400">
              <Download size={14} className="shrink-0" />{f.name}
            </button>
          ))}
          {auto && <span>{exam.kind === 'quiz' ? 'Phiếu' : 'AI gợi ý'}: <b className="text-violet-700 dark:text-violet-300">{auto}</b></span>}
          <AIStatus t={t} />
        </div>
      )}
      {staff && submitted && (
        <button onClick={onOpen} aria-expanded={open} className="self-start flex items-center gap-1 py-2 text-[13px] font-semibold text-blue-600 dark:text-blue-400">
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}Bài làm, nhận xét
        </button>
      )}
      {open && staff && submitted && (
        <div className="rounded-lg bg-elevated/40 p-3"><AttemptDetail t={t} exam={exam} draft={draft} onDraft={onDraft} /></div>
      )}
    </li>
  );
}

function Row({ row, name, exam, staff, totals, draft, onDraft, picked, onPick, open, onOpen }) {
  const t = row.attempt;
  const submitted = t && t.attempt > 0;
  const download = (f) => downloadFile(exam, row, f);
  const auto = autoScore(exam, t, totals);
  return (
    <>
      <tr className="border-t border-line align-top">
        <td className="p-2"><input type="checkbox" checked={picked} onChange={e => onPick(e.target.checked)} aria-label={`Chọn ${row.owner_id}`} /></td>
        <td className="p-2">
          <button onClick={onOpen} disabled={!staff || !submitted} className="flex items-start gap-1 text-left disabled:cursor-default">
            {staff && submitted ? (open ? <ChevronDown size={12} className="mt-0.5" /> : <ChevronRight size={12} className="mt-0.5" />) : <span className="w-3" />}
            <span><span className="font-mono">{row.owner_id}</span><span className="block text-fg-muted">{name}{row.outside ? ' (không còn trong lớp)' : ''}</span></span>
          </button>
        </td>
        <td className="p-2 whitespace-nowrap">
          {t?.checkin_at ? <span className="text-emerald-700 dark:text-emerald-300" title={`${t.checkin_by}${t.checkin_note ? ` – ${t.checkin_note}` : ''}`}>✓ {time(t.checkin_at)}</span>
            : <span className="text-fg-subtle">Chưa</span>}
        </td>
        <td className="p-2 whitespace-nowrap">
          {t?.started_at ? <>{time(t.started_at)} · đề <b className="font-mono">{t.variant}</b><span className="block text-[12px] sm:text-[10px] text-fg-subtle font-mono">{t.start_ip}</span></>
            : <span className="text-fg-subtle">—</span>}
        </td>
        <td className="p-2 whitespace-nowrap">
          {submitted ? <>{time(t.submitted_at)}{t.attempt > 1 ? ` (lần ${t.attempt})` : ''}
            {t.late && <span className="block text-amber-600 dark:text-amber-400">Gia hạn</span>}
            <span className="block text-[12px] sm:text-[10px] text-fg-subtle font-mono">{t.submit_ip}</span></> : <span className="text-fg-subtle">Chưa nộp</span>}
        </td>
        {staff && (
          <>
            <td className="p-2">
              {(t?.files || []).map(f => (
                <button key={f.name} onClick={() => download(f)} className="flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline max-w-[11rem] truncate" title={f.name}>
                  <Download size={11} className="shrink-0" />{f.name}
                </button>
              ))}
              {t?.text && <span className="block text-fg-muted max-w-[11rem] truncate" title={t.text}>“{t.text}”</span>}
            </td>
            <td className="p-2 whitespace-nowrap">
              {auto && <b className="text-violet-700 dark:text-violet-300">{auto}</b>}
              <AIStatus t={t} />
            </td>
            <td className="p-2">
              <input type="number" min="0" max={exam.max_score} step="0.25" value={draft.score}
                onChange={e => onDraft({ ...draft, score: e.target.value })} aria-label={`Điểm ${row.owner_id}`}
                className="w-20 bg-elevated border border-line rounded-md px-2 py-1 text-[14px] sm:text-xs" />
            </td>
          </>
        )}
      </tr>
      {open && staff && submitted && (
        <tr className="bg-elevated/40">
          <td />
          <td colSpan={7} className="p-3">
            <AttemptDetail t={t} exam={exam} draft={draft} onDraft={onDraft} />
          </td>
        </tr>
      )}
    </>
  );
}

export default function ExamRoomModal({ exam: initial, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [picked, setPicked] = useState([]);
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const dirty = useRef(new Set());

  const load = useCallback(async () => {
    const res = await eduAPI.attendance(initial.id);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không tải được danh sách dự thi.' }); return; }
    setData(res);
    setDrafts(d => {
      const next = { ...d };
      res.rows.forEach(r => {
        if (!dirty.current.has(r.owner_id)) next[r.owner_id] = { score: r.attempt?.score ?? '', feedback: r.attempt?.feedback || '' };
      });
      return next;
    });
  }, [initial.id]);
  useEffect(() => { load(); }, [load]);

  const exam = data?.exam || initial;
  const staff = Boolean(data?.manage);
  const rows = data?.rows || [];
  const live = ['open', 'grace'].includes(exam.phase);
  const aiPending = rows.some(r => ['queued', 'running'].includes(r.attempt?.ai_status));
  useEffect(() => {
    if (!live && !aiPending) return undefined;
    const t = setInterval(load, aiPending ? 3000 : 15000);
    return () => clearInterval(t);
  }, [live, aiPending, load]);

  const totals = Object.fromEntries((exam.variants || []).map(v => [v.code, v.total]));
  const count = (f) => rows.filter(f).length;
  const done = async (res, ok) => {
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Thao tác không thành công.' }); return false; }
    setNotice({ type: 'success', text: ok(res) });
    await load();
    onChanged?.();
    return true;
  };
  const checkin = async (undo) => {
    if (!picked.length) { setNotice({ type: 'info', text: 'Hãy chọn sinh viên.' }); return; }
    setBusy(true);
    if (await done(await eduAPI.checkin(exam.id, picked, undo), res => `${undo ? 'Đã bỏ điểm danh' : 'Đã điểm danh'} ${res.updated} SV.`)) setPicked([]);
  };
  const accept = async (source) => {
    setBusy(true);
    dirty.current.clear();
    await done(await eduAPI.acceptExam(exam.id, source, picked.length ? picked : null),
      res => `Đã nhận ${source === 'quiz' ? 'điểm phiếu trắc nghiệm' : 'điểm AI'} cho ${res.updated} bài chưa có điểm GV.`);
  };
  const aiGrade = async (regrade) => {
    setBusy(true);
    await done(await eduAPI.aiGradeExam(exam.id, { owner_ids: picked.length ? picked : null, regrade }),
      res => (res.queued.length ? `Đã xếp ${res.queued.length} bài chờ chấm AI (${res.model}).` : 'Không có bài nào cần chấm AI.'));
  };
  const saveGrades = async () => {
    const grades = [...dirty.current].map(o => ({
      owner_id: o, score: drafts[o].score === '' ? null : Number(drafts[o].score), feedback: drafts[o].feedback || '',
    }));
    if (!grades.length) { setNotice({ type: 'info', text: 'Chưa có điểm nào thay đổi.' }); return; }
    setBusy(true);
    if (await done(await eduAPI.setExamGrades(exam.id, grades), res => `Đã lưu điểm ${res.updated} sinh viên.`)) dirty.current.clear();
  };
  const setDraft = (o) => (d) => { dirty.current.add(o); setDrafts(x => ({ ...x, [o]: d })); };

  return (
    <Modal title={`${staff ? 'Danh sách thi, chấm điểm' : 'Coi thi'}: ${exam.title}`} onClose={onClose} width="max-w-6xl">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] sm:text-[11px] text-fg-muted">
        <span className={`px-2 py-0.5 rounded-md border text-[12px] sm:text-[10px] font-semibold ${EXAM_PHASE_CLS[exam.phase]}`}>{EXAM_PHASE_LABEL[exam.phase]}</span>
        <span>{examTimeText(exam)}{exam.grace_minutes ? ` (+${exam.grace_minutes} phút gia hạn)` : ''}</span>
        {exam.room && <span>Phòng {exam.room}</span>}
        <span className="font-mono">{(exam.class_codes || []).join(', ')}</span>
        <span>{exam.allowed_ips?.length ? `IP: ${exam.allowed_ips.join(', ')}` : 'Mọi IP'}</span>
        {exam.require_checkin && <span className="text-amber-600 dark:text-amber-400">Bắt buộc điểm danh</span>}
      </div>
      <p className="text-[13px] sm:text-[11px] text-fg-muted">
        {rows.length} SV · điểm danh <b className="text-fg">{count(r => r.attempt?.checkin_at)}</b> · đã bắt đầu <b className="text-fg">{count(r => r.attempt?.started_at)}</b>
        {' '}· đã nộp <b className="text-fg">{count(r => r.attempt?.attempt > 0)}</b>
        {staff && <> · GV đã chấm <b className="text-fg">{count(r => r.attempt?.score != null)}</b> · thang 0–{fmtScore(exam.max_score)} ·
          {exam.scores_published ? ' đang công bố điểm' : ' chưa công bố điểm'}</>}
        {live && ' · tự tải lại mỗi 15 giây'}
      </p>
      <div className="flex flex-wrap gap-2 [&>*]:grow sm:[&>*]:grow-0">
        <Button variant="primary" icon={UserCheck} busy={busy} disabled={!picked.length} onClick={() => checkin(false)}>Điểm danh ({picked.length})</Button>
        <Button icon={UserX} busy={busy} disabled={!picked.length} onClick={() => checkin(true)}>Bỏ điểm danh</Button>
        {staff && exam.kind === 'quiz' && <Button icon={CheckCheck} busy={busy} onClick={() => accept('quiz')}>Nhận điểm phiếu{picked.length ? ` (${picked.length})` : ''}</Button>}
        {staff && exam.kind === 'file' && exam.ai_enabled && <>
          <Button icon={Bot} busy={busy} onClick={() => aiGrade(false)}>Chấm AI bài chưa chấm</Button>
          {picked.length > 0 && <Button icon={RefreshCw} busy={busy} onClick={() => aiGrade(true)}>Chấm AI lại ({picked.length})</Button>}
          <Button icon={CheckCheck} busy={busy} onClick={() => accept('ai')}>Nhận điểm AI{picked.length ? ` (${picked.length})` : ''}</Button>
        </>}
        {staff && <Button variant="primary" icon={Save} busy={busy} onClick={saveGrades}>Lưu điểm, nhận xét</Button>}
        <Button icon={RefreshCw} onClick={load}>Tải lại</Button>
      </div>
      {!data ? <p className="text-[14px] sm:text-xs text-fg-muted">Đang tải…</p> : (<>
        {/* Điện thoại: thẻ thay cho bảng nhiều cột */}
        <ul className="sm:hidden border border-line rounded-lg divide-y divide-line">
          {rows.length > 0 && (
            <li className="px-3 py-1 bg-elevated">
              <label className="flex items-center gap-3 min-h-11 text-[14px] text-fg-muted">
                <input type="checkbox" className="w-5 h-5" checked={picked.length === rows.length}
                  onChange={e => setPicked(e.target.checked ? rows.map(r => r.owner_id) : [])} />
                Chọn tất cả ({rows.length} SV)
              </label>
            </li>
          )}
          {rows.map(r => (
            <RowCard key={r.owner_id} row={r} name={data.names?.[r.owner_id] || ''} exam={exam} staff={staff} totals={totals}
              draft={drafts[r.owner_id] || { score: '', feedback: '' }} onDraft={setDraft(r.owner_id)}
              picked={picked.includes(r.owner_id)} onPick={v => setPicked(p => (v ? [...p, r.owner_id] : p.filter(x => x !== r.owner_id)))}
              open={open === r.owner_id} onOpen={() => setOpen(o => (o === r.owner_id ? '' : r.owner_id))} />
          ))}
          {!rows.length && <li className="p-4 text-center text-[14px] text-fg-muted">Ca thi chưa có sinh viên dự thi.</li>}
        </ul>
        <div className="hidden sm:block border border-line rounded-lg overflow-x-auto">
          <table className="w-full text-[14px] sm:text-xs">
            <thead className="bg-elevated text-fg-muted text-left">
              <tr>
                <th className="p-2 w-8"><input type="checkbox" aria-label="Chọn tất cả" checked={rows.length > 0 && picked.length === rows.length}
                  onChange={e => setPicked(e.target.checked ? rows.map(r => r.owner_id) : [])} /></th>
                <th className="p-2">Sinh viên</th><th className="p-2">Điểm danh</th><th className="p-2">Bắt đầu</th><th className="p-2">Nộp bài</th>
                {staff && <><th className="p-2">Bài làm</th><th className="p-2">{exam.kind === 'quiz' ? 'Phiếu' : 'AI gợi ý'}</th><th className="p-2">Điểm GV</th></>}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <Row key={r.owner_id} row={r} name={data.names?.[r.owner_id] || ''} exam={exam} staff={staff} totals={totals}
                  draft={drafts[r.owner_id] || { score: '', feedback: '' }} onDraft={setDraft(r.owner_id)}
                  picked={picked.includes(r.owner_id)} onPick={v => setPicked(p => (v ? [...p, r.owner_id] : p.filter(x => x !== r.owner_id)))}
                  open={open === r.owner_id} onOpen={() => setOpen(o => (o === r.owner_id ? '' : r.owner_id))} />
              ))}
              {!rows.length && <tr><td colSpan={8} className="p-3 text-center text-fg-muted">Ca thi chưa có sinh viên dự thi.</td></tr>}
            </tbody>
          </table>
        </div>
      </>)}
      <p className="text-[12px] sm:text-[10px] text-fg-subtle">Cập nhật {formatDateTime(new Date().toISOString())}</p>
    </Modal>
  );
}
