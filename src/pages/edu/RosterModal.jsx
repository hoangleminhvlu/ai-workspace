// Danh sách một Lớp HP: GV, người giám sát, SV. canManage (Quản trị đào tạo / Trưởng Bộ môn / người giám sát môn):
// gỡ SV khỏi môn, phân công GV (người đầu là GV phụ trách). AI Platform kiểm tra quyền ở từng API.
import React, { useCallback, useEffect, useState } from 'react';
import { Save, UserMinus } from 'lucide-react';
import { eduAPI } from '../../services/api';
import { Button, Field, Modal, Notice, inputCls } from '../identity/shared';
import { ROLE_LABEL, splitOwnerIds } from './utils';

export default function RosterModal({ classCode, title, canManage = false, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [notice, setNotice] = useState(null);
  const [picked, setPicked] = useState([]);
  const [teachers, setTeachers] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    const res = await eduAPI.roster(classCode);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không tải được danh sách lớp.' }); return; }
    setData(res);
    setTeachers(res.staff.map(s => s.owner_id).join(', '));
    setPicked([]);
  }, [classCode]);

  useEffect(() => { load(); }, [load]);

  const name = (owner) => data?.names?.[owner] || '';
  const done = async (res, ok) => {
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Thao tác không thành công.' }); return; }
    const warn = (res.warnings || []).join(' ');
    setNotice({ type: warn ? 'info' : 'success', text: warn ? `${ok} Lưu ý: ${warn}` : ok });
    await load();
    onChanged?.();
  };
  const remove = async () => {
    if (!picked.length || !window.confirm(`Gỡ ${picked.length} sinh viên khỏi môn (cả lớp lý thuyết và nhóm TH)?`)) return;
    setBusy(true);
    done(await eduAPI.removeStudents(classCode, picked), `Đã gỡ ${picked.length} sinh viên.`);
  };
  const saveTeachers = async () => {
    setBusy(true);
    done(await eduAPI.setTeachers(classCode, splitOwnerIds(teachers)), 'Đã phân công giảng viên.');
  };

  const students = (data?.students || []).filter(s => !q || `${s.owner_id} ${name(s.owner_id)}`.toLowerCase().includes(q.toLowerCase()));
  const allPicked = students.length > 0 && students.every(s => picked.includes(s.owner_id));

  return (
    <Modal title={title || classCode} onClose={onClose} width="max-w-3xl">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {!data ? <p className="text-[14px] sm:text-xs text-fg-muted">Đang tải…</p> : (
        <>
          <div className="grid gap-3 sm:gap-2 sm:grid-cols-2 text-[14px] sm:text-xs">
            <div>
              <h4 className="font-semibold text-fg-strong mb-1">Giảng viên</h4>
              {data.staff.length === 0 && <p className="text-fg-muted">Chưa phân công.</p>}
              {data.staff.map(s => <p key={s.owner_id}>{name(s.owner_id) || s.owner_id} <span className="font-mono text-fg-muted">({s.owner_id})</span> – {ROLE_LABEL[s.role]}</p>)}
            </div>
            <div>
              <h4 className="font-semibold text-fg-strong mb-1">Giám sát học vụ của môn</h4>
              {data.supervisors.length === 0 && <p className="text-fg-muted">Chưa có.</p>}
              {data.supervisors.map(o => <p key={o}>{name(o) || o} <span className="font-mono text-fg-muted">({o})</span></p>)}
            </div>
          </div>
          {canManage && (
            <Field label="Phân công giảng viên (mã định danh, người đầu là GV phụ trách)" hint="Người không còn trong danh sách sẽ thôi dạy lớp này.">
              <div className="flex gap-2">
                <input value={teachers} onChange={e => setTeachers(e.target.value)} className={inputCls} placeholder="GV001, GV002" />
                <Button variant="primary" icon={Save} busy={busy} onClick={saveTeachers}>Lưu</Button>
              </div>
            </Field>
          )}
          {/* Điện thoại: ô tìm kiếm và nút Gỡ xuống dòng dưới tiêu đề, chiếm cả bề ngang */}
          <div className="flex flex-col items-stretch sm:flex-row sm:items-center justify-between gap-2">
            <h4 className="text-[15px] sm:text-xs font-semibold text-fg-strong">Sinh viên ({data.students.length})</h4>
            <div className="flex items-center gap-2">
              <div className="flex-1 sm:flex-none sm:w-44"><input value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm mã, họ tên" className={inputCls} /></div>
              {canManage && <Button variant="ghostDanger" icon={UserMinus} busy={busy} disabled={!picked.length} onClick={remove}>Gỡ ({picked.length})</Button>}
            </div>
          </div>
          {/* Điện thoại: danh sách thẻ thay cho bảng */}
          <div className="sm:hidden border border-line rounded-lg overflow-hidden">
            {canManage && (
              <label className="flex items-center gap-3 px-3 min-h-11 bg-elevated text-[13px] text-fg-muted">
                <input type="checkbox" className="w-5 h-5" aria-label="Chọn tất cả" checked={allPicked}
                  onChange={e => setPicked(e.target.checked ? students.map(s => s.owner_id) : [])} />
                Chọn tất cả
              </label>
            )}
            <ul className={`divide-y divide-line ${canManage ? 'border-t border-line' : ''}`}>
              {students.map(s => {
                const body = (
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] text-fg-strong break-words">{name(s.owner_id) || s.owner_id}</span>
                    <span className="block text-[12px] text-fg-muted"><span className="font-mono break-all">{s.owner_id}</span> · {{ self: 'Tự đăng ký', placed: 'Được xếp', import: 'Nhập từ AI-LMS' }[s.source] || s.source}</span>
                  </span>
                );
                return (
                  <li key={s.owner_id}>
                    {canManage ? (
                      <label className="flex items-center gap-3 px-3 py-2.5 active:bg-hover">
                        <input type="checkbox" className="w-5 h-5 shrink-0" aria-label={`Chọn ${s.owner_id}`} checked={picked.includes(s.owner_id)}
                          onChange={e => setPicked(p => (e.target.checked ? [...p, s.owner_id] : p.filter(x => x !== s.owner_id)))} />
                        {body}
                      </label>
                    ) : <div className="flex px-3 py-2.5">{body}</div>}
                  </li>
                );
              })}
              {students.length === 0 && <li className="p-3 text-center text-[14px] text-fg-muted">Không có sinh viên.</li>}
            </ul>
          </div>
          <div className="hidden sm:block border border-line rounded-lg overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-elevated text-fg-muted">
                <tr>
                  {canManage && <th className="w-8 p-2"><input type="checkbox" aria-label="Chọn tất cả" checked={allPicked}
                    onChange={e => setPicked(e.target.checked ? students.map(s => s.owner_id) : [])} /></th>}
                  <th className="p-2 text-left">Mã</th><th className="p-2 text-left">Họ tên</th><th className="p-2 text-left">Nguồn</th>
                </tr>
              </thead>
              <tbody>
                {students.map(s => (
                  <tr key={s.owner_id} className="border-t border-line">
                    {canManage && <td className="p-2"><input type="checkbox" aria-label={`Chọn ${s.owner_id}`} checked={picked.includes(s.owner_id)}
                      onChange={e => setPicked(p => (e.target.checked ? [...p, s.owner_id] : p.filter(x => x !== s.owner_id)))} /></td>}
                    <td className="p-2 font-mono">{s.owner_id}</td>
                    <td className="p-2">{name(s.owner_id)}</td>
                    <td className="p-2 text-fg-muted">{{ self: 'Tự đăng ký', placed: 'Được xếp', import: 'Nhập từ AI-LMS' }[s.source] || s.source}</td>
                  </tr>
                ))}
                {students.length === 0 && <tr><td colSpan={4} className="p-3 text-center text-fg-muted">Không có sinh viên.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  );
}
