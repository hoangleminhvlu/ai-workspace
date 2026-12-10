// Mẫu Metadata cho Kho Dữ liệu (trang Quản trị Kho Tri thức).
// Mọi người: xem mẫu mặc định của Kho đang chọn; người quản trị Kho: lập lại chỉ mục tìm kiếm metadata của Kho.
// Quản trị viên của Tổ chức: thêm mẫu, sửa, ghi đè mẫu dựng sẵn, xóa / trả về mẫu dựng sẵn. Quản lý (manager): chỉ mẫu gắn với
// các Kho mình có quyền quản trị (template_scope = 'scoped'; từng mẫu có cờ editable do AI Platform tính theo quyền Kho).
import { useState, useEffect } from 'react';
import { Tags, ChevronDown, ChevronRight, Loader2, Plus, Pencil, Trash2, Save, X, ArrowUp, ArrowDown, RotateCcw, RefreshCw } from 'lucide-react';
import { dataMetaAPI } from '../../services/api';
import useLatestCallback from '../../hooks/useLatestCallback';

const TYPE_LABELS = { text: 'Văn bản', textarea: 'Đoạn văn', date: 'Ngày', number: 'Số', select: 'Danh sách chọn', tags: 'Thẻ' };
const inputClass = 'bg-elevated border border-line text-xs rounded-lg px-2 py-1.5 text-fg focus:outline-none focus:ring-2 focus:ring-blue-500/40';

const emptyField = () => ({ key: '', label: '', type: 'text', required: false, options: '', dc: '' });
const toDraft = (t, storage = '') => t ? {
  key: t.key, name: t.name, description: t.description || '', stores: (t.stores || []).join(', '), isNew: false,
  fields: t.fields.map(f => ({ ...emptyField(), ...f, options: (f.options || []).join(', '), dc: f.dc || '' })),
} : { key: '', name: '', description: '', stores: storage || '', isNew: true, fields: [{ ...emptyField(), key: 'title', label: 'Tiêu đề', required: true, dc: 'title' }] };

export default function MetadataTemplatesPanel({ storage, storeName, canManageStore }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(null);        // { templates, default, can_manage, field_types, dc_elements }
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);           // { type, text }

  const load = useLatestCallback(async () => {
    setLoading(true);
    const res = await dataMetaAPI.templates(storage);
    setLoading(false);
    if (res?.status === 'SUCCESS') setData(res);
    else { setData(null); setMsg({ type: 'error', text: res?.detail || 'Không đọc được mẫu metadata.' }); }
  });
  useEffect(() => { if (open) load(); }, [open, storage, load]);

  const setField = (i, patch) => setDraft(d => ({ ...d, fields: d.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) }));
  const moveField = (i, delta) => setDraft(d => {
    const fields = [...d.fields];
    const j = i + delta;
    if (j < 0 || j >= fields.length) return d;
    [fields[i], fields[j]] = [fields[j], fields[i]];
    return { ...d, fields };
  });

  const save = async () => {
    const body = {
      key: draft.key.trim(), name: draft.name, description: draft.description,
      stores: draft.stores.split(',').map(s => s.trim()).filter(Boolean),
      fields: draft.fields.map(f => ({
        key: f.key.trim(), label: f.label, type: f.type, required: !!f.required,
        ...(f.dc ? { dc: f.dc } : {}),
        ...(f.type === 'select' ? { options: f.options.split(',').map(s => s.trim()).filter(Boolean) } : {}),
      })),
    };
    setBusy(true);
    const res = draft.isNew ? await dataMetaAPI.createTemplate(body) : await dataMetaAPI.updateTemplate(draft.key, body);
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setMsg({ type: 'error', text: res?.detail || 'Lưu mẫu thất bại.' }); return; }
    setMsg({ type: 'success', text: `Đã lưu mẫu "${res.template.name}".` });
    setDraft(null);
    load();
  };

  const remove = async (t) => {
    const text = t.overrides_builtin ? `Bỏ bản sửa của Tổ chức và trả mẫu "${t.name}" về mẫu dựng sẵn?` : `Xóa mẫu "${t.name}"?\n\nMetadata đã lưu theo mẫu này vẫn giữ nguyên (tệp metadata tự mô tả).`;
    if (!window.confirm(text)) return;
    setBusy(true);
    const res = await dataMetaAPI.deleteTemplate(t.key);
    setBusy(false);
    setMsg(res?.status === 'SUCCESS' ? { type: 'success', text: res.restored_builtin ? 'Đã trả về mẫu dựng sẵn.' : 'Đã xóa mẫu.' } : { type: 'error', text: res?.detail || 'Xóa mẫu thất bại.' });
    load();
  };

  const reindex = async () => {
    setBusy(true);
    const res = await dataMetaAPI.reindex(storage);
    setBusy(false);
    setMsg(res?.status === 'SUCCESS' ? { type: 'success', text: `Đã lập lại chỉ mục metadata của Kho ${res.display_name}: ${res.indexed} tệp có metadata.` } : { type: 'error', text: res?.detail || 'Lập lại chỉ mục thất bại.' });
  };

  const defaultName = data?.templates?.find(t => t.key === data.default)?.name;

  return (
    <div className="w-full bg-panel border border-line rounded-2xl shadow-sm">
      <button onClick={() => setOpen(o => !o)} className="w-full px-4 py-3 flex items-center gap-2 text-left">
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <Tags size={14} className="text-blue-600 dark:text-blue-400" />
        <span className="text-xs font-bold text-fg-strong">Metadata cho Kho Dữ liệu</span>
        <span className="text-[11px] text-fg-subtle truncate">Mẫu mô tả tệp (văn bản, ảnh, âm thanh, video...) và chỉ mục tìm kiếm</span>
      </button>
      {open && (
        <div className="px-4 pb-4 flex flex-col gap-3">
          {msg && (
            <div className={`p-2 rounded-lg border text-[11px] ${msg.type === 'error' ? 'bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-900/40 text-red-600 dark:text-red-400' : 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/30 text-emerald-700 dark:text-emerald-400'}`}>{msg.text}</div>
          )}
          {loading && !data ? (
            <div className="text-[11px] text-fg-muted flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> Đang tải mẫu metadata...</div>
          ) : data && (<>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-fg-muted">
              <span>Mẫu mặc định của Kho <b className="text-fg">{storeName}</b>: <b className="text-fg">{defaultName || data.default}</b></span>
              {canManageStore && (
                <button onClick={reindex} disabled={busy} title="Đọc lại các tệp .metadata của Kho để dựng lại chỉ mục tìm kiếm"
                  className="px-2 py-1 rounded-lg border border-line bg-elevated hover:bg-hover text-fg flex items-center gap-1 disabled:opacity-50">
                  <RefreshCw size={11} className={busy ? 'animate-spin' : ''} /> Lập lại chỉ mục metadata
                </button>
              )}
              {data.can_manage && !draft && (
                <button onClick={() => setDraft(toDraft(null, data.template_scope === 'scoped' ? storage : ''))} className="px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold flex items-center gap-1"><Plus size={11} /> Thêm mẫu</button>
              )}
            </div>

            {draft ? (
              <div className="border border-line rounded-xl p-3 flex flex-col gap-2 bg-app">
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-[11px] text-fg-muted">Khóa mẫu (chữ thường không dấu)
                    <input value={draft.key} disabled={!draft.isNew} onChange={e => setDraft(d => ({ ...d, key: e.target.value }))} className={`${inputClass} font-mono disabled:opacity-60`} placeholder="vd. hop-dong" />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] text-fg-muted">Tên mẫu
                    <input value={draft.name} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} className={inputClass} />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] text-fg-muted">Mô tả
                    <input value={draft.description} onChange={e => setDraft(d => ({ ...d, description: e.target.value }))} className={inputClass} />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] text-fg-muted">Mẫu mặc định cho các Kho (khóa kho, phân tách bằng dấu phẩy)
                    <input value={draft.stores} onChange={e => setDraft(d => ({ ...d, stores: e.target.value }))} className={`${inputClass} font-mono`} placeholder="vd. Admin, Projects" />
                  </label>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead><tr className="text-fg-subtle text-left">
                      <th className="py-1 pr-2 font-medium">Khóa</th><th className="py-1 pr-2 font-medium">Nhãn</th><th className="py-1 pr-2 font-medium">Kiểu</th>
                      <th className="py-1 pr-2 font-medium">Lựa chọn</th><th className="py-1 pr-2 font-medium">Dublin Core</th><th className="py-1 pr-2 font-medium">Bắt buộc</th><th />
                    </tr></thead>
                    <tbody>
                      {draft.fields.map((f, i) => (
                        <tr key={i}>
                          <td className="py-1 pr-2"><input value={f.key} onChange={e => setField(i, { key: e.target.value })} className={`${inputClass} w-28 font-mono`} /></td>
                          <td className="py-1 pr-2"><input value={f.label} onChange={e => setField(i, { label: e.target.value })} className={`${inputClass} w-40`} /></td>
                          <td className="py-1 pr-2">
                            <select value={f.type} onChange={e => setField(i, { type: e.target.value })} className={inputClass}>
                              {(data.field_types || Object.keys(TYPE_LABELS)).map(t => <option key={t} value={t}>{TYPE_LABELS[t] || t}</option>)}
                            </select>
                          </td>
                          <td className="py-1 pr-2"><input value={f.options} disabled={f.type !== 'select'} onChange={e => setField(i, { options: e.target.value })} className={`${inputClass} w-40 disabled:opacity-40`} placeholder="A, B, C" /></td>
                          <td className="py-1 pr-2">
                            <select value={f.dc} onChange={e => setField(i, { dc: e.target.value })} className={inputClass}>
                              <option value="">—</option>
                              {(data.dc_elements || []).map(d => <option key={d} value={d}>{d}</option>)}
                            </select>
                          </td>
                          <td className="py-1 pr-2 text-center"><input type="checkbox" checked={!!f.required} onChange={e => setField(i, { required: e.target.checked })} className="accent-blue-600" /></td>
                          <td className="py-1 whitespace-nowrap">
                            <button onClick={() => moveField(i, -1)} title="Lên" className="p-1 rounded text-fg-muted hover:bg-hover"><ArrowUp size={11} /></button>
                            <button onClick={() => moveField(i, 1)} title="Xuống" className="p-1 rounded text-fg-muted hover:bg-hover"><ArrowDown size={11} /></button>
                            <button onClick={() => setDraft(d => ({ ...d, fields: d.fields.filter((_, j) => j !== i) }))} title="Bỏ trường" className="p-1 rounded text-fg-muted hover:text-red-600 hover:bg-hover"><X size={11} /></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => setDraft(d => ({ ...d, fields: [...d.fields, emptyField()] }))} className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"><Plus size={11} /> Thêm trường</button>
                  <span className="flex-1" />
                  <button onClick={save} disabled={busy} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-1 disabled:opacity-50"><Save size={11} /> Lưu mẫu</button>
                  <button onClick={() => setDraft(null)} disabled={busy} className="px-3 py-1.5 rounded-lg text-[11px] font-semibold border border-line bg-elevated text-fg-muted hover:bg-hover">Hủy</button>
                </div>
              </div>
            ) : (<>
              {data.template_scope === 'scoped' && (
                <div className="text-[11px] text-fg-subtle">Bạn quản lý được mẫu gắn với các Kho mà bạn có quyền quản trị (nêu khóa Kho ở ô "Mẫu mặc định cho các Kho"). Mẫu dựng sẵn và mẫu dùng chung toàn Tổ chức do Quản trị viên quản lý.</div>
              )}
              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                {data.templates.map(t => (
                  <div key={t.key} className={`border rounded-xl p-3 flex flex-col gap-1 ${t.key === data.default ? 'border-blue-500/50 bg-blue-600/5' : 'border-line'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-fg-strong truncate">{t.name}</span>
                      <span className="text-[10px] text-fg-subtle shrink-0">{t.builtin ? 'Dựng sẵn' : t.overrides_builtin ? 'Tổ chức sửa' : 'Của Tổ chức'}</span>
                    </div>
                    {t.description && <span className="text-[11px] text-fg-muted">{t.description}</span>}
                    <span className="text-[11px] text-fg-subtle">{t.fields.map(f => f.label).join(' · ')}</span>
                    {t.stores?.length > 0 && <span className="text-[10px] text-fg-subtle">Mặc định cho: <span className="font-mono">{t.stores.join(', ')}</span></span>}
                    {t.editable && (
                      <div className="flex items-center gap-1 pt-1">
                        <button onClick={() => setDraft(toDraft(t))} title={t.builtin ? 'Sửa (lưu thành bản của Tổ chức, ghi đè mẫu dựng sẵn)' : 'Sửa mẫu'}
                          className="px-2 py-1 rounded-lg text-[11px] border border-line bg-elevated hover:bg-hover text-fg flex items-center gap-1"><Pencil size={11} /> Sửa</button>
                        {!t.builtin && (
                          <button onClick={() => remove(t)} disabled={busy} title={t.overrides_builtin ? 'Trả về mẫu dựng sẵn' : 'Xóa mẫu'}
                            className="px-2 py-1 rounded-lg text-[11px] text-fg-muted hover:text-red-600 dark:hover:text-red-400 hover:bg-hover flex items-center gap-1">
                            {t.overrides_builtin ? <><RotateCcw size={11} /> Trả về</> : <><Trash2 size={11} /> Xóa</>}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>)}
          </>)}
        </div>
      )}
    </div>
  );
}
