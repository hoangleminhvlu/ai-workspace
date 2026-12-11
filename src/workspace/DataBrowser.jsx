// Danh sách Kho Dữ liệu của Kho đang chọn: đường dẫn thư mục, tìm theo Metadata, lọc, thư mục, tập tin,
// tệp chỉ còn trong Kho Tri thức. Dùng trong trang Kho Dữ liệu (/data); trạng thái và xử lý ở useDataStore.
// (Trước đây nằm trong thanh bên phải của AI Workspace.)
import React, { useState } from 'react';
import {
  Loader2, ChevronRight, Database, RefreshCw, Trash2, Eye, FolderOpen, Search, Eraser, FileX, Tag, Tags, X
} from 'lucide-react';
import { SYNC_STATE, formatDateTime } from './constants';
import { fileIcon } from './fileKinds';

export default function DataBrowser({ canManageActive, dataBusyPath, dataCrumbs, dataFiles, dataFilesError, dataFilesLoading, dataFilter, dataFolders, dataSubdir, deleteOneDataFile, metadataEnabled = false, metaResults = null, metaSearching = false, runMetaSearch, clearMetaSearch, openMetaResult, openDataFile, openDataFolder, ragListError, ragOnlyFiles, removeRagChunks, runFolderSync, setDataFilter, syncOneDataFile, syncRunning, viewer, visibleDataFiles, visibleDataFolders, visibleRagOnly }) {
  const [metaQuery, setMetaQuery] = useState('');
  const resetMetaSearch = () => { setMetaQuery(''); clearMetaSearch(); };
  const iconBtn = 'p-1.5 rounded-md text-fg-muted hover:bg-elevated';
  return (
    <div className="min-h-0 flex-1 flex flex-col gap-2">
      {/* Thư mục đang xem: bấm vào một cấp để quay lên. Thư mục con chỉ hiện tên, bấm vào mới nạp nội dung bên trong. */}
      <div className="flex items-center flex-wrap gap-x-1 text-xs text-fg-muted leading-relaxed">
        <FolderOpen size={13} className="text-blue-600 dark:text-blue-400 shrink-0 mr-0.5" />
        <button onClick={() => openDataFolder('')} disabled={!dataSubdir} title="Thư mục gốc của Kho Dữ liệu"
          className={dataSubdir ? 'text-blue-600 dark:text-blue-400 hover:underline' : 'font-semibold text-fg cursor-default'}>Kho</button>
        {dataCrumbs.map((c, i) => (
          <React.Fragment key={c.path}>
            <ChevronRight size={11} className="text-fg-subtle shrink-0" />
            <button onClick={() => openDataFolder(c.path)} disabled={i === dataCrumbs.length - 1} title={c.path}
              className={`max-w-[12rem] truncate ${i === dataCrumbs.length - 1 ? 'font-semibold text-fg cursor-default' : 'text-blue-600 dark:text-blue-400 hover:underline'}`}>{c.name}</button>
          </React.Fragment>
        ))}
        <span className="ml-auto text-[11px] font-mono text-fg-subtle">
          {dataFolders.length ? `${dataFolders.length} thư mục · ` : ''}{dataFiles.length} tệp{ragOnlyFiles.length ? ` · ${ragOnlyFiles.length} chỉ RAG` : ''}
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        {/* TÌM THEO METADATA trong mọi Kho được đọc (không phân biệt dấu); Enter để tìm, xóa ô để quay lại thư mục */}
        {metadataEnabled && (
          <form className="relative flex-1 min-w-[12rem]" onSubmit={(e) => { e.preventDefault(); runMetaSearch(metaQuery); }}>
            <Tags size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input value={metaQuery} placeholder="Tìm theo metadata trong mọi Kho..." aria-label="Tìm theo metadata"
              onChange={(e) => { setMetaQuery(e.target.value); if (!e.target.value) clearMetaSearch(); }}
              className="w-full bg-elevated border border-line text-xs rounded-lg pl-7 pr-7 py-2 text-fg placeholder-fg-subtle focus:outline-none focus:ring-2 focus:ring-blue-500/40" />
            {metaSearching && <Loader2 size={12} className="absolute right-2.5 top-1/2 -translate-y-1/2 animate-spin text-fg-subtle" />}
          </form>
        )}
        {metaResults === null && (
          <div className="relative flex-1 min-w-[12rem]">
            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input value={dataFilter} onChange={(e) => setDataFilter(e.target.value)} placeholder="Lọc trong thư mục đang xem..." aria-label="Lọc trong thư mục đang xem"
              className="w-full bg-elevated border border-line text-xs rounded-lg pl-7 pr-2 py-2 text-fg placeholder-fg-subtle focus:outline-none focus:ring-2 focus:ring-blue-500/40" />
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar flex flex-col gap-1 -mx-1 px-1">
        {metaResults !== null ? (<>
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-fg-subtle">
            <span>Kết quả theo metadata ({metaResults.length})</span>
            <button onClick={resetMetaSearch} title="Quay lại thư mục đang xem" aria-label="Quay lại thư mục đang xem" className="p-0.5 rounded hover:bg-hover"><X size={12} /></button>
          </div>
          {metaResults.length === 0 && <div className="text-xs text-fg-subtle italic text-center py-4">Không có tệp nào khớp.</div>}
          {metaResults.map((r) => {
            const Icon = fileIcon(r.name.slice(r.name.lastIndexOf('.')));
            return (
              <button key={`${r.domain}:${r.path}`} onClick={() => openMetaResult(r)} title={`${r.display_name}: ${r.path}`}
                className="w-full text-left rounded-lg border border-transparent hover:bg-hover px-2.5 py-2 flex items-start gap-2">
                <Icon size={14} className="mt-0.5 shrink-0 text-fg-subtle" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-fg truncate">{r.title || r.name}</span>
                  <span className="block text-[11px] text-fg-subtle truncate">{r.display_name} · {r.path}</span>
                </span>
              </button>
            );
          })}
        </>) : dataFilesError ? (
          <div className="text-xs text-red-600 dark:text-red-400 py-2">{dataFilesError}</div>
        ) : (<>
          {visibleDataFolders.map((dir) => (
            <div key={dir.path} className="rounded-lg border border-transparent hover:bg-hover px-2.5 py-2 flex items-center gap-2 transition-all">
              <button onClick={() => openDataFolder(dir.path)} title={`Mở thư mục: ${dir.path}`} className="min-w-0 flex-1 text-left flex items-center gap-2">
                <FolderOpen size={14} className="shrink-0 text-amber-500" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-fg truncate">{dir.name}</span>
                  <span className="block text-[11px] text-fg-subtle truncate">{dir.rag_files ? `${dir.rag_files} tệp đã RAG` : 'Chưa RAG tệp nào'}</span>
                </span>
                <ChevronRight size={13} className="shrink-0 text-fg-subtle" />
              </button>
              {canManageActive && (
                <button onClick={() => runFolderSync(dir.path)} disabled={syncRunning}
                  title={`RAG các tệp chưa đồng bộ / đã sửa trong thư mục ${dir.path} (gồm thư mục con)`} aria-label={`RAG thư mục ${dir.name}`}
                  className="p-1.5 rounded-md text-fg-muted hover:text-blue-600 dark:hover:text-blue-400 hover:bg-elevated disabled:opacity-40">
                  <RefreshCw size={13} />
                </button>
              )}
            </div>
          ))}
          {visibleDataFolders.length + visibleDataFiles.length === 0 && (
            <div className={`text-xs text-fg-subtle italic text-center ${ragOnlyFiles.length ? 'py-2' : 'py-6'}`}>
              {dataFilesLoading ? 'Đang tải danh sách tập tin...'
                : dataFolders.length + dataFiles.length ? 'Không có thư mục, tập tin khớp bộ lọc.'
                : dataSubdir ? 'Thư mục này chưa có tập tin.'
                : canManageActive ? 'Kho chưa có tập tin. Bấm Tải lên để thêm.' : 'Kho chưa có tập tin.'}
            </div>
          )}
          {visibleDataFiles.map((file) => {
            const st = SYNC_STATE[file.sync_state] || SYNC_STATE.not_synced;
            const Icon = fileIcon(file.ext);
            const ragCapable = file.rag_capable !== false;
            const busy = dataBusyPath === file.path || (file.rag_id && dataBusyPath === `rag:${file.rag_id}`);
            return (
              <div key={file.path} className={`rounded-lg border px-2.5 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 transition-all ${viewer?.path === file.path ? 'border-blue-500/40 bg-active' : 'border-transparent hover:bg-hover'}`}>
                <button onClick={() => openDataFile(file)} title={`Xem nội dung: ${file.path}`} className="min-w-[12rem] flex-1 text-left flex items-start gap-2">
                  <Icon size={14} className="mt-0.5 shrink-0 text-fg-subtle" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-medium text-fg truncate">{file.name}</span>
                    {file.has_meta && file.meta_title ? (
                      <span className="block text-[11px] text-blue-700 dark:text-blue-300 truncate" title={`${file.meta_template}: ${file.meta_title}`}>
                        <Tag size={10} className="inline -mt-0.5 mr-0.5" />{file.meta_title}
                      </span>
                    ) : null}
                    <span className="block text-[11px] text-fg-subtle truncate">{file.size_display}{file.modified ? ` · ${formatDateTime(file.modified)}` : ''}</span>
                  </span>
                </button>
                <div className="flex items-center justify-between gap-2 max-sm:w-full max-sm:pl-[22px]">
                  {ragCapable ? (
                    <span className={`text-[11px] flex items-center gap-1 whitespace-nowrap ${st.text}`} title={file.last_sync ? `RAG lần cuối: ${formatDateTime(file.last_sync)}` : 'Chưa đồng bộ vào Kho Tri thức'}>
                      <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
                      {st.label}{file.chunk_count ? ` · ${file.chunk_count} đoạn` : ''}
                    </span>
                  ) : (
                    <span className="text-[11px] flex items-center gap-1 whitespace-nowrap text-fg-subtle" title="Định dạng này được lưu trữ và quản trị Metadata, không RAG vào Kho Tri thức">
                      <span className="w-1.5 h-1.5 rounded-full bg-gray-400" /> Lưu trữ
                    </span>
                  )}
                  <span className="flex items-center gap-0.5 min-w-[7.5rem] justify-end">
                    {busy ? (
                      <Loader2 size={13} className="animate-spin text-fg-muted" />
                    ) : (<>
                      <button onClick={() => openDataFile(file)} title="Xem nội dung" aria-label={`Xem ${file.name}`} className={`${iconBtn} hover:text-fg-strong`}><Eye size={13} /></button>
                      {metadataEnabled && (
                        <button onClick={() => openDataFile(file, { metadata: true })} title={file.has_meta ? 'Xem / sửa metadata' : 'Metadata (chưa có)'} aria-label={`Metadata của ${file.name}`}
                          className={`p-1.5 rounded-md hover:bg-elevated ${file.has_meta ? 'text-blue-600 dark:text-blue-400' : 'text-fg-muted hover:text-fg-strong'}`}><Tags size={13} /></button>
                      )}
                      {canManageActive && ragCapable && (
                        <button onClick={() => syncOneDataFile(file)} title="Đồng bộ tập tin vào Kho Tri thức" aria-label={`RAG ${file.name}`} className={`${iconBtn} hover:text-blue-600 dark:hover:text-blue-400`}><RefreshCw size={13} /></button>
                      )}
                      {canManageActive && file.rag_id && (
                        <button onClick={() => removeRagChunks(file)} title={`Gỡ ${file.chunk_count} đoạn tri thức khỏi Kho Tri thức (giữ tập tin trong Kho Dữ liệu)`} aria-label={`Gỡ đoạn tri thức của ${file.name}`}
                          className={`${iconBtn} hover:text-amber-600 dark:hover:text-amber-400`}><Eraser size={13} /></button>
                      )}
                      {canManageActive && (
                        <button onClick={() => deleteOneDataFile(file)} title="Xóa tập tin (chuyển vào thùng rác) và gỡ đoạn tri thức liên quan" aria-label={`Xóa ${file.name}`} className={`${iconBtn} hover:text-red-600 dark:hover:text-red-400`}><Trash2 size={13} /></button>
                      )}
                    </>)}
                  </span>
                </div>
              </div>
            );
          })}
        </>)}

        {/* TỆP CHỈ CÒN TRONG KHO TRI THỨC: đoạn tri thức vẫn nằm trong PGVector (và vẫn được dùng khi hỏi đáp) dù tập tin
            đã bị xóa / chuyển khỏi Kho Dữ liệu, hoặc được nạp trực tiếp từ AI Chat/Work, Trao đổi trực tuyến */}
        {!dataFilesError && metaResults === null && ragListError && (
          <div className="text-[11px] text-amber-700 dark:text-amber-400 py-1">{ragListError}</div>
        )}
        {!dataFilesError && metaResults === null && ragOnlyFiles.length > 0 && (
          <div className="mt-2 pt-2 border-t border-dashed border-line flex flex-col gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-1"
              title="Các tệp đã RAG: đoạn tri thức vẫn được lưu trong Kho Tri thức (PGVector) và vẫn được dùng khi hỏi đáp, dù tập tin không có trong Kho Dữ liệu.">
              <Database size={11} /> Chỉ còn trong Kho Tri thức ({ragOnlyFiles.length})
            </span>
            {visibleRagOnly.length === 0 && (
              <div className="text-xs text-fg-subtle italic py-1 text-center">Không có tệp đã RAG khớp bộ lọc.</div>
            )}
            {visibleRagOnly.map((item) => (
              <div key={item.id} className="rounded-lg border border-transparent hover:bg-hover px-2.5 py-2 flex items-center gap-2">
                <FileX size={14} className="shrink-0 text-amber-600 dark:text-amber-400" />
                <span className="min-w-0 flex-1" title={item.path || item.name}>
                  <span className="block text-xs font-medium text-fg truncate">{item.name}</span>
                  <span className="block text-[11px] text-fg-subtle truncate">
                    {item.origin === 'deleted'
                      ? (item.path && item.path !== item.name ? `${item.path} · ` : '') + 'Tập tin không còn trong Kho Dữ liệu'
                      : 'Nạp trực tiếp, không qua Kho Dữ liệu'}
                  </span>
                  <span className="block text-[11px] text-amber-700 dark:text-amber-400" title={item.last_sync ? `RAG lần cuối: ${formatDateTime(item.last_sync)}` : undefined}>
                    Đã RAG · {item.chunk_count} đoạn · {item.size_display}
                  </span>
                </span>
                {dataBusyPath === `rag:${item.id}` ? (
                  <Loader2 size={13} className="animate-spin text-fg-muted" />
                ) : canManageActive && (
                  <button onClick={() => removeRagChunks(item)} title={`Gỡ ${item.chunk_count} đoạn tri thức của tệp này khỏi Kho Tri thức`} aria-label={`Gỡ đoạn tri thức của ${item.name}`}
                    className={`${iconBtn} hover:text-red-600 dark:hover:text-red-400`}><Eraser size={13} /></button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
