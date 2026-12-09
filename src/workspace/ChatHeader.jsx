// Thanh tiêu đề cửa sổ AI Chat/Work: Tổ chức, Kho Tri thức đang dùng, giao diện sáng/tối, chọn mô hình AI.
// Tách từ App.jsx: trạng thái và xử lý vẫn nằm ở App, thành phần này chỉ hiển thị và gọi lại qua props.
// Điện thoại (< 640px): nút ☰, tên Kho, nút chọn mô hình gọn và nút mở Kho Dữ liệu; mỗi nút cao 40px trở lên, nút đổi
// giao diện sáng/tối chuyển vào thanh bên trái để thanh tiêu đề không chật.
import {
  Sun, Moon, Sparkles, Menu, Building2, ChevronDown, FolderOpen, Cpu
} from 'lucide-react';
import { storeScopeLabel, storeDescription, storeIconOf } from './constants';
import ModelOptions from '../components/ModelOptions';
import { AUTO_KEY, AUTO_LABEL, AUTO_TITLE, isAuto, modelKey } from '../components/modelCatalog';

export default function ChatHeader({ activeCollection, autoModel, chatModels, focusStorePicker, isLeftSidebarOpen, orgInfo, refreshChatModels, selectedModel, selectedRuntime, selectModel, setIsLeftSidebarOpen, setIsRightSidebarOpen, setTheme, theme, workspaceOrgName }) {
  const ActiveStoreIcon = storeIconOf(activeCollection);
  const currentModel = chatModels.find(m => m.name === selectedModel && m.runtime === selectedRuntime);
  // Tên mô hình rút gọn cho điện thoại: bỏ thẻ ":latest", ví dụ "gemma4:latest" -> "gemma4"; chế độ Tự động: "Tự động"
  const shortModel = isAuto(selectedModel) ? 'Tự động' : String(selectedModel || 'Mô hình').replace(/:latest$/, '');

  const modelOptions = (<>
    {(autoModel || isAuto(selectedModel)) && <option value={AUTO_KEY}>{AUTO_LABEL}</option>}
    {chatModels.length === 0 && !isAuto(selectedModel) && <option value={modelKey(selectedRuntime, selectedModel)}>{selectedModel}</option>}
    <ModelOptions models={chatModels} />
  </>);
  const modelValue = modelKey(selectedRuntime, selectedModel);
  const modelTitle = isAuto(selectedModel) ? AUTO_TITLE
    : currentModel ? `${currentModel.runtime_name} · ${currentModel.capabilities.join(', ')}` : selectedModel;

  return (
    <header className="h-header border-b border-line bg-panel px-1.5 sm:px-4 flex items-center justify-between gap-1 sm:gap-2 shrink-0">
      {/* flex-1 min-w-0: trên điện thoại khối tiêu đề co lại (cắt chữ) thay vì bị các nút bên phải đè lên */}
      <div className="flex flex-1 items-center gap-1 sm:gap-2 min-w-0">
        {!isLeftSidebarOpen && (
          <button onClick={() => setIsLeftSidebarOpen(true)} aria-label="Mở thanh bên trái"
            className="p-2.5 sm:p-1 sm:mr-1 rounded-lg text-fg-muted hover:text-fg-strong hover:bg-hover shrink-0">
            <Menu size={20} className="sm:w-4 sm:h-4" />
          </button>
        )}
        <Sparkles size={14} className="hidden sm:block text-blue-600 dark:text-blue-400 shrink-0" />
        <span className="hidden sm:inline text-xs font-bold uppercase tracking-wider text-fg whitespace-nowrap">AI Chat/Work</span>
        {/* Màn hình rộng: nhắc Tổ chức ngay trên thanh tiêu đề (màn hình hẹp: chú thích khi rê chuột lên dòng tiêu đề của Left Sidebar) */}
        <span className="hidden xl:inline-flex items-center gap-1 min-w-0 max-w-[22rem] text-[11px] text-fg-muted" title={`AI Workspace của ${workspaceOrgName}`}>
          <span className="text-fg-subtle">·</span>
          <Building2 size={12} className="shrink-0 text-blue-600 dark:text-blue-400" />
          <span className="truncate">{workspaceOrgName}</span>
          {orgInfo.orgId && <span className="shrink-0 font-mono text-fg-subtle">({orgInfo.orgId})</span>}
        </span>
        {/* Kho Tri thức đang làm việc (tương đương Project của phiên Chat/Work): bấm để chọn Kho khác ở thanh bên */}
        {activeCollection && (
          <button type="button" onClick={focusStorePicker}
            title={`Kho Tri thức đang dùng: ${activeCollection.display_name}${storeDescription(activeCollection) ? ` – ${storeDescription(activeCollection)}` : ''} (${storeScopeLabel(activeCollection)}). Bấm để chọn Kho khác.`}
            className="inline-flex items-center gap-1.5 sm:gap-1 min-w-0 max-w-full sm:max-w-[14rem] lg:max-w-[20rem] text-[15px] sm:text-[11px] text-fg-muted hover:text-fg-strong rounded-lg px-1.5 py-2 sm:px-1 sm:py-0.5 hover:bg-hover transition-all">
            <span className="hidden sm:inline text-fg-subtle">·</span>
            <ActiveStoreIcon size={16} className="shrink-0 text-blue-600 dark:text-blue-400 sm:w-3 sm:h-3" />
            <span className="hidden lg:inline shrink-0 text-fg-subtle">Kho Tri thức:</span>
            <span className="truncate font-semibold text-fg">{activeCollection.display_name}</span>
            <ChevronDown size={14} className="shrink-0 text-fg-subtle sm:hidden" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-0.5 sm:gap-3 shrink-0">

        {/* --- NÚT BẤM CHUYỂN ĐỔI STYLE LIGHT / DARK THEME (điện thoại: nằm trong thanh bên trái) --- */}
        <button
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          className="hidden sm:flex p-2 rounded-xl bg-elevated border border-line text-fg-muted hover:text-fg-strong transition-all shadow-sm items-center justify-center"
          title={theme === 'dark' ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
        >
          {theme === 'dark' ? <Sun size={14} className="text-amber-400" /> : <Moon size={14} className="text-indigo-600 dark:text-indigo-400" />}
        </button>

        {/* Điện thoại: nút gọn hiện tên mô hình rút gọn; ô chọn thật (trong suốt) phủ lên trên để iOS / Android mở bảng
            chọn native. Cỡ chữ 16px để iOS không tự phóng to trang khi chạm vào. */}
        <label className="sm:hidden relative inline-flex items-center gap-1 h-10 max-w-[8.5rem] px-2.5 rounded-lg bg-elevated text-[13px] font-medium text-fg"
          title={modelTitle}>
          <Cpu size={14} className="shrink-0 text-fg-subtle" />
          <span className="truncate">{shortModel}</span>
          <ChevronDown size={14} className="shrink-0 text-fg-subtle" />
          <select value={modelValue} onChange={e => selectModel(e.target.value)} onFocus={refreshChatModels}
            aria-label="Chọn mô hình AI" className="absolute inset-0 w-full h-full opacity-0 text-base cursor-pointer">
            {modelOptions}
          </select>
        </label>

        <select
          value={modelValue}
          onChange={e => selectModel(e.target.value)}
          onFocus={refreshChatModels}
          title={modelTitle}
          aria-label="Chọn mô hình AI"
          className="hidden sm:block bg-elevated border border-line text-xs rounded-lg px-2.5 py-1.5 text-fg focus:outline-none font-medium cursor-pointer max-w-[320px]"
        >
          {modelOptions}
        </select>

        {/* Điện thoại: mở Kho Dữ liệu (thanh bên phải) thay cho dải thu gọn ở mép màn hình */}
        <button onClick={() => setIsRightSidebarOpen(true)} aria-label="Mở Kho Dữ liệu và thông số phân vùng"
          className="md:hidden p-2.5 rounded-lg text-fg-muted hover:text-fg-strong hover:bg-hover">
          <FolderOpen size={20} />
        </button>
      </div>
    </header>
  );
}
