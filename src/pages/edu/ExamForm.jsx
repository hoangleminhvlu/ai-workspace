// Tạo / sửa ca thi (GV của lớp, người giám sát môn, Trưởng Bộ môn, Quản trị đào tạo). Một ca thi cho một hoặc nhiều Lớp HP
// của cùng môn: giờ thi (+ gia hạn nộp), phòng, IP / mạng được dự thi, giám thị, bắt buộc điểm danh. Mã đề (đề + đáp án
// trắc nghiệm) thêm sau khi lưu ca thi lần đầu; SV nhận mã đề ít người làm nhất khi bấm Bắt đầu. SV không bao giờ thấy đáp án.
import React, { useEffect, useState } from 'react';
import { FileKey, Paperclip, Plus, Save, Trash2 } from 'lucide-react';
import { eduAPI, iThunderAPI } from '../../services/api';
import { Button, Field, FieldGroup, Modal, Notice, controlCls, inputCls } from '../identity/shared';
import { COMPONENT_LABEL, EXAM_KIND_LABEL, fileSize, fmtScore, fromLocalInput, splitOwnerIds, toLocalInput } from './utils';

const EMPTY = {
  title: '', instructions: '', kind: 'file', component: 'ex', max_score: 10, weight: 1, start_at: '', end_at: '',
  grace_minutes: 5, room: '', allowed_ips: '', proctors: '', require_checkin: false, quiz_options: 'ABCD', rubric: '',
  ai_enabled: true, ai_model: '',
};

const toForm = (e) => ({
  ...EMPTY, ...e, start_at: toLocalInput(e.start_at), end_at: toLocalInput(e.end_at),
  allowed_ips: (e.allowed_ips || []).join('\n'), proctors: (e.proctors || []).join(', '),
  instructions: e.instructions || '', rubric: e.rubric || '', ai_model: e.ai_model || '',
});

function VariantEditor({ exam, onExam, setNotice }) {
  const [code, setCode] = useState('');
  const [files, setFiles] = useState([]);
  const [keyText, setKeyText] = useState('');
  const [keyFile, setKeyFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [inputKey, setInputKey] = useState(0);
  const quiz = exam.kind === 'quiz';

  const save = async () => {
    if (!code.trim()) { setNotice({ type: 'error', text: 'Hãy nhập mã đề (vd. 101).' }); return; }
    setBusy(true);
    const res = await eduAPI.setVariant(exam.id, code.trim(), files, keyText, keyFile);
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không lưu được mã đề.' }); return; }
    setNotice({ type: 'success', text: `Đã lưu mã đề ${code.trim()}.` });
    onExam(res.exam);
    setCode(''); setFiles([]); setKeyText(''); setKeyFile(null); setInputKey(k => k + 1);
  };
  const remove = async (c) => {
    if (!window.confirm(`Xóa mã đề ${c} (cả tệp đề và đáp án)?`)) return;
    const res = await eduAPI.removeVariant(exam.id, c);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không xóa được mã đề.' }); return; }
    onExam(res.exam);
  };
  const edit = (v) => { setCode(v.code); setKeyText(''); setFiles([]); };

  return (
    <div className="flex flex-col gap-2 border border-line rounded-lg p-3">
      <h4 className="text-[14px] sm:text-xs font-bold text-fg-strong flex items-center gap-1.5"><FileKey size={13} />Mã đề ({(exam.variants || []).length})</h4>
      {(exam.variants || []).length === 0 && <p className="text-[13px] sm:text-[11px] text-fg-muted">Chưa có mã đề. Cần ít nhất một mã đề để Xếp lịch thi.</p>}
      {(exam.variants || []).map(v => (
        <div key={v.code} className="flex flex-wrap items-center gap-2 text-[14px] sm:text-xs border-t border-line pt-1.5">
          <b className="font-mono">{v.code}</b>
          {(v.paper || []).map(f => (
            <span key={f.name} className="flex items-center gap-1 max-sm:min-w-0 max-sm:break-all text-fg-muted"><Paperclip size={11} className="shrink-0" />{f.name} <span className="text-fg-subtle">{fileSize(f.size)}</span></span>
          ))}
          {quiz && <span className="text-fg-muted">{v.questions} câu · tổng {fmtScore(v.total)} điểm</span>}
          <span className="flex-1" />
          <button type="button" onClick={() => edit(v)} className="px-2 py-2 -my-1 sm:p-0 sm:my-0 text-[13px] sm:text-[11px] text-blue-600 dark:text-blue-400 hover:underline">Thay</button>
          <button type="button" onClick={() => remove(v.code)} aria-label={`Xóa mã đề ${v.code}`} className="p-2 -m-1 sm:p-0 sm:m-0 text-red-600 dark:text-red-400"><Trash2 size={18} className="sm:w-3 sm:h-3" /></button>
        </div>
      ))}
      <div className="grid gap-2 sm:grid-cols-[8rem_1fr] items-start border-t border-line pt-2">
        <Field label="Mã đề"><input value={code} onChange={e => setCode(e.target.value)} maxLength={20} placeholder="101" className={inputCls} /></Field>
        <Field label={`Tệp đề${(exam.variants || []).some(v => v.code === code.trim()) ? ' (chọn tệp mới để thay toàn bộ)' : ''}`}>
          <input key={`f${inputKey}`} type="file" multiple onChange={e => setFiles([...e.target.files])} className="text-[14px] sm:text-xs text-fg-muted" aria-label="Tệp đề" />
        </Field>
      </div>
      {quiz && (
        <FieldGroup label="Đáp án (chỉ GV thấy)" hint="Mỗi dòng một câu, dạng AI-LMS: 'Q.1: A 0.5' hoặc nhiều phương án 'Q.2: A 0.25, C 0.25' (thiếu điểm = 1). Hoặc chọn tệp .asw / .txt.">
          <div className="flex flex-col gap-1.5">
            <textarea value={keyText} onChange={e => setKeyText(e.target.value)} rows={4} className={`${inputCls} font-mono`} placeholder={'Q.1: A 0.5\nQ.2: B 0.5'} />
            <input key={`k${inputKey}`} type="file" accept=".asw,.txt" onChange={e => setKeyFile(e.target.files[0] || null)} className="text-[14px] sm:text-xs text-fg-muted" aria-label="Tệp đáp án" />
          </div>
        </FieldGroup>
      )}
      <div className="flex justify-end"><Button icon={Plus} busy={busy} onClick={save} className="max-sm:flex-1">Lưu mã đề</Button></div>
    </div>
  );
}

export default function ExamForm({ exam: initial, classCode, siblings = [], onClose, onSaved }) {
  const [exam, setExam] = useState(initial || null);
  const [form, setForm] = useState(() => (initial ? toForm(initial) : EMPTY));
  const [targets, setTargets] = useState(initial?.class_codes || [classCode]);
  const [models, setModels] = useState([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => { iThunderAPI.getModels().then(res => setModels(Array.isArray(res?.models) ? res.models : [])); }, []);

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const started = (exam?.started || 0) > 0;
  const payload = () => ({
    title: form.title.trim(), instructions: form.instructions, component: form.component,
    max_score: Number(form.max_score), weight: Number(form.weight),
    start_at: fromLocalInput(form.start_at), end_at: fromLocalInput(form.end_at), grace_minutes: Number(form.grace_minutes || 0),
    room: form.room.trim(), allowed_ips: splitOwnerIds(form.allowed_ips), proctors: splitOwnerIds(form.proctors),
    require_checkin: form.require_checkin, quiz_options: form.quiz_options.trim().toUpperCase() || 'ABCD',
    rubric: form.rubric, ai_enabled: form.ai_enabled, ai_model: form.ai_model || '', class_codes: targets,
    ...(started ? {} : { kind: form.kind }),
  });

  const save = async () => {
    if (!form.title.trim()) { setNotice({ type: 'error', text: 'Hãy nhập tên ca thi.' }); return; }
    setBusy(true);
    const res = exam ? await eduAPI.updateExam(exam.id, payload()) : await eduAPI.createExam({ ...payload(), status: 'draft' });
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không lưu được ca thi.' }); return; }
    setNotice({ type: 'success', text: exam ? 'Đã lưu ca thi.' : 'Đã tạo ca thi nháp. Thêm mã đề bên dưới rồi Xếp lịch thi.' });
    setExam(e => ({ ...(e || {}), ...res.exam }));
    setForm(toForm(res.exam));
    onSaved();
  };

  return (
    <Modal title={exam ? `Ca thi: ${exam.title}` : 'Tạo ca thi'} onClose={onClose} width="max-w-3xl">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <Field label="Tên ca thi">
        <input value={form.title} onChange={set('title')} maxLength={200} className={inputCls} placeholder="Thi cuối kỳ – Python cho KHDL" />
      </Field>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Hình thức">
          <select value={form.kind} onChange={set('kind')} disabled={started || (exam?.variants || []).length > 0} className={controlCls}>
            {Object.entries(EXAM_KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Thành phần điểm">
          <select value={form.component} onChange={set('component')} className={controlCls}>
            {Object.entries(COMPONENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Điểm tối đa"><input type="number" min="0.5" step="0.5" value={form.max_score} onChange={set('max_score')} className={inputCls} /></Field>
        <Field label="Hệ số trong thành phần"><input type="number" min="0.1" step="0.1" value={form.weight} onChange={set('weight')} className={inputCls} /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Bắt đầu"><input type="datetime-local" value={form.start_at} onChange={set('start_at')} className={inputCls} /></Field>
        <Field label="Kết thúc"><input type="datetime-local" value={form.end_at} onChange={set('end_at')} className={inputCls} /></Field>
        <Field label="Gia hạn nộp (phút)"><input type="number" min="0" max="120" value={form.grace_minutes} onChange={set('grace_minutes')} className={inputCls} /></Field>
        <Field label="Phòng thi"><input value={form.room} onChange={set('room')} maxLength={100} className={inputCls} placeholder="CS3.F.10.01" /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="IP / mạng được dự thi (trống: mọi nơi)" hint="Mỗi dòng một IP hoặc mạng CIDR, vd. 10.10.5.0/24.">
          <textarea value={form.allowed_ips} onChange={set('allowed_ips')} rows={3} className={`${inputCls} font-mono`} />
        </Field>
        <Field label="Giám thị (mã cán bộ)" hint="Giám thị xem danh sách dự thi và điểm danh; không thấy bài làm, điểm.">
          <textarea value={form.proctors} onChange={set('proctors')} rows={3} className={`${inputCls} font-mono`} placeholder="GV001, GV002" />
        </Field>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex items-center gap-2 sm:gap-1.5 min-h-11 sm:min-h-0 text-[14px] sm:text-xs text-fg-muted sm:pb-2">
          <input type="checkbox" className="w-5 h-5 shrink-0 sm:w-auto sm:h-auto" checked={form.require_checkin} onChange={set('require_checkin')} />Bắt buộc giám thị điểm danh trước khi làm bài
        </label>
        {form.kind === 'quiz' && (
          <Field label="Phương án trắc nghiệm"><input value={form.quiz_options} onChange={set('quiz_options')} maxLength={10} className={`${inputCls} w-28 font-mono`} /></Field>
        )}
      </div>
      <Field label="Hướng dẫn làm bài (Markdown, SV thấy)">
        <textarea value={form.instructions} onChange={set('instructions')} rows={3} className={inputCls} />
      </Field>
      {form.kind === 'file' && (
        <>
          <Field label="Tiêu chí chấm – rubric (chỉ GV thấy, dùng cho chấm AI)">
            <textarea value={form.rubric} onChange={set('rubric')} rows={4} className={inputCls} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2 items-end">
            <label className="flex items-center gap-2 sm:gap-1.5 min-h-11 sm:min-h-0 text-[14px] sm:text-xs text-fg-muted sm:pb-2">
              <input type="checkbox" className="w-5 h-5 shrink-0 sm:w-auto sm:h-auto" checked={form.ai_enabled} onChange={set('ai_enabled')} />Cho phép chấm AI (gợi ý điểm, GV duyệt)
            </label>
            <Field label="Mô hình chấm AI (trống: mặc định)">
              <select value={form.ai_model} onChange={set('ai_model')} disabled={!form.ai_enabled} className={controlCls}>
                <option value="">Mặc định</option>
                {models.map(m => <option key={`${m.runtime}-${m.name}`} value={m.name}>{m.name}{m.runtime_name ? ` · ${m.runtime_name}` : ''}</option>)}
              </select>
            </Field>
          </div>
        </>
      )}
      {siblings.length > 1 && (
        <FieldGroup label="Lớp dự thi" hint="Một ca thi chung cho các Lớp HP đã chọn của cùng môn.">
          <div className="flex flex-wrap gap-2">
            {siblings.map(code => (
              <label key={code} className="flex items-center gap-2 sm:gap-1.5 min-h-11 sm:min-h-0 text-[14px] sm:text-xs font-mono text-fg">
                <input type="checkbox" className="w-5 h-5 sm:w-auto sm:h-auto" checked={targets.includes(code)} disabled={code === classCode && targets.length === 1}
                  onChange={e => setTargets(t => (e.target.checked ? [...t, code] : t.filter(x => x !== code)))} />{code}
              </label>
            ))}
          </div>
        </FieldGroup>
      )}
      <div className="flex justify-end gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
        <Button onClick={onClose}>Đóng</Button>
        <Button variant="primary" icon={Save} busy={busy} onClick={save}>{exam ? 'Lưu' : 'Tạo ca thi nháp'}</Button>
      </div>
      {exam && <VariantEditor exam={exam} onExam={(e) => { setExam(x => ({ ...x, ...e })); onSaved(); }} setNotice={setNotice} />}
    </Modal>
  );
}
