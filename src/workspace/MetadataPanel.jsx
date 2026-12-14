// Metadata của một tệp trong Kho Dữ liệu (hiện trong trình xem tệp của khung AI Chat/Work).
// Quyền theo Kho: chỉ khai thác => xem; quản trị => sửa theo mẫu, thêm trường tự do, xóa. Mọi người xem được thông tin kỹ thuật
// và xuất Dublin Core XML. Metadata lưu cạnh tệp (.metadata/<tên>.json) nên Kho Cá nhân mang theo qua mọi Tổ chức.
import { useState, useEffect } from 'react';
import { Loader2, Tags, Save, Trash2, FileCode2, Plus, X, ChevronDown, ChevronRight, Info } from 'lucide-react';
import { dataMetaAPI } from '../services/api';
import { formatDateTime } from './constants';
import { formatDuration } from './fileKinds';
import useLatestCallback from '../hooks/useLatestCallback';
import useCompactUI from '../mobile/compactUI';

const inputClass = 'w-full bg-elevated border border-line text-xs rounded-lg px-2.5 py-1.5 text-fg focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-60';

const toDraft = (template, metadata) => {
  const values = {};
  const extra = [];
  for (const f of metadata?.fields || []) {
    if (f.custom) extra.push({ label: f.label, value: f.value ?? '' });
    else values[f.key] = Array.isArray(f.value) ? f.value.join(', ') : (f.value ?? '');
  }
  return { template, values, extra };
};

const formatSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(2)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} Bytes`);

const showValue = (v) => (Array.isArray(v) ? v.join(', ') : v === null || v === undefined ? '' : String(v));

function TechnicalInfo({ tech }) {
  if (!tech) return null;
  const rows = [
    ['Kiểu', tech.mime],
    ['Dung lượng', tech.size !== undefined ? formatSize(tech.size) : null],
    ['Sửa lần cuối', tech.modified ? formatDateTime(tech.modified) : null],
    ['Số trang', tech.pages],
    ['Kích thước', tech.width && tech.height ? `${tech.width} × ${tech.height} px` : null],
    ['Thời lượng', tech.duration_seconds ? formatDuration(tech.duration_seconds) : null],
    ['Mã hóa', [tech.video_codec, tech.audio_codec].filter(Boolean).join(' / ') || null],
    ['SHA-256', tech.sha256 ? `${tech.sha256.slice(0, 16)}…` : null],
  ].filter(([, v]) => v !== null && v !== undefined && v !== '');
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-fg-subtle">{k}</dt>
          <dd className="text-fg font-mono break-all" title={k === 'SHA-256' ? tech.sha256 : undefined}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function MetadataPanel({ domain, file, onChanged, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [templates, setTemplates] = useState([]);
  // Giao diện gọn (điện thoại): Kho chỉ đọc, xem metadata nhưng không thêm / sửa / xóa
  const { compact } = useCompactUI();
  const [info, setInfo] = useState(null);       // { permission, metadata, technical, default_template }
  const [draft, setDraft] = useState(null);     // { template, values, extra } khi đang sửa
  const [busy, setBusy] = useState(false);

  const load = useLatestCallback(async () => {
    setLoading(true);
    setError('');
    const [t, m] = await Promise.all([dataMetaAPI.templates(domain), dataMetaAPI.get(domain, file.path)]);
    if (t?.status !== 'SUCCESS' || m?.status !== 'SUCCESS') {
      setError((m?.status !== 'SUCCESS' ? m : t)?.detail || 'Không đọc được metadata.');
      setLoading(false);
      return;
    }
    setTemplates(t.templates || []);
    setInfo(m);
    setDraft(null);
    setLoading(false);
  });
  useEffect(() => { load(); }, [domain, file.path, load]);

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="w-full flex items-center gap-1.5 px-4 py-2 border-b border-line text-[11px] font-bold text-fg-muted hover:text-fg-strong">
        <ChevronRight size={12} /><Tags size={12} className="text-blue-600 dark:text-blue-400" /> Metadata
        {info?.metadata ? <span className="font-normal text-fg-subtle">· {info.metadata.template?.name}</span> : <span className="font-normal text-fg-subtle">· chưa có</span>}
      </button>
    );
  }

  const canManage = info?.permission === 'manage' && !compact;   // giao diện gọn: chỉ xem
  const meta = info?.metadata;
  const current = templates.find(t => t.key === (draft?.template || meta?.template?.key || info?.default_template));

  const startEdit = () => {
    setNotice('');
    setDraft(toDraft(meta?.template?.key || info.default_template, meta));
  };
  const changeTemplate = (key) => setDraft(d => ({ ...d, template: key }));
  const setValue = (key, value) => setDraft(d => ({ ...d, values: { ...d.values, [key]: value } }));
  const setExtra = (i, field, value) => setDraft(d => ({ ...d, extra: d.extra.map((x, j) => (j === i ? { ...x, [field]: value } : x)) }));

  const save = async () => {
    const tpl = templates.find(t => t.key === draft.template);
    if (!tpl) return;
    const values = {};
    for (const f of tpl.fields) {
      const raw = draft.values[f.key];
      if (raw === undefined || raw === '') continue;
      values[f.key] = f.type === 'tags' ? String(raw).split(',').map(s => s.trim()).filter(Boolean) : raw;
    }
    setBusy(true);
    const res = await dataMetaAPI.save(domain, file.path, { template: tpl.key, values, extra: draft.extra.filter(x => x.label || x.value) });
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice(res?.detail || 'Lưu metadata thất bại.'); return; }
    setNotice(res.index_warning || '');
    setInfo(i => ({ ...i, metadata: res.metadata }));
    setDraft(null);
    onChanged?.();
  };

  const remove = async () => {
    if (!window.confirm(`Xóa metadata của "${file.name}"?\n\nTệp metadata được chuyển vào thùng rác (.Trash) của Kho; tập tin giữ nguyên.`)) return;
    setBusy(true);
    const res = await dataMetaAPI.remove(domain, file.path);
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice(res?.detail || 'Xóa metadata thất bại.'); return; }
    setInfo(i => ({ ...i, metadata: null }));
    onChanged?.();
  };

  const exportXml = async () => {
    const res = await dataMetaAPI.exportDublinCore(domain, file.path);
    if (res?.status !== 'SUCCESS') { setNotice(res?.detail || 'Không xuất được Dublin Core.'); return; }
    const url = URL.createObjectURL(res.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${file.name}.dc.xml`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div className="border-b border-line px-4 py-3 flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <button onClick={() => setOpen(false)} className="flex items-center gap-1.5 text-[11px] font-bold text-fg-strong">
          <ChevronDown size={12} /><Tags size={12} className="text-blue-600 dark:text-blue-400" /> Metadata
          {meta && <span className="font-normal text-fg-subtle">· {meta.template?.name}</span>}
        </button>
        {!loading && !error && !draft && (
          <span className="flex items-center gap-1">
            {meta && (
              <button onClick={exportXml} title="Xuất Dublin Core XML" className="px-2 py-1 rounded-lg text-[11px] text-fg-muted hover:text-fg-strong hover:bg-hover flex items-center gap-1">
                <FileCode2 size={12} /> Dublin Core
              </button>
            )}
            {canManage && (
              <button onClick={startEdit} className="px-2 py-1 rounded-lg text-[11px] font-bold bg-elevated border border-line text-fg hover:bg-hover">
                {meta ? 'Sửa' : 'Thêm metadata'}
              </button>
            )}
            {canManage && meta && (
              <button onClick={remove} disabled={busy} title="Xóa metadata (chuyển vào thùng rác)" className="p-1 rounded-lg text-fg-muted hover:text-red-600 dark:hover:text-red-400 hover:bg-hover disabled:opacity-50"><Trash2 size={12} /></button>
            )}
          </span>
        )}
      </div>

      {loading ? (
        <div className="py-3 flex items-center gap-2 text-[11px] text-fg-muted"><Loader2 size={12} className="animate-spin" /> Đang đọc metadata...</div>
      ) : error ? (
        <div className="text-[11px] text-red-600 dark:text-red-400">{error}</div>
      ) : (
        <div className="grid gap-4 md:grid-cols-[1fr_minmax(180px,240px)]">
          <div className="min-w-0">
            {draft ? (
              <div className="flex flex-col gap-2">
                <label className="flex flex-col gap-1 text-[11px] text-fg-muted">
                  Mẫu metadata
                  <select value={draft.template} onChange={e => changeTemplate(e.target.value)} className={inputClass}>
                    {templates.map(t => <option key={t.key} value={t.key}>{t.name}{t.builtin ? '' : ' (Tổ chức)'}</option>)}
                  </select>
                </label>
                {current?.fields.map(f => (
                  <label key={f.key} className="flex flex-col gap-1 text-[11px] text-fg-muted">
                    <span>{f.label}{f.required && <span className="text-red-500"> *</span>}{f.type === 'tags' && <span className="text-fg-subtle"> (phân tách bằng dấu phẩy)</span>}</span>
                    {f.type === 'textarea' ? (
                      <textarea rows={3} value={draft.values[f.key] ?? ''} onChange={e => setValue(f.key, e.target.value)} className={`${inputClass} resize-y`} />
                    ) : f.type === 'select' ? (
                      <select value={draft.values[f.key] ?? ''} onChange={e => setValue(f.key, e.target.value)} className={inputClass}>
                        <option value="">—</option>
                        {(f.options || []).map(o => <option key={o} value={o}>{o}</option>)}
                      </select>
                    ) : (
                      <input type={f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text'} value={draft.values[f.key] ?? ''}
                        onChange={e => setValue(f.key, e.target.value)} className={inputClass} />
                    )}
                  </label>
                ))}
                <div className="flex flex-col gap-1.5 pt-1">
                  <span className="text-[11px] text-fg-muted">Trường tự do</span>
                  {draft.extra.map((x, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <input placeholder="Nhãn" value={x.label} onChange={e => setExtra(i, 'label', e.target.value)} className={`${inputClass} w-1/3`} />
                      <input placeholder="Giá trị" value={x.value} onChange={e => setExtra(i, 'value', e.target.value)} className={inputClass} />
                      <button onClick={() => setDraft(d => ({ ...d, extra: d.extra.filter((_, j) => j !== i) }))} title="Bỏ trường này" className="p-1 rounded text-fg-muted hover:text-red-600"><X size={12} /></button>
                    </div>
                  ))}
                  <button onClick={() => setDraft(d => ({ ...d, extra: [...d.extra, { label: '', value: '' }] }))}
                    className="self-start text-[11px] text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"><Plus size={11} /> Thêm trường tự do</button>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button onClick={save} disabled={busy} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-1 disabled:opacity-50">
                    {busy ? <Loader2 size={11} className="animate-spin" /> : <Save size={11} />} Lưu
                  </button>
                  <button onClick={() => { setDraft(null); setNotice(''); }} disabled={busy} className="px-3 py-1.5 rounded-lg text-[11px] font-semibold border border-line bg-elevated text-fg-muted hover:bg-hover">Hủy</button>
                </div>
              </div>
            ) : meta ? (
              <dl className="grid grid-cols-[minmax(90px,auto)_1fr] gap-x-3 gap-y-1 text-[11px]">
                {meta.fields.filter(f => showValue(f.value) !== '').map(f => (
                  <div key={f.key} className="contents">
                    <dt className="text-fg-subtle">{f.label}</dt>
                    <dd className="text-fg whitespace-pre-line break-words">{showValue(f.value)}</dd>
                  </div>
                ))}
                <dt className="text-fg-subtle pt-1">Cập nhật</dt>
                <dd className="text-fg-muted pt-1">{meta.updated_by?.name || meta.updated_by?.uid} · {formatDateTime(meta.updated_at)}</dd>
              </dl>
            ) : (
              <div className="text-[11px] text-fg-subtle italic flex items-center gap-1.5">
                <Info size={12} /> Tệp chưa có metadata{canManage ? '. Bấm "Thêm metadata" để mô tả tệp theo mẫu của Tổ chức.' : '.'}
              </div>
            )}
            {notice && <div className="mt-2 text-[11px] text-amber-700 dark:text-amber-400 whitespace-pre-line">{notice}</div>}
          </div>
          <div className="min-w-0 md:border-l md:border-line md:pl-4">
            <div className="text-[10px] font-bold uppercase tracking-wider text-fg-subtle mb-1">Thông tin kỹ thuật</div>
            <TechnicalInfo tech={info?.technical} />
          </div>
        </div>
      )}
    </div>
  );
}
