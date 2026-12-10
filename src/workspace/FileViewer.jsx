// Trình xem tập tin Kho Dữ liệu (thay khung hội thoại cho đến khi đóng hoặc gửi câu hỏi mới).
// Tách từ App.jsx: trạng thái và xử lý vẫn nằm ở App, thành phần này chỉ hiển thị và gọi lại qua props.
// Xem bản gốc PDF, ảnh, âm thanh, video; văn bản đã bóc tách của TXT / MD / DOCX; định dạng khác chỉ tải về. Mọi tệp có Metadata.
import {
  Loader2, RefreshCw, Trash2, Download, X
} from 'lucide-react';
import Markdown from '../components/Markdown';
import MetadataPanel from './MetadataPanel';
import { SYNC_STATE, formatDateTime } from './constants';
import { fileIcon } from './fileKinds';

export default function FileViewer({ activeDomain, canManageActive, closeViewer, dataBusyPath, deleteOneDataFile, downloadDataFile, metadataEnabled, onMetadataChanged, selectedColDetails, syncOneDataFile, viewer }) {
  const Icon = fileIcon(viewer.ext);
  const ragCapable = viewer.rag_capable !== false;
  const st = SYNC_STATE[viewer.sync_state] || SYNC_STATE.not_synced;
  return (
    <div className="w-full bg-card border border-line rounded-xl shadow-sm flex flex-col">
      <div className="flex items-start justify-between gap-3 p-4 border-b border-line">
        <div className="min-w-0">
          <div className="text-sm font-bold text-fg-strong flex items-center gap-2">
            <Icon size={14} className="text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="truncate min-w-0">{viewer.meta_title || viewer.name}</span>
          </div>
          <div className="text-[11px] text-fg-subtle mt-0.5 truncate">
            Kho {selectedColDetails.display_name}: {viewer.path} · {viewer.size_display} · cập nhật {formatDateTime(viewer.modified)}
          </div>
          {ragCapable ? (
            <div className={`text-[11px] mt-0.5 flex items-center gap-1 ${st.text}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
              {st.label}
              {viewer.chunk_count ? ` · ${viewer.chunk_count} đoạn tri thức` : ''}
            </div>
          ) : (
            <div className="text-[11px] mt-0.5 text-fg-subtle">Chỉ lưu trữ và quản trị Metadata (định dạng này không RAG vào Kho Tri thức)</div>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {canManageActive && ragCapable && (
            <button onClick={() => syncOneDataFile(viewer)} disabled={dataBusyPath === viewer.path} title="Đồng bộ tập tin vào Kho Tri thức"
              className="px-2 py-1.5 rounded-lg text-[11px] font-bold bg-elevated border border-line text-fg hover:bg-hover flex items-center gap-1 disabled:opacity-50">
              <RefreshCw size={12} className={`text-blue-600 dark:text-blue-400 ${dataBusyPath === viewer.path ? 'animate-spin' : ''}`} /> RAG
            </button>
          )}
          <button onClick={() => downloadDataFile(viewer)} title="Tải tập tin về máy" className="p-1.5 rounded-lg text-fg-muted hover:text-fg-strong hover:bg-hover"><Download size={14} /></button>
          {canManageActive && (
            <button onClick={() => deleteOneDataFile(viewer)} disabled={dataBusyPath === viewer.path} title="Xóa (chuyển vào thùng rác)" className="p-1.5 rounded-lg text-fg-muted hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/20 disabled:opacity-50"><Trash2 size={14} /></button>
          )}
          <button onClick={closeViewer} title="Đóng, quay lại hội thoại" className="p-1.5 rounded-lg text-fg-muted hover:text-fg-strong hover:bg-hover"><X size={14} /></button>
        </div>
      </div>
      {metadataEnabled && (
        <MetadataPanel key={`${activeDomain}:${viewer.path}`} domain={activeDomain} file={viewer} onChanged={onMetadataChanged}
          defaultOpen={viewer.focusMetadata || viewer.kind === 'none'} />
      )}
      <div className="p-4">
        {viewer.loading ? (
          <div className="py-16 flex items-center justify-center gap-2 text-xs text-fg-muted"><Loader2 size={14} className="animate-spin" /> Đang mở tập tin...</div>
        ) : viewer.error ? (
          <div className="p-3 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/40 text-red-600 dark:text-red-400 text-xs rounded-xl">{viewer.error}</div>
        ) : viewer.kind === 'none' ? (
          <div className="py-10 flex flex-col items-center gap-3 text-xs text-fg-muted">
            <Icon size={28} className="text-fg-subtle" />
            <span>Định dạng {viewer.ext || 'này'} không xem trực tiếp được trong AI Workspace.</span>
            <button onClick={() => downloadDataFile(viewer)} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-elevated border border-line text-fg hover:bg-hover flex items-center gap-1"><Download size={12} /> Tải về máy</button>
          </div>
        ) : viewer.blobUrl && viewer.kind === 'image' ? (
          <div className="flex justify-center bg-elevated rounded-lg border border-line p-2">
            <img src={viewer.blobUrl} alt={viewer.meta_title || viewer.name} className="max-w-full max-h-[68vh] object-contain" />
          </div>
        ) : viewer.blobUrl && viewer.kind === 'audio' ? (
          <audio src={viewer.blobUrl} controls className="w-full" />
        ) : viewer.blobUrl && viewer.kind === 'video' ? (
          <video src={viewer.blobUrl} controls className="w-full max-h-[68vh] rounded-lg border border-line bg-black" />
        ) : viewer.blobUrl ? (
          <iframe src={viewer.blobUrl} title={viewer.name} className="w-full h-[68vh] rounded-lg border border-line bg-white" />
        ) : viewer.ext === '.md' ? (
          <div className="prose prose-sm dark:prose-invert max-w-none break-words"><Markdown>{viewer.content || ''}</Markdown></div>
        ) : (
          <pre className="text-xs leading-relaxed whitespace-pre-wrap break-words font-mono text-fg">{viewer.content || '(Tập tin không có nội dung văn bản)'}</pre>
        )}
        {viewer.truncated && (
          <div className="mt-3 text-[11px] text-amber-700 dark:text-amber-400">Nội dung quá dài nên chỉ hiển thị phần đầu. Hãy tải tập tin về để xem đầy đủ.</div>
        )}
      </div>
    </div>
  );
}
