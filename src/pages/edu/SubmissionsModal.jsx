// Bài nộp của một bài tập (GV): tải bài, chấm AI (chạy nền trên AI Platform, AI Tokens tính cho người bấm), xem tiêu chí
// AI chấm, nhận điểm AI hoặc tự nhập điểm / nhận xét, lưu. SV chỉ thấy điểm khi bài tập đã "Công bố điểm".
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, CheckCheck, ChevronDown, ChevronRight, Download, RefreshCw, Save } from 'lucide-react';
import { eduAPI } from '../../services/api';
import Markdown from '../../components/Markdown';
import { Button, Modal, Notice } from '../identity/shared';
import { AI_STATUS_LABEL, fmtScore, formatDateTime } from './utils';

export function AIDetail({ s }) {
  return (
    <div className="flex flex-col gap-2 text-[13px] sm:text-xs">
      {s.ai_criteria?.length > 0 && (
        <table className="w-full max-sm:break-words">
          <thead className="text-fg-muted text-left"><tr><th className="p-1">Tiêu chí</th><th className="p-1">Điểm</th><th className="p-1">Nhận xét</th></tr></thead>
          <tbody>
            {s.ai_criteria.map((c, i) => (
              <tr key={i} className="border-t border-line align-top">
                <td className="p-1">{c.name}</td><td className="p-1 whitespace-nowrap">{fmtScore(c.score)}{c.max != null ? ` / ${fmtScore(c.max)}` : ''}</td>
                <td className="p-1 text-fg-muted">{c.comment}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {s.ai_feedback && <div className="prose prose-sm dark:prose-invert max-w-none text-xs"><Markdown>{s.ai_feedback}</Markdown></div>}
      <span className="text-[12px] sm:text-[10px] text-fg-subtle">Mô hình {s.ai_model} · {formatDateTime(s.ai_at)}{s.ai_meta?.usage?.total_tokens ? ` · ${s.ai_meta.usage.total_tokens} token` : ''}</span>
    </div>
  );
}

function Row({ row, name, a, draft, onDraft, picked, onPick, open, onOpen }) {
  const s = row.submission;
  const download = (f) => eduAPI.download(`/assignments/${a.id}/submissions/${encodeURIComponent(row.owner_id)}/files/${encodeURIComponent(f.name)}`, `${row.owner_id}_${f.name}`);
  return (
    <>
      <tr className="border-t border-line align-top">
        <td className="p-2"><input type="checkbox" checked={picked} disabled={!s} onChange={e => onPick(e.target.checked)} aria-label={`Chọn ${row.owner_id}`} /></td>
        <td className="p-2">
          <button onClick={onOpen} disabled={!s} className="flex items-start gap-1 text-left disabled:cursor-default">
            {s ? (open ? <ChevronDown size={12} className="mt-0.5" /> : <ChevronRight size={12} className="mt-0.5" />) : <span className="w-3" />}
            <span><span className="font-mono">{row.owner_id}</span><span className="block text-fg-muted">{name}{row.left_class ? ' (đã rời lớp)' : ''}</span></span>
          </button>
        </td>
        <td className="p-2 whitespace-nowrap">
          {s?.submitted_at && s.attempt ? <>{formatDateTime(s.submitted_at)}{s.late && <span className="block text-amber-600 dark:text-amber-400">Trễ hạn</span>}
            {s.attempt > 1 && <span className="block text-fg-subtle">lần {s.attempt}</span>}</> : <span className="text-fg-subtle">Chưa nộp</span>}
        </td>
        <td className="p-2">
          {(s?.files || []).map(f => (
            <button key={f.name} onClick={() => download(f)} className="flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline max-w-[12rem] truncate" title={f.name}>
              <Download size={11} className="shrink-0" />{f.name}
            </button>
          ))}
          {s?.text && <span className="block text-fg-muted max-w-[12rem] truncate" title={s.text}>“{s.text}”</span>}
        </td>
        <td className="p-2 whitespace-nowrap">
          {s?.ai_status === 'done' && <b className="text-violet-700 dark:text-violet-300">{fmtScore(s.ai_score)}</b>}
          {s?.ai_status && s.ai_status !== 'done' && (
            <span className={s.ai_status === 'failed' ? 'text-red-600 dark:text-red-400' : 'text-fg-muted animate-pulse'} title={s.ai_error}>{AI_STATUS_LABEL[s.ai_status]}</span>
          )}
        </td>
        <td className="p-2">
          <input type="number" min="0" max={a.max_score} step="0.25" value={draft.score} disabled={!s && draft.score === ''}
            onChange={e => onDraft({ ...draft, score: e.target.value })} aria-label={`Điểm ${row.owner_id}`}
            className="w-20 bg-elevated border border-line rounded-md px-2 py-1 text-xs" />
        </td>
      </tr>
      {open && s && (
        <tr className="bg-elevated/40">
          <td />
          <td colSpan={5} className="p-3">
            <div className="grid gap-3 md:grid-cols-2">
              <div>{s.ai_status === 'done' ? <AIDetail s={s} /> : <p className="text-xs text-fg-muted">{s.ai_error || 'Chưa có kết quả chấm AI.'}</p>}</div>
              <label className="flex flex-col gap-1 text-[11px] text-fg-muted">
                Nhận xét của GV (SV thấy khi công bố điểm)
                <textarea rows={5} value={draft.feedback} onChange={e => onDraft({ ...draft, feedback: e.target.value })}
                  className="bg-elevated border border-line rounded-md px-2 py-1 text-xs text-fg" />
              </label>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

// Điện thoại: một thẻ cho mỗi SV thay cho một dòng bảng (cùng trường, cùng thao tác: chọn, mở chi tiết AI / nhận xét, nhập điểm)
function RowCard({ row, name, a, draft, onDraft, picked, onPick, open, onOpen }) {
  const s = row.submission;
  const download = (f) => eduAPI.download(`/assignments/${a.id}/submissions/${encodeURIComponent(row.owner_id)}/files/${encodeURIComponent(f.name)}`, `${row.owner_id}_${f.name}`);
  return (
    <li className="px-3 py-3 flex flex-col gap-2 text-[14px]">
      <div className="flex items-start gap-3">
        <input type="checkbox" checked={picked} disabled={!s} onChange={e => onPick(e.target.checked)} aria-label={`Chọn ${row.owner_id}`} className="w-5 h-5 mt-0.5 shrink-0" />
        <button onClick={onOpen} disabled={!s} className="flex-1 min-w-0 flex items-start gap-1 text-left disabled:cursor-default">
          {s ? (open ? <ChevronDown size={16} className="mt-0.5 shrink-0" /> : <ChevronRight size={16} className="mt-0.5 shrink-0" />) : <span className="w-4 shrink-0" />}
          <span className="min-w-0">
            <span className="font-mono font-semibold text-fg-strong break-all">{row.owner_id}</span>
            <span className="block text-[13px] text-fg-muted break-words">{name}{row.left_class ? ' (đã rời lớp)' : ''}</span>
          </span>
        </button>
        <input type="number" min="0" max={a.max_score} step="0.25" value={draft.score} disabled={!s && draft.score === ''}
          onChange={e => onDraft({ ...draft, score: e.target.value })} aria-label={`Điểm ${row.owner_id}`}
          className="w-20 shrink-0 bg-elevated border border-line rounded-md px-2 py-2 text-base" />
      </div>
      <div className="pl-8 flex flex-wrap gap-x-3 gap-y-1 text-[13px]">
        {s?.submitted_at && s.attempt ? (
          <span>{formatDateTime(s.submitted_at)}{s.late && <span className="text-amber-600 dark:text-amber-400"> · Trễ hạn</span>}
            {s.attempt > 1 && <span className="text-fg-subtle"> · lần {s.attempt}</span>}</span>
        ) : <span className="text-fg-subtle">Chưa nộp</span>}
        {s?.ai_status === 'done' && <span className="text-fg-muted">AI gợi ý <b className="text-violet-700 dark:text-violet-300">{fmtScore(s.ai_score)}</b></span>}
        {s?.ai_status && s.ai_status !== 'done' && (
          <span className={s.ai_status === 'failed' ? 'text-red-600 dark:text-red-400' : 'text-fg-muted animate-pulse'} title={s.ai_error}>{AI_STATUS_LABEL[s.ai_status]}</span>
        )}
      </div>
      {(s?.files?.length > 0 || s?.text) && (
        <div className="pl-8 flex flex-col gap-0.5 text-[13px] min-w-0">
          {(s?.files || []).map(f => (
            <button key={f.name} onClick={() => download(f)} className="flex items-center gap-1.5 min-h-10 text-left text-blue-600 dark:text-blue-400 hover:underline min-w-0" title={f.name}>
              <Download size={14} className="shrink-0" /><span className="truncate">{f.name}</span>
            </button>
          ))}
          {s?.text && <span className="block text-fg-muted line-clamp-2 break-words" title={s.text}>“{s.text}”</span>}
        </div>
      )}
      {open && s && (
        <div className="mt-1 p-3 rounded-lg bg-elevated/40 flex flex-col gap-3">
          <div>{s.ai_status === 'done' ? <AIDetail s={s} /> : <p className="text-[14px] text-fg-muted">{s.ai_error || 'Chưa có kết quả chấm AI.'}</p>}</div>
          <label className="flex flex-col gap-1 text-[13px] text-fg-muted">
            Nhận xét của GV (SV thấy khi công bố điểm)
            <textarea rows={5} value={draft.feedback} onChange={e => onDraft({ ...draft, feedback: e.target.value })}
              className="bg-elevated border border-line rounded-md px-2.5 py-2 text-base text-fg" />
          </label>
        </div>
      )}
    </li>
  );
}

export default function SubmissionsModal({ assignment, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [picked, setPicked] = useState([]);
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const dirty = useRef(new Set());

  const load = useCallback(async () => {
    const res = await eduAPI.submissions(assignment.id);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không tải được bài nộp.' }); return; }
    setData(res);
    setDrafts(d => {
      const next = { ...d };
      res.rows.forEach(r => {
        if (!dirty.current.has(r.owner_id)) {
          next[r.owner_id] = { score: r.submission?.score ?? '', feedback: r.submission?.feedback || '' };
        }
      });
      return next;
    });
  }, [assignment.id]);

  useEffect(() => { load(); }, [load]);
  const pending = (data?.rows || []).some(r => ['queued', 'running'].includes(r.submission?.ai_status));
  useEffect(() => {
    if (!pending) return undefined;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [pending, load]);

  const a = data?.assignment || assignment;
  const rows = data?.rows || [];
  const submitted = rows.filter(r => r.submission?.submitted_at && (r.submission.files?.length || r.submission.text));
  const done = async (res, ok) => {
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Thao tác không thành công.' }); return false; }
    setNotice({ type: 'success', text: ok(res) });
    await load();
    onChanged?.();
    return true;
  };
  const aiGrade = async (ownerIds, regrade) => {
    setBusy(true);
    await done(await eduAPI.aiGrade(a.id, { owner_ids: ownerIds, regrade }),
      res => (res.queued.length ? `Đã xếp ${res.queued.length} bài chờ chấm AI (${res.model}). Kết quả tự cập nhật.` : 'Không có bài nào cần chấm AI.'));
  };
  const acceptAI = async () => {
    setBusy(true);
    dirty.current.clear();
    await done(await eduAPI.acceptAI(a.id, picked.length ? picked : null), res => `Đã nhận điểm AI cho ${res.updated} bài chưa có điểm GV.`);
  };
  const saveGrades = async () => {
    const grades = [...dirty.current].map(o => ({
      owner_id: o, score: drafts[o].score === '' ? null : Number(drafts[o].score), feedback: drafts[o].feedback || '',
    }));
    if (!grades.length) { setNotice({ type: 'info', text: 'Chưa có điểm nào thay đổi.' }); return; }
    setBusy(true);
    const ok = await done(await eduAPI.setGrades(a.id, grades), res => `Đã lưu điểm ${res.updated} sinh viên.`);
    if (ok) { dirty.current.clear(); load(); }
  };
  const setDraft = (o) => (d) => { dirty.current.add(o); setDrafts(x => ({ ...x, [o]: d })); };

  return (
    <Modal title={`Bài nộp: ${a.title}`} onClose={onClose} width="max-w-5xl">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <p className="text-[13px] sm:text-[11px] text-fg-muted">
        {submitted.length}/{rows.length} SV đã nộp · thang điểm 0–{fmtScore(a.max_score)} · điểm AI chỉ là gợi ý; SV thấy điểm GV khi bài tập đã
        {a.scores_published ? ' công bố điểm (đang công bố).' : ' "Công bố điểm" (chưa công bố).'}
      </p>
      {/* Điện thoại: các nút chia đều theo hàng */}
      <div className="flex flex-wrap gap-2 max-sm:[&>*]:flex-1 max-sm:[&>*]:basis-[45%]">
        {a.ai_enabled && <Button variant="primary" icon={Bot} busy={busy} onClick={() => aiGrade(null, false)}>Chấm AI bài chưa chấm</Button>}
        {a.ai_enabled && <Button icon={RefreshCw} busy={busy} disabled={!picked.length} onClick={() => aiGrade(picked, true)}>Chấm AI lại ({picked.length})</Button>}
        <Button icon={CheckCheck} busy={busy} onClick={acceptAI}>Nhận điểm AI{picked.length ? ` (${picked.length})` : ' (bài chưa có điểm GV)'}</Button>
        <Button variant="primary" icon={Save} busy={busy} onClick={saveGrades}>Lưu điểm, nhận xét</Button>
        <Button icon={RefreshCw} onClick={load}>Tải lại</Button>
      </div>
      {!data ? <p className="text-[14px] sm:text-xs text-fg-muted">Đang tải…</p> : (
        <>
        <div className="sm:hidden border border-line rounded-lg">
          <label className="flex items-center gap-3 px-3 min-h-11 bg-elevated text-[13px] text-fg-muted rounded-t-lg">
            <input type="checkbox" className="w-5 h-5" aria-label="Chọn mọi bài đã nộp" checked={submitted.length > 0 && picked.length === submitted.length}
              onChange={e => setPicked(e.target.checked ? submitted.map(r => r.owner_id) : [])} />
            Chọn mọi bài đã nộp
          </label>
          <ul className="divide-y divide-line border-t border-line">
            {rows.map(r => (
              <RowCard key={r.owner_id} row={r} name={data.names?.[r.owner_id] || ''} a={a}
                draft={drafts[r.owner_id] || { score: '', feedback: '' }} onDraft={setDraft(r.owner_id)}
                picked={picked.includes(r.owner_id)} onPick={v => setPicked(p => (v ? [...p, r.owner_id] : p.filter(x => x !== r.owner_id)))}
                open={open === r.owner_id} onOpen={() => setOpen(o => (o === r.owner_id ? '' : r.owner_id))} />
            ))}
            {!rows.length && <li className="p-3 text-center text-[14px] text-fg-muted">Lớp chưa có sinh viên.</li>}
          </ul>
        </div>
        <div className="hidden sm:block border border-line rounded-lg overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-elevated text-fg-muted text-left">
              <tr>
                <th className="p-2 w-8"><input type="checkbox" aria-label="Chọn mọi bài đã nộp" checked={submitted.length > 0 && picked.length === submitted.length}
                  onChange={e => setPicked(e.target.checked ? submitted.map(r => r.owner_id) : [])} /></th>
                <th className="p-2">Sinh viên</th><th className="p-2">Nộp lúc</th><th className="p-2">Bài nộp</th><th className="p-2">AI gợi ý</th><th className="p-2">Điểm GV</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <Row key={r.owner_id} row={r} name={data.names?.[r.owner_id] || ''} a={a}
                  draft={drafts[r.owner_id] || { score: '', feedback: '' }} onDraft={setDraft(r.owner_id)}
                  picked={picked.includes(r.owner_id)} onPick={v => setPicked(p => (v ? [...p, r.owner_id] : p.filter(x => x !== r.owner_id)))}
                  open={open === r.owner_id} onOpen={() => setOpen(o => (o === r.owner_id ? '' : r.owner_id))} />
              ))}
              {!rows.length && <tr><td colSpan={6} className="p-3 text-center text-fg-muted">Lớp chưa có sinh viên.</td></tr>}
            </tbody>
          </table>
        </div>
        </>
      )}
    </Modal>
  );
}
