// Hộp thoại quản lý Tốt nghiệp: cấu hình học kỳ (môn, chuyên ngành, tiêu chí + trọng số, khung giờ giữa kỳ, thời hạn đề
// xuất, công bố kết quả), Hội đồng (thành viên, giờ, phòng), hồ sơ (GVHD, đề tài, Hội đồng, khung giờ). AI Platform kiểm tra quyền.
import React, { useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { eduAPI } from '../../services/api';
import { Button, Field, FieldGroup, Modal, Notice, controlCls, inputCls } from '../identity/shared';
import { COUNCIL_ROLE_LABEL, fromLocalInput, splitOwnerIds, toLocalInput } from './utils';

const rowCls = 'flex flex-wrap items-center gap-2';
// Điện thoại: dòng nhiều ô xuống nhiều hàng, có đường kẻ ngăn giữa các dòng
const wideRowCls = `${rowCls} max-sm:border-b max-sm:border-line max-sm:pb-2.5`;
const delCls = 'p-2 -m-1 sm:p-0 sm:m-0 text-red-600 dark:text-red-400';
const small = `${inputCls} py-1 max-sm:py-2.5`;

function useSave(onDone) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const run = async (fn, okText) => {
    setBusy(true);
    const res = await fn();
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không lưu được.' }); return null; }
    if (okText) setNotice({ type: 'success', text: okText });
    onDone?.(res);
    return res;
  };
  return { busy, notice, setNotice, run };
}

export function SettingsModal({ term, settings, onClose, onSaved }) {
  const [f, setF] = useState(() => ({
    grad: settings.grad_course_ids.join(', '), intern: settings.intern_course_ids.join(', '),
    specs: settings.specs.map(s => ({ ...s })), criteria: settings.criteria.map(c => ({ ...c })),
    council_weight: settings.council_weight, mentor_weight: settings.mentor_weight,
    slots: settings.midterm_slots.map(s => ({ ...s, start_at: toLocalInput(s.start_at), end_at: toLocalInput(s.end_at), capacity: s.capacity ?? '' })),
    reg_start: toLocalInput(settings.reg_start), reg_end: toLocalInput(settings.reg_end),
  }));
  const { busy, notice, run } = useSave(onSaved);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const setRow = (k, i, key, v) => setF(x => ({ ...x, [k]: x[k].map((r, j) => (j === i ? { ...r, [key]: v } : r)) }));
  const addRow = (k, row) => setF(x => ({ ...x, [k]: [...x[k], row] }));
  const delRow = (k, i) => setF(x => ({ ...x, [k]: x[k].filter((_, j) => j !== i) }));
  const total = f.criteria.reduce((s, c) => s + Number(c.weight || 0), 0);
  const save = () => run(() => eduAPI.gradSettings(term, {
    grad_course_ids: splitOwnerIds(f.grad), intern_course_ids: splitOwnerIds(f.intern),
    specs: f.specs.filter(s => s.code.trim()), criteria: f.criteria.map(c => ({ ...c, weight: Number(c.weight) })),
    council_weight: Number(f.council_weight), mentor_weight: Number(f.mentor_weight),
    midterm_slots: f.slots.filter(s => s.id.trim()).map(s => ({ id: s.id.trim(), room: s.room || '', start_at: fromLocalInput(s.start_at),
      end_at: fromLocalInput(s.end_at), capacity: s.capacity === '' ? null : Number(s.capacity) })),
    reg_start: fromLocalInput(f.reg_start), reg_end: fromLocalInput(f.reg_end),
  }), 'Đã lưu cấu hình Tốt nghiệp & Thực tập.');

  return (
    <Modal title={`Cấu hình Tốt nghiệp & Thực tập – HK${term}`} onClose={onClose} width="max-w-3xl">
      <Notice notice={notice} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Môn Tốt nghiệp (mã môn)" hint="SV học Lớp HP của các môn này được đề xuất đề tài.">
          <textarea rows={2} value={f.grad} onChange={e => set('grad', e.target.value)} className={`${inputCls} font-mono`} />
        </Field>
        <Field label="Môn Thực tập (mã môn)" hint="SV học Lớp HP của các môn này được đăng ký Xưởng thực tập.">
          <textarea rows={2} value={f.intern} onChange={e => set('intern', e.target.value)} className={`${inputCls} font-mono`} />
        </Field>
      </div>
      <FieldGroup label="Chuyên ngành">
        <div className="flex flex-col gap-1.5">
          {f.specs.map((s, i) => (
            <div key={i} className={rowCls}>
              <input value={s.code} onChange={e => setRow('specs', i, 'code', e.target.value)} placeholder="CNPM" className={`${small} w-24 font-mono`} aria-label="Mã chuyên ngành" />
              <input value={s.name} onChange={e => setRow('specs', i, 'name', e.target.value)} placeholder="Công nghệ Phần mềm" className={`${small} flex-1`} aria-label="Tên chuyên ngành" />
              <button type="button" onClick={() => delRow('specs', i)} aria-label="Xóa chuyên ngành" className={delCls}><Trash2 size={18} className="sm:w-3 sm:h-3" /></button>
            </div>
          ))}
          <Button icon={Plus} onClick={() => addRow('specs', { code: '', name: '' })} className="self-start">Thêm chuyên ngành</Button>
        </div>
      </FieldGroup>
      <FieldGroup label={`Tiêu chí chấm của thành viên Hội đồng (thang 10, tổng trọng số ${total})`}>
        <div className="flex flex-col gap-1.5">
          {f.criteria.map((c, i) => (
            <div key={i} className={rowCls}>
              <input value={c.key} onChange={e => setRow('criteria', i, 'key', e.target.value)} className={`${small} w-24 font-mono`} aria-label="Mã tiêu chí" />
              <input value={c.label} onChange={e => setRow('criteria', i, 'label', e.target.value)} className={`${small} flex-1`} aria-label="Tên tiêu chí" />
              <input type="number" min="1" value={c.weight} onChange={e => setRow('criteria', i, 'weight', e.target.value)} className={`${small} w-20`} aria-label="Trọng số" />
              <button type="button" onClick={() => delRow('criteria', i)} aria-label="Xóa tiêu chí" className={delCls}><Trash2 size={18} className="sm:w-3 sm:h-3" /></button>
            </div>
          ))}
          <Button icon={Plus} onClick={() => addRow('criteria', { key: '', label: '', weight: 10 })} className="self-start">Thêm tiêu chí</Button>
        </div>
      </FieldGroup>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Trọng số Hội đồng"><input type="number" min="0" value={f.council_weight} onChange={e => set('council_weight', e.target.value)} className={inputCls} /></Field>
        <Field label="Trọng số GVHD"><input type="number" min="0" value={f.mentor_weight} onChange={e => set('mentor_weight', e.target.value)} className={inputCls} /></Field>
        <Field label="Mở đề xuất đề tài"><input type="datetime-local" value={f.reg_start} onChange={e => set('reg_start', e.target.value)} className={inputCls} /></Field>
        <Field label="Hạn đề xuất đề tài"><input type="datetime-local" value={f.reg_end} onChange={e => set('reg_end', e.target.value)} className={inputCls} /></Field>
      </div>
      <FieldGroup label="Khung giờ Bảo vệ giữa kỳ (SV tự đăng ký)">
        <div className="flex flex-col gap-1.5">
          {f.slots.map((s, i) => (
            <div key={i} className={wideRowCls}>
              <input value={s.id} onChange={e => setRow('slots', i, 'id', e.target.value)} placeholder="001" className={`${small} w-16 font-mono`} aria-label="Mã khung giờ" />
              <input type="datetime-local" value={s.start_at} onChange={e => setRow('slots', i, 'start_at', e.target.value)} className={`${small} w-48 max-sm:w-full`} aria-label="Bắt đầu" />
              <input type="datetime-local" value={s.end_at} onChange={e => setRow('slots', i, 'end_at', e.target.value)} className={`${small} w-48 max-sm:w-full`} aria-label="Kết thúc" />
              <input value={s.room} onChange={e => setRow('slots', i, 'room', e.target.value)} placeholder="Phòng" className={`${small} w-28 max-sm:w-auto max-sm:flex-1 max-sm:min-w-0`} aria-label="Phòng" />
              <input type="number" min="0" value={s.capacity} onChange={e => setRow('slots', i, 'capacity', e.target.value)} placeholder="Số chỗ" className={`${small} w-20`} aria-label="Số chỗ" />
              <button type="button" onClick={() => delRow('slots', i)} aria-label="Xóa khung giờ" className={delCls}><Trash2 size={18} className="sm:w-3 sm:h-3" /></button>
            </div>
          ))}
          <Button icon={Plus} onClick={() => addRow('slots', { id: String(f.slots.length + 1).padStart(3, '0'), start_at: '', end_at: '', room: '', capacity: '' })} className="self-start">Thêm khung giờ</Button>
        </div>
      </FieldGroup>
      <div className="flex justify-end gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
        <Button onClick={onClose}>Đóng</Button>
        <Button variant="primary" icon={Save} busy={busy} onClick={save}>Lưu cấu hình</Button>
      </div>
    </Modal>
  );
}

export function CouncilModal({ term, council, specs, names, onClose, onSaved }) {
  const [f, setF] = useState(() => ({
    code: council?.code || '', name: council?.name || '', spec: council?.spec || '', room: council?.room || '',
    start_at: toLocalInput(council?.start_at), end_at: toLocalInput(council?.end_at),
    members: (council?.members || [{ owner_id: '', role: 'chair', title: '' }]).map(m => ({ ...m })),
  }));
  const { busy, notice, run } = useSave(onSaved);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const setM = (i, k, v) => setF(x => ({ ...x, members: x.members.map((m, j) => (j === i ? { ...m, [k]: v } : m)) }));
  const body = () => ({ name: f.name, spec: f.spec, room: f.room, start_at: fromLocalInput(f.start_at), end_at: fromLocalInput(f.end_at),
    members: f.members.filter(m => m.owner_id.trim()).map(m => ({ ...m, owner_id: m.owner_id.trim() })) });
  const save = () => run(() => (council ? eduAPI.updateCouncil(council.id, body()) : eduAPI.createCouncil(term, { ...body(), code: f.code.trim() })),
    council ? 'Đã lưu Hội đồng.' : null).then(res => { if (res && !council) onClose(); });

  return (
    <Modal title={council ? `Hội đồng ${council.code}` : 'Tạo Hội đồng'} onClose={onClose} width="max-w-2xl">
      <Notice notice={notice} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Mã Hội đồng"><input value={f.code} disabled={Boolean(council)} onChange={e => set('code', e.target.value)} placeholder="CNPM01" className={`${inputCls} font-mono`} /></Field>
        <Field label="Tên"><input value={f.name} onChange={e => set('name', e.target.value)} className={inputCls} /></Field>
        <Field label="Chuyên ngành">
          <select value={f.spec} onChange={e => set('spec', e.target.value)} className={controlCls}>
            <option value="">–</option>
            {specs.map(s => <option key={s.code} value={s.code}>{s.code} – {s.name}</option>)}
          </select>
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Bắt đầu"><input type="datetime-local" value={f.start_at} onChange={e => set('start_at', e.target.value)} className={inputCls} /></Field>
        <Field label="Kết thúc"><input type="datetime-local" value={f.end_at} onChange={e => set('end_at', e.target.value)} className={inputCls} /></Field>
        <Field label="Phòng"><input value={f.room} onChange={e => set('room', e.target.value)} className={inputCls} /></Field>
      </div>
      <FieldGroup label="Thành viên (mã cán bộ)" hint="Một Chủ tịch; thành viên chấm điểm hồ sơ được xếp vào Hội đồng.">
        <div className="flex flex-col gap-1.5">
          {f.members.map((m, i) => (
            <div key={i} className={wideRowCls}>
              <select value={m.role} onChange={e => setM(i, 'role', e.target.value)} className={`${controlCls} py-1 max-sm:py-2.5 w-32 max-sm:w-auto max-sm:flex-1 max-sm:min-w-0`} aria-label="Vai trò">
                {Object.entries(COUNCIL_ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <input value={m.title} onChange={e => setM(i, 'title', e.target.value)} placeholder="TS" className={`${small} w-20`} aria-label="Học vị" />
              <input value={m.owner_id} onChange={e => setM(i, 'owner_id', e.target.value)} placeholder="Mã cán bộ" className={`${small} w-36 max-sm:w-auto max-sm:flex-1 max-sm:min-w-0 font-mono`} aria-label="Mã cán bộ" />
              <span className="text-[13px] sm:text-[11px] text-fg-muted flex-1 truncate max-sm:order-last max-sm:basis-full max-sm:empty:hidden">{names?.[m.owner_id] || ''}</span>
              <button type="button" onClick={() => setF(x => ({ ...x, members: x.members.filter((_, j) => j !== i) }))} aria-label="Xóa thành viên" className={delCls}><Trash2 size={18} className="sm:w-3 sm:h-3" /></button>
            </div>
          ))}
          <Button icon={Plus} onClick={() => setF(x => ({ ...x, members: [...x.members, { owner_id: '', role: 'member', title: '' }] }))} className="self-start">Thêm thành viên</Button>
        </div>
      </FieldGroup>
      <div className="flex justify-end gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
        <Button onClick={onClose}>Đóng</Button>
        <Button variant="primary" icon={Save} busy={busy} onClick={save}>{council ? 'Lưu' : 'Tạo Hội đồng'}</Button>
      </div>
    </Modal>
  );
}

export function ThesisModal({ term, thesis, candidates, settings, councils, names, onClose, onSaved }) {
  const creating = !thesis;
  const [f, setF] = useState(() => ({
    owner_id: candidates?.[0]?.owner_id || '', title: thesis?.title || '', summary: thesis?.summary || '', spec: thesis?.spec || '',
    mentor_id: thesis?.mentor_id || '', co_mentor_id: thesis?.co_mentor_id || '', council_id: thesis?.council_id ?? '',
    midterm_slot: thesis?.midterm_slot || '', mentor_note: thesis?.mentor_note || '',
  }));
  const { busy, notice, run } = useSave(onSaved);
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }));
  const body = () => {
    const b = { title: f.title, summary: f.summary, spec: f.spec, co_mentor_id: f.co_mentor_id.trim(),
      council_id: f.council_id === '' ? null : Number(f.council_id), midterm_slot: f.midterm_slot, mentor_note: f.mentor_note };
    if (creating || f.mentor_id.trim() !== thesis.mentor_id) b.mentor_id = f.mentor_id.trim();
    return b;
  };
  const save = () => run(() => (creating ? eduAPI.createThesis(term, { ...body(), owner_id: f.owner_id }) : eduAPI.updateThesis(thesis.id, body())),
    'Đã lưu hồ sơ.').then(res => { if (res) onClose(); });

  return (
    <Modal title={creating ? 'Tạo hồ sơ Tốt nghiệp' : `Hồ sơ ${thesis.owner_id} – ${names?.[thesis.owner_id] || ''}`} onClose={onClose} width="max-w-2xl">
      <Notice notice={notice} />
      {creating && (
        <Field label="Sinh viên (lớp Tốt nghiệp, chưa có hồ sơ)">
          <select value={f.owner_id} onChange={set('owner_id')} className={controlCls}>
            {candidates.map(c => <option key={c.owner_id} value={c.owner_id}>{c.owner_id} – {names?.[c.owner_id] || ''} ({c.class_code})</option>)}
          </select>
        </Field>
      )}
      <Field label="Tên đề tài"><input value={f.title} onChange={set('title')} maxLength={400} className={inputCls} /></Field>
      <Field label="Tóm tắt"><textarea rows={3} value={f.summary} onChange={set('summary')} className={inputCls} /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Chuyên ngành">
          <select value={f.spec} onChange={set('spec')} className={controlCls}>
            <option value="">–</option>
            {settings.specs.map(s => <option key={s.code} value={s.code}>{s.code} – {s.name}</option>)}
          </select>
        </Field>
        <Field label="GVHD (mã cán bộ)" hint="Người quản lý phân công = GVHD đã nhận."><input value={f.mentor_id} onChange={set('mentor_id')} className={`${inputCls} font-mono`} /></Field>
        <Field label="GV đồng hướng dẫn"><input value={f.co_mentor_id} onChange={set('co_mentor_id')} className={`${inputCls} font-mono`} /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Hội đồng">
          <select value={f.council_id} onChange={set('council_id')} className={controlCls}>
            <option value="">Chưa xếp</option>
            {councils.map(c => <option key={c.id} value={c.id}>{c.code} – {c.name}</option>)}
          </select>
        </Field>
        <Field label="Bảo vệ giữa kỳ">
          <select value={f.midterm_slot} onChange={set('midterm_slot')} className={controlCls}>
            <option value="">Chưa đăng ký</option>
            {settings.midterm_slots.map(s => <option key={s.id} value={s.id}>{s.id}{s.room ? ` · ${s.room}` : ''}</option>)}
          </select>
        </Field>
      </div>
      <div className="flex justify-end gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
        <Button onClick={onClose}>Hủy</Button>
        <Button variant="primary" icon={Save} busy={busy} onClick={save} disabled={creating && !f.owner_id}>{creating ? 'Tạo hồ sơ' : 'Lưu'}</Button>
      </div>
    </Modal>
  );
}
