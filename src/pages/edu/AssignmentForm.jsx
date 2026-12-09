// Giao / sửa bài tập (GV của lớp, người giám sát môn, Trưởng Bộ môn, Quản trị đào tạo). Bài mới có thể giao cùng lúc cho
// nhiều Lớp HP của cùng môn (mỗi lớp một bài). Tiêu chí chấm (rubric) chỉ GV thấy, dùng cho chấm AI; AI chỉ gợi ý điểm.
import React, { useEffect, useState } from 'react';
import { Paperclip, Save, Trash2 } from 'lucide-react';
import { eduAPI, iThunderAPI } from '../../services/api';
import { Button, Field, FieldGroup, Modal, Notice, controlCls, inputCls } from '../identity/shared';
import { COMPONENT_LABEL, fileSize, fromLocalInput, toLocalInput } from './utils';

// Mẫu prompt chấm Đồ án của AI-LMS (iAIP_edu_legacy aiprompt): chỉ hai phần dùng được làm yêu cầu / tiêu chí
const TEMPLATE_LABEL = { Project: 'Yêu cầu Đồ án', Rubric: 'Tiêu chí chấm Đồ án' };

const EMPTY = {
  title: '', description: '', component: 'th', max_score: 10, weight: 1, open_at: '', due_at: '', allow_late: false,
  rubric: '', ai_enabled: true, ai_model: '', status: 'draft',
};

export default function AssignmentForm({ assignment, classCode, siblings = [], onClose, onSaved }) {
  const editing = Boolean(assignment);
  const [form, setForm] = useState(() => (editing ? {
    ...EMPTY, ...assignment, open_at: toLocalInput(assignment.open_at), due_at: toLocalInput(assignment.due_at),
  } : EMPTY));
  const [targets, setTargets] = useState([classCode]);
  const [files, setFiles] = useState([]);
  const [attachments, setAttachments] = useState(assignment?.attachments || []);
  const [models, setModels] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    iThunderAPI.getModels().then(res => setModels(Array.isArray(res?.models) ? res.models : []));
    eduAPI.rubricTemplates().then(res => setTemplates(Array.isArray(res?.templates) ? res.templates.filter(t => t.text && TEMPLATE_LABEL[t.key]) : []));
  }, []);

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const payload = () => ({
    title: form.title.trim(), description: form.description, component: form.component,
    max_score: Number(form.max_score), weight: Number(form.weight),
    open_at: fromLocalInput(form.open_at), due_at: fromLocalInput(form.due_at), allow_late: form.allow_late,
    rubric: form.rubric, ai_enabled: form.ai_enabled, ai_model: form.ai_model || '', status: form.status,
  });

  const save = async () => {
    if (!form.title.trim()) { setNotice({ type: 'error', text: 'Hãy nhập tiêu đề bài tập.' }); return; }
    setBusy(true);
    const res = editing
      ? await eduAPI.updateAssignment(assignment.id, payload())
      : await eduAPI.createAssignment({ ...payload(), class_codes: targets });
    if (res?.status !== 'SUCCESS') { setBusy(false); setNotice({ type: 'error', text: res?.detail || 'Không lưu được bài tập.' }); return; }
    const ids = editing ? [assignment.id] : res.assignments.map(a => a.id);
    if (files.length) {
      for (const id of ids) {
        const up = await eduAPI.addAttachments(id, files);
        if (up?.status !== 'SUCCESS') {
          setBusy(false);
          setNotice({ type: 'error', text: `Đã lưu bài tập nhưng chưa đính kèm được tệp: ${up?.detail || ''}` });
          onSaved(false);
          return;
        }
      }
    }
    setBusy(false);
    onSaved(true);
  };

  const removeAttachment = async (name) => {
    if (!window.confirm(`Xóa tệp ${name} khỏi đề bài?`)) return;
    const res = await eduAPI.removeAttachment(assignment.id, name);
    if (res?.status === 'SUCCESS') setAttachments(res.assignment.attachments);
    else setNotice({ type: 'error', text: res?.detail || 'Không xóa được tệp.' });
  };

  return (
    <Modal title={editing ? `Sửa bài tập: ${assignment.title}` : 'Giao bài tập mới'} onClose={onClose} width="max-w-3xl">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <Field label="Tiêu đề">
        <input value={form.title} onChange={set('title')} maxLength={200} className={inputCls} placeholder="Bài 1 – Xử lý dữ liệu với Pandas" />
      </Field>
      {/* Điện thoại: bốn ô chia hai cột */}
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
        <Field label="Thành phần điểm">
          <select value={form.component} onChange={set('component')} className={controlCls}>
            {Object.entries(COMPONENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Điểm tối đa"><input type="number" min="0.5" step="0.5" value={form.max_score} onChange={set('max_score')} className={inputCls} /></Field>
        <Field label="Hệ số trong thành phần"><input type="number" min="0.1" step="0.1" value={form.weight} onChange={set('weight')} className={inputCls} /></Field>
        <Field label="Trạng thái">
          <select value={form.status} onChange={set('status')} className={controlCls}>
            <option value="draft">Nháp (SV chưa thấy)</option><option value="published">Giao cho SV</option><option value="closed">Đóng (ngừng nhận bài)</option>
          </select>
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3 items-end">
        <Field label="Mở nhận bài (trống: ngay khi giao)"><input type="datetime-local" value={form.open_at} onChange={set('open_at')} className={inputCls} /></Field>
        <Field label="Hạn nộp (trống: không hạn)"><input type="datetime-local" value={form.due_at} onChange={set('due_at')} className={inputCls} /></Field>
        <label className="flex items-center gap-2 sm:gap-1.5 min-h-11 sm:min-h-0 text-[14px] sm:text-xs text-fg-muted sm:pb-2">
          <input type="checkbox" className="w-5 h-5 sm:w-auto sm:h-auto shrink-0" checked={form.allow_late} onChange={set('allow_late')} />Nhận bài trễ hạn (đánh dấu trễ)
        </label>
      </div>
      <Field label="Yêu cầu bài tập (Markdown, SV thấy)">
        <textarea value={form.description} onChange={set('description')} rows={5} className={inputCls} />
      </Field>
      <Field label="Tiêu chí chấm – rubric (chỉ GV thấy, dùng cho chấm AI)" hint="Ghi rõ từng tiêu chí và điểm tối đa, vd. 'Chạy đúng: 6 điểm; Trình bày: 2; Giải thích: 2'.">
        <textarea value={form.rubric} onChange={set('rubric')} rows={5} className={inputCls} />
      </Field>
      {templates.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 sm:gap-1.5 text-[13px] sm:text-[11px] text-fg-muted -mt-2">
          <span>Thêm mẫu từ AI-LMS:</span>
          {templates.map(t => (
            <button key={t.key} type="button" onClick={() => setForm(f => ({ ...f, rubric: f.rubric ? `${f.rubric}\n\n${t.text}` : t.text }))}
              className="px-3 py-2 sm:px-2 sm:py-0.5 rounded-md border border-line hover:bg-hover">{TEMPLATE_LABEL[t.key]}</button>
          ))}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 items-end">
        <label className="flex items-center gap-2 sm:gap-1.5 min-h-11 sm:min-h-0 text-[14px] sm:text-xs text-fg-muted sm:pb-2">
          <input type="checkbox" className="w-5 h-5 sm:w-auto sm:h-auto shrink-0" checked={form.ai_enabled} onChange={set('ai_enabled')} />Cho phép chấm AI (gợi ý điểm, GV duyệt)
        </label>
        <Field label="Mô hình chấm AI (trống: mặc định của AI Platform)">
          <select value={form.ai_model} onChange={set('ai_model')} disabled={!form.ai_enabled} className={controlCls}>
            <option value="">Mặc định</option>
            {models.map(m => <option key={`${m.runtime}-${m.name}`} value={m.name}>{m.name}{m.runtime_name ? ` · ${m.runtime_name}` : ''}</option>)}
          </select>
        </Field>
      </div>
      {!editing && siblings.length > 1 && (
        <FieldGroup label="Giao cho các Lớp HP" hint="Mỗi lớp nhận một bản bài tập riêng (bài nộp, điểm tách theo lớp).">
          <div className="flex flex-wrap gap-2">
            {siblings.map(code => (
              <label key={code} className="flex items-center gap-2 sm:gap-1.5 min-h-10 sm:min-h-0 text-[14px] sm:text-xs font-mono text-fg max-sm:break-all">
                <input type="checkbox" className="w-5 h-5 sm:w-auto sm:h-auto shrink-0" checked={targets.includes(code)} disabled={code === classCode}
                  onChange={e => setTargets(t => (e.target.checked ? [...t, code] : t.filter(x => x !== code)))} />{code}
              </label>
            ))}
          </div>
        </FieldGroup>
      )}
      <FieldGroup label="Tệp đề bài" hint="Lưu riêng ngoài Kho Lớp; SV tải được khi bài đã giao và tới thời điểm mở.">
        <div className="flex flex-col gap-1.5">
          {attachments.map(f => (
            <span key={f.name} className="flex items-center gap-2 text-[14px] sm:text-xs min-w-0">
              <Paperclip size={12} className="text-fg-muted shrink-0" /><span className="max-sm:break-all">{f.name}</span><span className="text-fg-subtle shrink-0">{fileSize(f.size)}</span>
              <button type="button" onClick={() => removeAttachment(f.name)} aria-label={`Xóa ${f.name}`} className="p-2.5 -my-1 sm:p-0 sm:my-0 shrink-0 text-red-600 dark:text-red-400"><Trash2 size={18} className="sm:w-3 sm:h-3" /></button>
            </span>
          ))}
          <input type="file" multiple onChange={e => setFiles([...e.target.files])} className="text-[14px] sm:text-xs text-fg-muted max-w-full" />
        </div>
      </FieldGroup>
      <div className="flex justify-end gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
        <Button onClick={onClose}>Hủy</Button>
        <Button variant="primary" icon={Save} busy={busy} onClick={save}>{editing ? 'Lưu' : `Giao bài (${targets.length} lớp)`}</Button>
      </div>
    </Modal>
  );
}
