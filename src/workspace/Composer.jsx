// Ô nhập câu hỏi của AI Chat/Work: lệnh nhanh (/), đính kèm tài liệu RAG, nút Gửi.
// Tách từ App.jsx: trạng thái và xử lý vẫn nằm ở App, thành phần này chỉ hiển thị và gọi lại qua props.
// Điện thoại: chữ 16px (iOS không tự phóng to khi chạm vào ô nhập), nút Đính kèm / Gửi 40px, chừa thanh Home.
import {
  Send, Paperclip
} from 'lucide-react';

export default function Composer({ canManageActive, fileInputRef, filteredCommands, handleFileUpload, handleInputChange, handleInputKeyDown, handleSendPrompt, inputPrompt, promptInputRef, selectCommand, selectedCmdIndex, showSlashMenu }) {
  const canSend = !!inputPrompt.trim();
  return (
    <div className="px-3 pt-2 sm:p-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-line bg-app flex flex-col items-center shrink-0">
      <div className="w-full min-w-0 relative">

        {showSlashMenu && (
          <div className="absolute bottom-full left-0 w-full bg-panel border border-line rounded-xl p-1.5 shadow-2xl mb-2 z-20 flex flex-col max-h-64 sm:max-h-48 overflow-y-auto">
            <div className="text-[11px] sm:text-[10px] font-semibold sm:font-bold text-fg-subtle px-2.5 py-1 sm:uppercase sm:tracking-wider border-b border-line mb-1">Lệnh nhanh</div>
            {filteredCommands.map((item, idx) => (
              <button
                key={item.cmd}
                onClick={() => selectCommand(item.cmd)}
                className={`w-full text-left px-3 py-2.5 sm:py-2 rounded-lg flex flex-col items-start sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-3 text-sm transition-all ${idx === selectedCmdIndex ? 'bg-blue-600 text-white font-medium' : 'hover:bg-hover text-fg'}`}
              >
                <span className="font-mono">{item.cmd}</span>
                <span className={`text-[12px] sm:text-right ${idx === selectedCmdIndex ? 'text-blue-100' : 'text-fg-subtle'}`}>{item.desc}</span>
              </button>
            ))}
          </div>
        )}

        <div className="w-full bg-panel border border-line rounded-3xl sm:rounded-2xl p-1.5 sm:p-2.5 flex items-end sm:flex-col sm:items-stretch gap-1 sm:gap-2 sm:shadow-lg">
          {/* Điện thoại: một hàng [Đính kèm] [ô nhập] [Gửi] như ứng dụng nhắn tin; màn hình rộng: ô nhập ở trên, nút ở dưới */}
          <button
            type="button"
            onClick={() => fileInputRef.current.click()}
            disabled={!canManageActive}
            aria-label="Đính kèm tài liệu RAG"
            className={`sm:hidden w-10 h-10 shrink-0 rounded-full flex items-center justify-center transition-all ${canManageActive ? 'text-fg-muted hover:text-fg-strong hover:bg-hover' : 'text-fg-subtle opacity-40 cursor-not-allowed'}`}
            title={canManageActive ? "Đính kèm tài liệu RAG" : "Bạn chỉ có quyền khai thác (không được nạp tài liệu) ở kho này"}
          >
            <Paperclip size={20} />
          </button>
          <textarea
            ref={promptInputRef}
            value={inputPrompt}
            onChange={handleInputChange}
            onKeyDown={handleInputKeyDown}
            placeholder="Nhập câu hỏi, hoặc gõ / ..."
            aria-label="Nội dung câu hỏi"
            rows={1}
            className="flex-1 min-w-0 w-full bg-transparent resize-none text-base sm:text-[15px] text-fg placeholder-fg-subtle focus:outline-none px-1 sm:px-2 py-2 sm:py-1 leading-relaxed custom-scrollbar overflow-y-auto max-h-40"
          />
          <button
            onClick={handleSendPrompt}
            disabled={!canSend}
            aria-label="Gửi câu hỏi"
            className={`sm:hidden w-10 h-10 shrink-0 rounded-full flex items-center justify-center transition-all ${canSend ? 'bg-blue-600 text-white' : 'bg-elevated text-fg-subtle cursor-not-allowed'}`}
          >
            <Send size={18} />
          </button>

          <div className="hidden sm:flex items-center justify-between px-2 pt-1 border-t border-line">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => fileInputRef.current.click()}
                disabled={!canManageActive}
                aria-label="Đính kèm tài liệu RAG"
                className={`p-1.5 rounded-lg transition-all ${canManageActive ? 'text-fg-muted hover:text-fg-strong hover:bg-hover' : 'text-fg-subtle opacity-40 cursor-not-allowed'}`}
                title={canManageActive ? "Đính kèm tài liệu RAG" : "Bạn chỉ có quyền khai thác (không được nạp tài liệu) ở kho này"}
              >
                <Paperclip size={14} />
              </button>
              <span className="text-[12px] text-fg-subtle font-medium">Enter để gửi · Shift+Enter để xuống hàng</span>
            </div>

            <button
              onClick={handleSendPrompt}
              disabled={!canSend}
              aria-label="Gửi câu hỏi"
              className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all ${canSend ? 'bg-blue-600 text-white shadow-md' : 'bg-elevated text-fg-subtle cursor-not-allowed'}`}
            >
              <Send size={14} />
            </button>
          </div>
          <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".pdf,.txt,.md,.docx" className="hidden" />
        </div>
      </div>
    </div>
  );
}
