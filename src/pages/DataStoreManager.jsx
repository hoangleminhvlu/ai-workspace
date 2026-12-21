/**
 * Kho Dữ liệu: quản trị thư mục, tập tin, Metadata và RAG của một Kho Tri thức trong khung cửa sổ đầy đủ
 * (như Trao đổi trực tuyến, Lịch sử Làm việc, Giám sát Hệ thống). Trước đây nằm ở thanh bên phải của AI Workspace.
 * Mở từ mục KHO TRI THỨC ở thanh bên trái; ?store=<storage_key> chọn sẵn Kho. Quyền thật do AI Platform kiểm tra ở từng API.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Database, FileText, FolderOpen, HardDrive, Loader2, RefreshCw, Settings2, ShieldCheck, Upload
} from 'lucide-react';
import iThunderAPI, { getStoragePermission, requestSelectDomain } from '../services/api';
import useDataStore from '../workspace/useDataStore';
import DataBrowser from '../workspace/DataBrowser';
import FileViewer from '../workspace/FileViewer';
import { PERSONAL_STORE, STORE_GROUPS, storeGroup, storeLabel, storeDescription } from '../workspace/constants';
import { Button, Notice, controlCls } from './identity/shared';
import useCompactUI from '../mobile/compactUI';
import LookupSwitch from '../mobile/LookupSwitch';
import useGatewayFeatures from '../auth/useGatewayFeatures';

const sessionRole = () => {
  try { return JSON.parse(localStorage.getItem('tara_user') || 'null')?.userRole || ''; } catch { return ''; }
};

const Stat = ({ icon, label, value, cls = 'text-fg' }) => {
  const Icon = icon;
  return (
    <span className="flex items-center gap-1.5 text-[11px] text-fg-muted whitespace-nowrap">
      <Icon size={12} className="shrink-0" />{label}: <b className={`font-mono ${cls}`}>{value}</b>
    </span>
  );
};

export default function DataStoreManager() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [collections, setCollections] = useState(null);   // null: đang tải
  const [loadError, setLoadError] = useState('');
  const requested = searchParams.get('store') || '';
  // Giao diện gọn (điện thoại, Mobile App): xem thư mục, tập tin, Metadata và TẢI LÊN (tự RAG tệp văn bản);
  // xóa, RAG thủ công, sửa Metadata làm trên máy tính / máy tính bảng
  const { compact } = useCompactUI();
  const ocr = !!useGatewayFeatures()?.ocr;   // AI Platform có OCR: ảnh, PDF quét cũng RAG được
  const ragKinds = ocr ? 'PDF, DOCX, TXT, MD, ảnh và PDF quét qua OCR' : 'PDF, DOCX, TXT, MD';

  const refreshCollections = async () => {
    try {
      const data = await iThunderAPI.getCollections();
      if (Array.isArray(data)) { setCollections(data); setLoadError(''); }
      else { setCollections(c => c || []); setLoadError(data?.detail || 'Không nạp được danh mục Kho Tri thức.'); }
    } catch {
      setCollections(c => c || []);
      setLoadError('Không kết nối được AI Gateway.');
    }
  };
  useEffect(() => { refreshCollections(); }, []);

  const list = collections || [];
  // Kho được yêu cầu không có trong danh mục (không còn quyền): dùng Kho Cá nhân, rồi Kho đầu tiên
  const active = list.find(c => c.storage_key === requested) || list.find(c => c.storage_key === PERSONAL_STORE) || list[0] || null;
  const activeDomain = active?.storage_key || null;
  const permission = getStoragePermission(active, sessionRole());
  const canUpload = permission === 'manage';
  const canManage = canUpload && !compact;

  const data = useDataStore({
    activeDomain, viewState: activeDomain ? 'WORKSPACE' : 'LOADING',
    refreshCollections: () => refreshCollections(),
    runSync: (subdir, force) => runSync(subdir, force),
  });

  // RAG một thư mục (hoặc cả Kho): báo tiến trình và kết quả ngay trong trang (trước đây báo trong khung Chat)
  const runSync = async (subdir, force) => {
    const where = subdir ? `thư mục ${subdir} của ` : '';
    data.showDataNotice('info', `Đang RAG các tệp chưa đồng bộ hoặc đã sửa trong ${where}Kho Dữ liệu ${active?.display_name || ''}...`);
    try {
      const res = await iThunderAPI.syncDirectory(activeDomain, { subdir, force });
      if (res?.status === 'SUCCESS') {
        await Promise.all([refreshCollections(), data.refreshDataFiles()]);
        const more = res.remaining > 0 ? '\nKho còn tệp chưa RAG: bấm Đồng bộ lần nữa để nạp tiếp.' : '';
        data.showDataNotice('success', (res.detail || 'Đã đồng bộ Kho Tri thức.') + more);
      } else {
        data.showDataNotice('error', `Đồng bộ thất bại: ${res?.detail || 'AI Gateway phản hồi lỗi.'}`);
      }
    } catch {
      data.showDataNotice('error', 'Mất kết nối tới AI Gateway khi đồng bộ.');
    }
  };

  const selectStore = (key) => setSearchParams(key ? { store: key } : {}, { replace: true });
  // Về AI Workspace: chọn sẵn Kho đang xem làm Kho Tri thức của AI Chat/Work
  const backToWorkspace = () => { if (activeDomain) requestSelectDomain(activeDomain); navigate('/'); };

  const { viewer } = data;
  const notice = data.dataNotice;
  // Màn hình hẹp: trình xem thay danh sách và nằm dưới khung thông số, cuộn tới khi mở một tệp
  const viewerRef = useRef(null);
  // (cuộn lại khi tệp mở xong: lúc đang tải, trang có thể chưa đủ cao để cuộn)
  const viewerPath = viewer?.path;
  const viewerLoading = !!viewer?.loading;
  useEffect(() => {
    if (viewerPath && window.matchMedia('(max-width: 1023px)').matches) viewerRef.current?.scrollIntoView({ block: 'start' });
  }, [viewerPath, viewerLoading]);

  return (
    <div className="w-screen h-app flex flex-col bg-app text-fg font-sans antialiased overflow-hidden">
      <header className="h-14 border-b border-line bg-panel px-6 max-md:px-4 flex items-center gap-3 shrink-0">
        <button onClick={backToWorkspace} aria-label="Về AI Workspace" title="Về AI Workspace (dùng Kho này trong AI Chat/Work)"
          className="p-1.5 rounded-lg hover:bg-hover text-fg-muted hover:text-fg-strong transition-all">
          <ArrowLeft size={16} />
        </button>
        {compact ? <LookupSwitch active="data" /> : (<>
          <span className="text-sm font-bold uppercase tracking-wider text-fg truncate">Kho Dữ liệu</span>
          <span className="hidden md:inline text-xs text-fg-muted truncate">Thư mục, tập tin, Metadata và RAG của Kho Tri thức</span>
        </>)}
      </header>

      <main className="flex-1 min-h-0 p-6 max-md:p-4 flex flex-col gap-3 overflow-y-auto lg:overflow-hidden">
        <Notice notice={loadError ? { type: 'error', text: loadError } : null} />

        {/* THÔNG SỐ PHÂN VÙNG VÀ THAO TÁC CHÍNH CỦA KHO ĐANG CHỌN */}
        <section className="shrink-0 border border-line rounded-2xl bg-panel p-4 flex flex-col gap-3" aria-label="Kho đang chọn">
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Chọn Kho" value={activeDomain || ''} onChange={e => selectStore(e.target.value)}
              disabled={!list.length} className={`${controlCls} flex-1 min-w-[14rem] max-w-md font-semibold`}>
              {!list.length && <option value="">{collections === null ? 'Đang tải danh mục Kho...' : 'Không có Kho nào'}</option>}
              {list.filter(c => c.storage_key === PERSONAL_STORE).map(c => <option key={c.storage_key} value={c.storage_key}>{c.display_name}</option>)}
              {STORE_GROUPS.map(g => {
                const items = list.filter(c => c.storage_key !== PERSONAL_STORE && storeGroup(c) === g.id);
                return items.length > 0 && (
                  <optgroup key={g.id} label={g.label}>
                    {items.map(c => <option key={c.storage_key} value={c.storage_key}>{storeLabel(c)}</option>)}
                  </optgroup>
                );
              })}
            </select>
            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <Button icon={RefreshCw} onClick={() => { refreshCollections(); data.refreshDataFiles(); }} disabled={!activeDomain}>Làm mới</Button>
              {canUpload && (
                <Button icon={Upload} busy={data.dataBusyPath === '__upload__'} onClick={() => data.dataFileInputRef.current?.click()}
                  title={data.dataSubdir ? `Tải tập tin lên thư mục ${data.dataSubdir}` : 'Tải tập tin lên thư mục gốc của Kho Dữ liệu'}>Tải lên</Button>
              )}
              {canManage && (
                <Button variant="primary" icon={data.syncRunning ? Loader2 : RefreshCw} disabled={data.syncRunning}
                  onClick={() => data.runFolderSync(data.dataSubdir)}
                  title={data.dataSubdir ? `RAG các tệp chưa đồng bộ / đã sửa trong thư mục ${data.dataSubdir} (gồm thư mục con)` : 'RAG các tệp chưa đồng bộ / đã sửa của toàn bộ Kho Dữ liệu'}>
                  {data.syncRunning ? 'Đang RAG...' : data.dataSubdir ? 'RAG thư mục đang xem' : 'Đồng bộ Kho Tri thức'}
                </Button>
              )}
              {/* Kết nối Kho Đám mây, mẫu Metadata, tên / mô tả Kho: trang Quản trị Phân vùng Kho Tri thức */}
              {!compact && <Button icon={Settings2} onClick={() => navigate('/knowledge')} title="Kết nối Kho Đám mây, mẫu Metadata, tên và mô tả Kho">Cài đặt Kho</Button>}
            </div>
          </div>
          <input type="file" ref={data.dataFileInputRef} multiple className="hidden"
            accept={data.allowedExtensions.length ? data.allowedExtensions.join(',') : '.pdf,.txt,.md,.docx'}
            onChange={(e) => { const picked = Array.from(e.target.files || []); e.target.value = ''; data.uploadDataFiles(picked); }} />

          {active && (<>
            {storeDescription(active) && <p className="text-xs text-fg-muted break-words">{storeDescription(active)}</p>}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
              <Stat icon={Database} label="Mã định danh vùng" value={active.collection_name} cls="text-amber-600 dark:text-amber-500" />
              <Stat icon={FileText} label="Tập tin" value={`${active.file_count} tệp`} />
              <Stat icon={Database} label="Đoạn (Chunks)" value={`${active.chunk_count} đoạn`} cls="text-emerald-600 dark:text-emerald-400" />
              <Stat icon={HardDrive} label="Dung lượng" value={active.storage_size} cls="text-cyan-600 dark:text-cyan-400" />
              <Stat icon={ShieldCheck} label="Quyền của bạn" value={permission === 'manage' ? 'Quản trị' : permission === 'read' ? 'Chỉ khai thác' : 'Không truy cập'}
                cls={canUpload ? 'text-emerald-600 dark:text-emerald-400 font-sans' : 'text-amber-600 dark:text-amber-400 font-sans'} />
            </div>
            {canManage && (
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                <label className="flex items-center gap-1.5 text-[11px] text-fg-muted cursor-pointer select-none">
                  <input type="checkbox" checked={data.autoSyncUpload} onChange={(e) => data.setAutoSyncUpload(e.target.checked)} className="accent-blue-600" />
                  Tự động RAG tệp văn bản ({ragKinds}) khi tải lên
                </label>
                <label className="flex items-center gap-1.5 text-[11px] text-fg-muted cursor-pointer select-none">
                  <input type="checkbox" checked={data.syncForce} onChange={(e) => data.setSyncForce(e.target.checked)} disabled={data.syncRunning} className="accent-blue-600" />
                  RAG lại cả tệp đã đồng bộ
                </label>
              </div>
            )}
            {compact && permission === 'manage' && (
              <p className="text-[11px] text-fg-muted">Trên điện thoại: tải tập tin lên Kho (tệp {ragKinds} tự nạp vào Kho Tri thức). Xóa tập tin, đồng bộ RAG và sửa Metadata trên máy tính hoặc máy tính bảng.</p>
            )}
            {permission === 'read' && (
              <p className="text-[11px] text-amber-700 dark:text-amber-300">
                Chế độ xem giới hạn: bạn khai thác hội thoại trên Kho <b>{active.display_name}</b> nhưng không có quyền nạp, xóa hay đồng bộ dữ liệu.
              </p>
            )}
          </>)}
        </section>

        {notice && <div className="shrink-0 whitespace-pre-line"><Notice notice={notice} /></div>}

        {/* Danh sách bên trái, trình xem tệp bên phải; màn hình hẹp: trình xem thay danh sách cho đến khi đóng */}
        <div className="lg:flex-1 lg:min-h-0 grid grid-cols-1 gap-3 lg:grid-cols-[minmax(22rem,34rem)_minmax(0,1fr)]">
          <section className={`min-w-0 min-h-[20rem] border border-line rounded-2xl bg-panel p-4 flex flex-col ${viewer ? 'max-lg:hidden' : ''}`} aria-label="Thư mục và tập tin">
            <DataBrowser
              canManageActive={canManage} dataBusyPath={data.dataBusyPath} dataCrumbs={data.dataCrumbs} dataFiles={data.dataFiles}
              dataFilesError={data.dataFilesError} dataFilesLoading={data.dataFilesLoading} dataFilter={data.dataFilter}
              dataFolders={data.dataFolders} dataSubdir={data.dataSubdir} deleteOneDataFile={data.deleteOneDataFile}
              metadataEnabled={data.metadataEnabled} metaResults={data.metaResults} metaSearching={data.metaSearching}
              runMetaSearch={data.runMetaSearch} clearMetaSearch={data.clearMetaSearch} openMetaResult={data.openMetaResult}
              openDataFile={data.openDataFile} openDataFolder={data.openDataFolder} ragListError={data.ragListError}
              ragOnlyFiles={data.ragOnlyFiles} removeRagChunks={data.removeRagChunks} runFolderSync={data.runFolderSync}
              setDataFilter={data.setDataFilter} syncOneDataFile={data.syncOneDataFile} syncRunning={data.syncRunning} viewer={viewer}
              visibleDataFiles={data.visibleDataFiles} visibleDataFolders={data.visibleDataFolders} visibleRagOnly={data.visibleRagOnly} />
          </section>

          <section ref={viewerRef} className={`min-w-0 min-h-0 scroll-mt-4 lg:overflow-y-auto custom-scrollbar ${viewer ? '' : 'max-lg:hidden'}`} aria-label="Nội dung tập tin">
            {viewer && active ? (
              <FileViewer
                activeDomain={activeDomain} canManageActive={canManage} closeViewer={data.closeViewer} dataBusyPath={data.dataBusyPath}
                deleteOneDataFile={data.deleteOneDataFile} downloadDataFile={data.downloadDataFile} metadataEnabled={data.metadataEnabled}
                onMetadataChanged={() => data.refreshDataFiles()} selectedColDetails={active}
                syncOneDataFile={data.syncOneDataFile} viewer={viewer} />
            ) : (
              <div className="h-full min-h-[16rem] border border-line rounded-2xl bg-panel flex flex-col items-center justify-center gap-2 text-fg-subtle p-6 text-center">
                <FolderOpen size={28} />
                <p className="text-xs">Chọn một tập tin để xem nội dung, Metadata, tải về hoặc RAG vào Kho Tri thức.</p>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
