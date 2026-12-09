// Bảng điểm của Lớp HP theo trọng số môn: điểm từng bài tập và ca thi (thang của bài / ca thi), điểm thành phần thang 10 (TB có hệ số các bài
// đã chấm; quá hạn không nộp = 0), Quá trình (TH + GK), Tổng kết. GV nhập đè điểm thành phần (vd. điểm thi) – bỏ trống để
// dùng lại điểm tính. SV chỉ thấy dòng của mình, chỉ các bài đã công bố điểm.
import React, { useState } from 'react';
import { Download, Save } from 'lucide-react';
import { eduAPI } from '../../services/api';
import { Button, Notice } from '../identity/shared';
import { fmtScore } from './utils';

const CELL_CLS = { missing: 'text-red-600 dark:text-red-400', submitted: 'text-amber-600 dark:text-amber-400', open: 'text-fg-subtle' };

function ComponentCell({ value, editable, onSave }) {
  const [text, setText] = useState(value?.source === 'manual' ? String(value.score) : '');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!editable || !editing) {
    return (
      <button disabled={!editable} onClick={() => setEditing(true)} title={value?.source === 'manual' ? `Nhập tay${value.note ? `: ${value.note}` : ''}` : editable ? 'Bấm để nhập đè' : ''}
        className={`w-full min-h-10 sm:min-h-0 text-center ${value?.source === 'manual' ? 'font-semibold text-blue-700 dark:text-blue-300' : ''} ${editable ? 'hover:underline' : ''}`}>
        {fmtScore(value?.score)}{value?.source === 'manual' ? '*' : ''}
      </button>
    );
  }
  const save = async () => {
    setBusy(true);
    const ok = await onSave(text.trim() === '' ? null : Number(text.replace(',', '.')));
    setBusy(false);
    if (ok) setEditing(false);
  };
  return (
    <span className="flex items-center gap-1">
      <input autoFocus value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false); }}
        placeholder="tự tính" className="w-16 sm:w-14 bg-elevated border border-line rounded px-1.5 py-1.5 sm:px-1 sm:py-0.5 text-base sm:text-xs" aria-label="Điểm thành phần" />
      <Button variant="primary" icon={Save} busy={busy} onClick={save} className="!px-2.5 !py-2.5 sm:!px-1.5 sm:!py-1" aria-label="Lưu" />
    </span>
  );
}

export default function GradebookPanel({ data, onChanged }) {
  const [notice, setNotice] = useState(null);
  if (!data) return <p className="text-[14px] sm:text-xs text-fg-muted">Đang tải…</p>;
  const comps = data.components.filter(c => c.weight > 0);
  const name = (o) => data.names?.[o] || '';
  const saveComponent = (owner, comp) => async (score) => {
    const res = await eduAPI.setComponent({ term_id: data.term_id, course_id: data.course_id, owner_id: owner, component: comp, score, note: '' });
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không lưu được điểm.' }); return false; }
    onChanged();
    return true;
  };

  return (
    <div className="flex flex-col gap-3">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] sm:text-[11px] text-fg-muted">
          Trọng số: {data.components.map(c => `${c.label} ${fmtScore(c.weight)}%`).join(' · ')}.
          {data.manage ? ' Bấm vào điểm thành phần để nhập đè (dấu *), bỏ trống để dùng lại điểm tính từ bài tập.' : ' Điểm tạm tính từ các bài đã công bố.'}
        </p>
        {data.manage && <Button icon={Download} className="max-sm:w-full" onClick={() => eduAPI.download(`/classes/${encodeURIComponent(data.class_code)}/gradebook.csv`, `BangDiem_${data.class_code}.csv`)}>Tải CSV</Button>}
      </div>
      {/* Bảng rộng (mỗi bài tập / ca thi một cột): điện thoại vẫn giữ dạng bảng, cuộn ngang trong khung, cột Sinh viên dính bên trái */}
      <div className="border border-line rounded-lg overflow-x-auto overscroll-x-contain">
        <table className="w-full text-[13px] sm:text-xs">
          <thead className="bg-elevated text-fg-muted">
            <tr>
              <th className="p-2 text-left sticky left-0 bg-elevated">Sinh viên</th>
              {data.assignments.map(a => (
                <th key={a.id} className={`p-2 font-normal max-w-[8rem] ${a.kind === 'exam' ? 'bg-amber-500/5' : ''}`} title={`${a.kind === 'exam' ? 'Ca thi: ' : ''}${a.title} (${a.class_code || (a.classes || []).join(', ')})`}>
                  <span className="block truncate max-w-[8rem]">{a.title}</span><span className="text-[11px] sm:text-[10px] text-fg-subtle">{a.kind === 'exam' ? 'THI ' : ''}{a.component.toUpperCase()} /{fmtScore(a.max_score)}</span>
                </th>
              ))}
              {comps.map(c => <th key={c.id} className="p-2 bg-blue-600/5">{c.label}<span className="block text-[11px] sm:text-[10px] font-normal">{fmtScore(c.weight)}%</span></th>)}
              <th className="p-2">Quá trình</th><th className="p-2">Tổng kết</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map(r => (
              <tr key={r.owner_id} className="border-t border-line">
                <td className="p-2 sticky left-0 bg-card whitespace-nowrap max-sm:whitespace-normal max-sm:min-w-[7rem] max-sm:max-w-[9rem]"><span className="font-mono">{r.owner_id}</span>
                  {name(r.owner_id) && <span className="block text-fg-muted">{name(r.owner_id)}</span>}
                  {r.lab && <span className="block text-[11px] sm:text-[10px] text-fg-subtle">{r.lab.split('_').pop()}</span>}
                </td>
                {data.assignments.map(a => {
                  const c = r.cells[a.id];
                  return <td key={a.id} className={`p-2 text-center ${CELL_CLS[c?.state] || ''} ${a.kind === 'exam' ? 'bg-amber-500/5' : ''}`} title={(a.kind === 'exam' ? { missing: 'Vắng thi', submitted: 'Đã nộp, chưa chấm', open: 'Chưa thi' } : { missing: 'Không nộp', submitted: 'Đã nộp, chưa chấm', open: 'Chưa tới hạn' })[c?.state] || ''}>
                    {c ? (c.state === 'submitted' ? 'nộp' : fmtScore(c.score)) : ''}</td>;
                })}
                {comps.map(c => (
                  <td key={c.id} className="p-2 bg-blue-600/5">
                    <ComponentCell key={`${r.owner_id}-${c.id}-${r.components[c.id]?.score}-${r.components[c.id]?.source}`}
                      value={r.components[c.id]} editable={data.manage} onSave={saveComponent(r.owner_id, c.id)} />
                  </td>
                ))}
                <td className="p-2 text-center font-semibold">{fmtScore(r.process)}</td>
                <td className="p-2 text-center font-bold text-fg-strong">{fmtScore(r.total)}</td>
              </tr>
            ))}
            {!data.rows.length && <tr><td colSpan={data.assignments.length + comps.length + 3} className="p-3 text-center text-fg-muted">Chưa có sinh viên.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
