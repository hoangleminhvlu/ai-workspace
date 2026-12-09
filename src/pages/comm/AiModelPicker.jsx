// Mô hình LLM của Trợ lý AI (@ai) trong một hội thoại: lưu trên AI Platform theo hội thoại (dùng chung cho cả nhóm, mọi
// thành viên đổi được), độc lập với mô hình đang chọn ở cửa sổ AI Chat/Work cá nhân. Danh sách theo vai trò cao nhất
// trong các thành viên (conversation.ai): mô hình On-Clouds chỉ khi vai trò đó được dùng; AI Platform kiểm tra lại khi lưu
// và khi trả lời.
import { useState } from 'react';
import { Bot, Loader2 } from 'lucide-react';
import ModelOptions from '../../components/ModelOptions';
import { AUTO_KEY, AUTO_LABEL, AUTO_MODEL, AUTO_TITLE, isAuto, modelKey, parseModelKey } from '../../components/modelCatalog';

export default function AiModelPicker({ conversation, models, onChange, onRefresh }) {
  const [busy, setBusy] = useState(false);
  const ai = conversation.ai;
  if (!ai) return null;   // AI Platform phiên bản cũ: chưa có mô hình theo hội thoại

  const usable = (models || []).filter(m => m.location !== 'onclouds' || ai.onclouds);
  const auto = isAuto(ai.model);
  const current = ai.model && !auto ? usable.find(m => m.name === ai.model && (!ai.runtime || m.runtime === ai.runtime)) : null;
  // Mô hình đã lưu chưa có trong danh sách: đang tải danh mục, đã gỡ khỏi Máy chủ AI, hoặc vai trò cao nhất không còn được dùng
  const missing = ai.model && !auto && !current;
  const value = !ai.model ? '' : auto ? AUTO_KEY : current ? modelKey(current.runtime, current.name) : `missing::${ai.model}`;
  const hidden = (models || []).length - usable.length;
  const policy = `Theo vai trò cao nhất trong hội thoại: ${ai.role_label || ai.role}. `
    + (ai.onclouds ? 'Được dùng cả mô hình On-Clouds.' : `Chỉ mô hình On-Premise${hidden ? ` (ẩn ${hidden} mô hình On-Clouds)` : ''}.`)
    + ' Lựa chọn dùng chung cho mọi thành viên, không ảnh hưởng AI Chat/Work cá nhân.';

  const change = async (key) => {
    const { runtime, name } = key === AUTO_KEY ? { runtime: '', name: AUTO_MODEL } : key ? parseModelKey(key) : { runtime: '', name: '' };
    setBusy(true);
    await onChange({ model: name, runtime });
    setBusy(false);
  };

  return (
    // Điện thoại: chữ 12px, ô chọn chiếm phần còn lại của dòng, cao ~40px (chữ 16px theo quy tắc chung trong index.css)
    <label className="flex items-center gap-1.5 min-w-0 text-[12px] sm:text-[11px] text-fg-muted" title={policy}>
      <Bot size={14} className="shrink-0 sm:w-3 sm:h-3" />
      <span className="shrink-0">Trợ lý AI dùng</span>
      <select value={value} onChange={e => change(e.target.value)} onFocus={onRefresh} disabled={busy}
        aria-label="Mô hình LLM của Trợ lý AI trong hội thoại này"
        className="flex-1 min-w-0 max-w-full sm:flex-initial sm:max-w-[22rem] truncate bg-elevated border border-line rounded-lg sm:rounded-md px-2 py-2 sm:px-1.5 sm:py-0.5 text-[11px] text-fg font-medium cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-60">
        <option value="">Mặc định ({ai.default_model})</option>
        {(ai.auto || auto) && <option value={AUTO_KEY} title={AUTO_TITLE}>{AUTO_LABEL}</option>}
        {missing && <option value={value} disabled>{models === null ? ai.model : `⚠ ${ai.model} (không dùng được)`}</option>}
        <ModelOptions models={usable} />
      </select>
      {busy && <Loader2 size={14} className="animate-spin shrink-0 sm:w-3 sm:h-3" />}
      <span className="hidden sm:inline truncate text-fg-subtle">· {ai.role_label || ai.role}{ai.onclouds ? '' : ' · chỉ On-Premise'}</span>
    </label>
  );
}
