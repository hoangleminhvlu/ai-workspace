// Trình xem tập tin Kho Dữ liệu (thay khung hội thoại cho đến khi đóng hoặc gửi câu hỏi mới).
// Tách từ App.jsx: trạng thái và xử lý vẫn nằm ở App, thành phần này chỉ hiển thị và gọi lại qua props.
import {
  Loader2, FileText, RefreshCw, Trash2, Download, X
} from 'lucide-react';
import Markdown from '../components/Markdown';
import { SYNC_STATE, formatDateTime } from './constants';

export default function FileViewer({ canManageActive, closeViewer, dataBusyPath, deleteOneDataFile, downloadDataFile, selectedColDetails, syncOneDataFile, viewer }) {
  return (
    <div className="w-full bg-card border border-line rounded-xl shadow-sm flex flex-col">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-3 p-3 sm:p-4 border-b border-line">
        <div className="min-w-0">
          <div className="text-[15px] sm:text-sm font-bold text-fg-strong flex items-center gap-2">
            <FileText size={14} className="text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="truncate min-w-0">{viewer.name}</span>
          </div>
          <div className="text-[12px] sm:text-[11px] text-fg-subtle mt-0.5 break-all sm:break-normal sm:truncate">
            Kho {selectedColDetails.display_name}: {viewer.path} · {viewer.size_display} · cập nhật {formatDateTime(viewer.modified)}
          </div>
          <div className={`text-[12px] sm:text-[11px] mt-0.5 flex items-center gap-1 ${(SYNC_STATE[viewer.sync_state] || SYNC_STATE.not_synced).text}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${(SYNC_STATE[viewer.sync_state] || SYNC_STATE.not_synced).dot}`} />
            {(SYNC_STATE[viewer.sync_state] || SYNC_STATE.not_synced).label}
            {viewer.chunk_count ? ` · ${viewer.chunk_count} đoạn tri thức` : ''}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0 max-sm:-mr-1 max-sm:justify-end">
          {canManageActive && (
            <button onClick={() => syncOneDataFile(viewer)} disabled={dataBusyPath === viewer.path} title="Đồng bộ tập tin vào Kho Tri thức"
              className="px-3 py-2.5 sm:px-2 sm:py-1.5 rounded-lg text-[13px] sm:text-[11px] font-bold bg-elevated border border-line text-fg hover:bg-hover flex items-center gap-1 disabled:opacity-50">
              <RefreshCw size={14} className={`sm:w-3 sm:h-3 text-blue-600 dark:text-blue-400 ${dataBusyPath === viewer.path ? 'animate-spin' : ''}`} /> RAG
            </button>
          )}
          <button onClick={() => downloadDataFile(viewer)} title="Tải tập tin về máy" aria-label="Tải tập tin về máy" className="p-2.5 sm:p-1.5 rounded-lg text-fg-muted hover:text-fg-strong hover:bg-hover"><Download size={18} className="sm:w-3.5 sm:h-3.5" /></button>
          {canManageActive && (
            <button onClick={() => deleteOneDataFile(viewer)} disabled={dataBusyPath === viewer.path} title="Xóa (chuyển vào thùng rác)" aria-label="Xóa (chuyển vào thùng rác)" className="p-2.5 sm:p-1.5 rounded-lg text-fg-muted hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/20 disabled:opacity-50"><Trash2 size={18} className="sm:w-3.5 sm:h-3.5" /></button>
          )}
          <button onClick={closeViewer} title="Đóng, quay lại hội thoại" aria-label="Đóng, quay lại hội thoại" className="p-2.5 sm:p-1.5 rounded-lg text-fg-muted hover:text-fg-strong hover:bg-hover"><X size={18} className="sm:w-3.5 sm:h-3.5" /></button>
        </div>
      </div>
      <div className="p-3 sm:p-4 min-w-0">
        {viewer.loading ? (
          <div className="py-16 flex items-center justify-center gap-2 text-[14px] sm:text-xs text-fg-muted"><Loader2 size={14} className="animate-spin" /> Đang mở tập tin...</div>
        ) : viewer.error ? (
          <div className="p-3 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/40 text-red-600 dark:text-red-400 text-[14px] sm:text-xs rounded-xl break-words">{viewer.error}</div>
        ) : viewer.blobUrl ? (
          <iframe src={viewer.blobUrl} title={viewer.name} className="w-full h-[68dvh] sm:h-[68vh] rounded-lg border border-line bg-white" />
        ) : viewer.ext === '.md' ? (
          <div className="prose prose-sm dark:prose-invert max-w-none break-words"><Markdown>{viewer.content || ''}</Markdown></div>
        ) : (
          <pre className="text-[13px] sm:text-xs leading-relaxed whitespace-pre-wrap break-words font-mono text-fg">{viewer.content || '(Tập tin không có nội dung văn bản)'}</pre>
        )}
        {viewer.truncated && (
          <div className="mt-3 text-[12px] sm:text-[11px] text-amber-700 dark:text-amber-400">Nội dung quá dài nên chỉ hiển thị phần đầu. Hãy tải tập tin về để xem đầy đủ.</div>
        )}
      </div>
    </div>
  );
}
