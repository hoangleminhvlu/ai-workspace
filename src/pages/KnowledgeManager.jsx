/**
 * TARA AI Workspace - Main iThunder AI OS Entry Point (V6.11.01)
 * Tập tin tạo lập môi trường AI Workspace cho người dùng.
 */

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  FolderGit, Database, FileText, HardDrive, RefreshCw, Trash2,
  ArrowLeft, Search, CheckCircle, AlertCircle, FolderKanban, Pencil, Save, X
} from 'lucide-react';
import iThunderAPI, { getStoragePermission } from '../services/api';
import useLatestCallback from '../hooks/useLatestCallback';
import CloudLinksPanel from './knowledge/CloudLinksPanel';
import { inputCls } from './identity/shared';

// Thông tin người dùng của phiên hiện tại (do App.jsx lưu khi đăng nhập); vai trò chỉ dùng để hiển thị,
// quyền thật do Backend kiểm tra qua JWT
const readSessionUser = () => {
  try {
    return JSON.parse(localStorage.getItem("tara_user") || "null") || {};
  } catch {
    return {};
  }
};

export default function KnowledgeManager() {
  const navigate = useNavigate();
  const [collections, setCollections] = useState([]);
  const [activeCollection, setActiveCollection] = useState(null);
  const [files, setFiles] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [actionMessage, setActionMessage] = useState({ type: '', text: '' });

  // Đổi tên gọi / mô tả kho cấp Tổ chức: chỉ Quản trị viên (Backend trả store_info_editable và kiểm tra lại khi lưu)
  const [canEditInfo, setCanEditInfo] = useState(false);
  const [infoDraft, setInfoDraft] = useState(null);          // { display_name, description } khi đang sửa
  const [savingInfo, setSavingInfo] = useState(false);
  const [serverNode, setServerNode] = useState('');           // LOCATION của AI Platform (/api/org/info)

  const sessionUser = readSessionUser();
  const canManage = getStoragePermission(activeCollection, sessionUser.userRole) === 'manage';

  // Nạp danh mục kho một lần khi mở trang (loadOnMount ổn định nhờ useLatestCallback)
  const loadOnMount = useLatestCallback(() => {
    fetchCollections();
    iThunderAPI.getCurrentUser().then(me => setCanEditInfo(me?.store_info_editable === true)).catch(() => {});
    iThunderAPI.getOrgInfo().then(org => setServerNode(org?.status === 'SUCCESS' ? org.location || '' : '')).catch(() => {});
  });
  useEffect(() => { loadOnMount(); }, [loadOnMount]);
  // Kết nối đám mây vừa đồng bộ xong: làm mới số tệp, số đoạn của Kho đang chọn
  const refreshAfterCloudSync = useLatestCallback(() => { if (activeCollection) fetchCollections(activeCollection.storage_key); });

  const fetchCollections = async (keepStorageKey = null) => {
    setLoading(true);
    try {
      const data = await iThunderAPI.getCollections();
      if (!Array.isArray(data)) {
        showMsg('error', data?.detail || 'Không thể nạp danh mục phân vùng kho tri thức.');
        return;
      }
      setCollections(data);
      // Giữ nguyên kho đang chọn sau khi đồng bộ, mặc định chọn kho đầu tiên
      const nextActive = data.find(c => c.storage_key === keepStorageKey) || data[0];
      if (nextActive) {
        setActiveCollection(nextActive);
        fetchFiles(nextActive.collection_name);
      }
    } catch {
      showMsg('error', 'Không thể nạp danh mục phân vùng kho tri thức.');
    } finally { setLoading(false); }
  };

  const fetchFiles = async (collectionName) => {
    try {
      const fileData = await iThunderAPI.getCollectionFiles(collectionName);
      if (Array.isArray(fileData)) {
        setFiles(fileData);
      } else {
        setFiles([]);
        showMsg('error', fileData?.detail || 'Lỗi truy quét danh sách tệp tin trong phân vùng.');
      }
    } catch {
      showMsg('error', 'Lỗi truy quét danh sách tệp tin trong phân vùng.');
    }
  };

  const handleSaveInfo = async (e) => {
    e.preventDefault();
    if (!activeCollection || !infoDraft || savingInfo) return;
    const name = infoDraft.display_name.trim();
    if (!name) { showMsg('error', 'Tên gọi của Kho không được để trống.'); return; }
    setSavingInfo(true);
    try {
      const res = await iThunderAPI.updateStoreInfo(activeCollection.storage_key, name, infoDraft.description.trim());
      if (res.status === "SUCCESS") {
        showMsg('success', res.detail);
        setInfoDraft(null);
        await fetchCollections(activeCollection.storage_key);
      } else { showMsg('error', res.detail || 'Không cập nhật được tên gọi / mô tả của Kho.'); }
    } catch { showMsg('error', 'Lỗi kết nối AI Gateway khi cập nhật tên gọi / mô tả của Kho.'); }
    finally { setSavingInfo(false); }
  };

  const handleCollectionChange = (col) => {
    setInfoDraft(null);
    setActiveCollection(col);
    fetchFiles(col.collection_name);
  };

  const handleSync = async () => {
    if (!activeCollection || !canManage) return;
    setLoading(true);
    showMsg('info', `Đang quét thư mục máy chủ cho kho: ${activeCollection.display_name}...`);
    try {
      // storage_key (Public, Admin, Finance, ...) chính là khóa kho Backend yêu cầu
      const res = await iThunderAPI.syncDirectory(activeCollection.storage_key);
      if (res.status === "SUCCESS") {
        showMsg('success', res.detail);
        fetchCollections(activeCollection.storage_key);
      } else { showMsg('error', res.detail); }
    } catch { showMsg('error', 'Lỗi kết nối API Gateway để đồng bộ RAG.'); }
    finally { setLoading(false); }
  };

  const handleDeleteFile = async (fileName) => {
    if (!canManage) return;
    if (!window.confirm(`Xóa vĩnh viễn tệp \`${fileName}\` khỏi PGVector?`)) return;
    try {
      const res = await iThunderAPI.deleteFile(activeCollection.collection_name, fileName);
      if (res.status === "SUCCESS") {
        // Thông điệp Backend có thể kèm lưu ý tệp đồng bộ từ thư mục sẽ được nạp lại ở lần đồng bộ sau
        showMsg('success', res.detail || `Đã giải phóng ${res.purged_chunks} đoạn tri thức của file \`${fileName}\`.`);
        fetchFiles(activeCollection.collection_name);
      } else {
        showMsg('error', res.detail || 'Thao tác gỡ bỏ tệp tin thất bại.');
      }
    } catch { showMsg('error', 'Thao tác gỡ bỏ tệp tin thất bại.'); }
  };

  const showMsg = (type, text) => {
    setActionMessage({ type, text });
    setTimeout(() => setActionMessage({ type: '', text: '' }), 5000);
  };

  const filteredFiles = files.filter(f => f.file_name.toLowerCase().includes(searchQuery.toLowerCase()));

  return (
    <div className="w-screen h-app flex flex-col bg-app text-fg font-sans antialiased overflow-hidden pb-safe px-safe">
      <header className="h-header border-b border-line bg-panel px-3 sm:px-6 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={() => navigate('/')} aria-label="Về AI Workspace" className="p-2.5 -ml-1 sm:p-1.5 sm:ml-0 rounded-lg hover:bg-hover text-fg-muted hover:text-fg-strong transition-all">
            <ArrowLeft size={16} />
          </button>
          <span className="text-base font-semibold text-fg-strong sm:text-sm sm:font-bold sm:uppercase sm:tracking-wider sm:text-fg truncate">Quản trị Phân vùng Kho Tri thức</span>
        </div>
        {/* Máy chủ AI Platform của Tổ chức (LOCATION trong .env, đọc qua /api/org/info): không viết cứng tên máy */}
        {serverNode && (
          <div className="hidden sm:block text-xs font-mono bg-elevated text-fg-muted px-3 py-1 rounded-md border border-line truncate max-w-[16rem]"
            title={`Máy chủ AI Platform: ${serverNode}`}>Node: {serverNode}</div>
        )}
      </header>

      <div className="flex-1 flex overflow-hidden">
        <aside className="max-sm:hidden w-64 bg-panel border-r border-line p-4 flex flex-col gap-2 overflow-y-auto">
          <span className="text-[10px] font-bold text-fg-subtle uppercase tracking-wider mb-1">CÁC PHÂN VÙNG HỆ THỐNG</span>

          {/* CRITICAL FIX: Thêm toán tử điều kiện an toàn Array.isArray() trước khi .map */}
          {Array.isArray(collections) && collections.map((col, i) => {
            const Icon = col.scope === 'cloud' ? FolderKanban : Database;
            return (
              <React.Fragment key={col.storage_key}>
                {col.scope === 'cloud' && collections[i - 1]?.scope !== 'cloud' && (
                  <span className="text-[10px] font-bold text-fg-subtle uppercase tracking-wider mt-3 mb-1">PHÂN VÙNG DỰ ÁN / THỰC TẬP / HỘI ĐỒNG</span>
                )}
                <button
                  onClick={() => handleCollectionChange(col)}
                  title={col.description ? `${col.storage_key} · ${col.description}` : col.storage_key}
                  className={`w-full text-left px-3 py-3 rounded-xl border text-xs font-medium transition-all flex items-center justify-between ${activeCollection?.storage_key === col.storage_key ? 'bg-blue-600/15 border-blue-500/50 text-fg-strong shadow-md' : 'bg-transparent border-transparent text-fg-muted hover:bg-hover'}`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <Icon size={14} className={`shrink-0 ${activeCollection?.storage_key === col.storage_key ? 'text-blue-600 dark:text-blue-400' : 'text-fg-subtle'}`} />
                    <span className="truncate">{col.display_name}</span>
                  </div>
                  <span className="text-[10px] bg-elevated px-1.5 py-0.5 rounded font-mono text-fg-subtle shrink-0">{col.file_count} tệp</span>
                </button>
              </React.Fragment>
            );
          })}

        </aside>

        <main className="flex-1 min-w-0 bg-app p-4 sm:p-6 flex flex-col gap-4 overflow-y-auto">
          {/* Điện thoại: thanh bên danh sách phân vùng bị ẩn, chọn phân vùng qua ô chọn này */}
          {Array.isArray(collections) && collections.length > 0 && (
            <select aria-label="Chọn phân vùng kho tri thức" value={activeCollection?.storage_key || ''}
              onChange={e => { const col = collections.find(c => c.storage_key === e.target.value); if (col) handleCollectionChange(col); }}
              className={`sm:hidden ${inputCls}`}>
              {collections.map(col => <option key={col.storage_key} value={col.storage_key}>{col.display_name} ({col.file_count} tệp)</option>)}
            </select>
          )}
          {activeCollection && (
            <div className="w-full bg-panel border border-line rounded-2xl p-4 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 shadow-sm">
              <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                <h2 className="text-[15px] sm:text-sm font-bold text-fg-strong flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                  <FolderGit size={15} className="shrink-0 text-blue-600 dark:text-blue-400" />
                  <span className="truncate min-w-0">Phân vùng: {activeCollection.display_name}</span>
                  {canEditInfo && activeCollection.scope !== 'cloud' && !infoDraft && (
                    <button type="button" title="Đổi tên gọi / mô tả của Kho (lưu trên OpenLDAP của Tổ chức)"
                      onClick={() => setInfoDraft({ display_name: activeCollection.display_name || '', description: activeCollection.description || '' })}
                      className="shrink-0 ml-1 px-3 py-2 sm:px-2 sm:py-1 rounded-lg text-[13px] sm:text-[11px] font-semibold border border-line bg-elevated text-fg-muted hover:text-fg-strong hover:bg-hover flex items-center gap-1 transition-all">
                      <Pencil size={14} className="sm:w-[11px] sm:h-[11px]" /> Đổi tên / mô tả
                    </button>
                  )}
                </h2>
                {infoDraft ? (
                  <form onSubmit={handleSaveInfo} className="my-1.5 flex flex-col gap-2 max-w-xl">
                    <label className="flex flex-col gap-1 text-[13px] sm:text-[11px] text-fg-muted">
                      Tên gọi của Kho Dữ liệu / Kho Tri thức
                      <input type="text" autoFocus required maxLength={60} value={infoDraft.display_name}
                        onChange={e => setInfoDraft(d => ({ ...d, display_name: e.target.value }))}
                        className="bg-elevated border border-line text-base sm:text-xs rounded-lg px-3 py-2.5 sm:py-2 text-fg focus:outline-none focus:ring-2 focus:ring-blue-500/40" />
                    </label>
                    <label className="flex flex-col gap-1 text-[13px] sm:text-[11px] text-fg-muted">
                      Mô tả (hiển thị trong AI Chat/Work và giúp Trợ lý AI hiểu phạm vi của Kho)
                      <textarea rows={2} maxLength={255} value={infoDraft.description}
                        onChange={e => setInfoDraft(d => ({ ...d, description: e.target.value }))}
                        className="bg-elevated border border-line text-base sm:text-xs rounded-lg px-3 py-2 text-fg resize-y focus:outline-none focus:ring-2 focus:ring-blue-500/40" />
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="submit" disabled={savingInfo}
                        className="px-4 py-2.5 sm:px-3 sm:py-1.5 rounded-lg text-[14px] sm:text-[11px] font-bold bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-1 disabled:opacity-50">
                        <Save size={14} className="sm:w-[11px] sm:h-[11px]" /> {savingInfo ? 'Đang lưu...' : 'Lưu'}
                      </button>
                      <button type="button" onClick={() => setInfoDraft(null)} disabled={savingInfo}
                        className="px-4 py-2.5 sm:px-3 sm:py-1.5 rounded-lg text-[14px] sm:text-[11px] font-semibold border border-line bg-elevated text-fg-muted hover:bg-hover flex items-center gap-1">
                        <X size={14} className="sm:w-[11px] sm:h-[11px]" /> Hủy
                      </button>
                      <span className="text-[12px] sm:text-[10px] text-fg-subtle">Khóa kho <code className="font-mono">{activeCollection.storage_key}</code>, dữ liệu và quyền truy cập không đổi.</span>
                    </div>
                  </form>
                ) : (
                  <span className="text-[13px] sm:text-[12px] text-fg-muted break-words">
                    {activeCollection.description || (canEditInfo && activeCollection.scope !== 'cloud' ? 'Chưa có mô tả.' : '')}
                  </span>
                )}
                {canEditInfo && activeCollection.scope === 'cloud' && (
                  <span className="text-[12px] sm:text-[11px] text-fg-subtle">Tên và mô tả của phân vùng: sửa tại Quản trị Định danh › Phân vùng.</span>
                )}
                <span className="text-[12px] sm:text-[11px] text-fg-subtle truncate">Mã Table: <code className="text-amber-600 dark:text-amber-500 font-mono text-[10px] bg-elevated px-1 py-0.5 rounded ml-1">{activeCollection.collection_name}</code></span>
                <span className={`text-[12px] sm:text-[11px] font-semibold ${canManage ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                  Quyền của bạn: {canManage ? 'Quản trị (xem, tải dữ liệu, đồng bộ RAG)' : 'Chỉ khai thác'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs font-mono border-t sm:border-t-0 sm:border-l border-line pt-3 sm:pt-0 sm:pl-6 shrink-0">
                <div className="flex flex-col sm:items-end"><span className="text-fg-subtle sm:uppercase text-[11px] sm:text-[9px] font-bold">Tổng đoạn</span><b className="text-emerald-600 dark:text-emerald-400 text-sm mt-0.5">{activeCollection.chunk_count} chunks</b></div>
                <div className="flex flex-col sm:items-end"><span className="text-fg-subtle sm:uppercase text-[11px] sm:text-[9px] font-bold">Dung lượng</span><b className="text-cyan-600 dark:text-cyan-400 text-sm mt-0.5">{activeCollection.storage_size}</b></div>
                <button
                  onClick={handleSync}
                  disabled={loading || !canManage}
                  title={canManage ? "Đồng bộ thư mục Kho Dữ liệu vào Kho tri thức" : "Vai trò của bạn không có quyền quản trị kho này"}
                  className="max-sm:ml-auto sm:ml-2 bg-elevated border border-line hover:bg-hover text-fg text-[14px] sm:text-xs font-bold px-4 py-2.5 sm:px-3 sm:py-2 rounded-xl flex items-center gap-1.5 transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <RefreshCw size={12} className={`text-blue-600 dark:text-blue-400 ${loading ? 'animate-spin' : ''}`} /> <span>Đồng bộ hóa</span>
                </button>
              </div>
            </div>
          )}

          {activeCollection && canManage && (
            <CloudLinksPanel key={activeCollection.storage_key} storage={activeCollection.storage_key}
              storeName={activeCollection.display_name} onSynced={refreshAfterCloudSync} />
          )}

          {actionMessage.text && (
            <div className={`p-3 rounded-xl border text-[14px] sm:text-xs flex items-center gap-2 ${actionMessage.type === 'error' ? 'bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-900/40 text-red-600 dark:text-red-400' : 'bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900/40 text-blue-600 dark:text-blue-400'}`}>
              <AlertCircle size={14} className="shrink-0" /> <span className="break-words min-w-0">{actionMessage.text}</span>
            </div>
          )}

          <div className="flex-1 bg-panel border border-line rounded-2xl p-3 sm:p-4 flex flex-col gap-4 shadow-inner">
            <div className="relative sm:max-w-sm">
              <Search size={13} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
              <input type="text" placeholder="Tìm kiếm tài liệu số hóa..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full bg-elevated border border-line text-base sm:text-xs rounded-xl pl-9 pr-4 py-2.5 text-fg focus:outline-none" />
            </div>

            {/* Điện thoại: thẻ thay cho bảng */}
            <ul className="sm:hidden flex flex-col gap-2">
              {filteredFiles.length === 0 ? (
                <li className="py-10 text-center text-[14px] text-fg-subtle italic">Không tìm thấy tài liệu số hóa nào.</li>
              ) : (
                filteredFiles.map((file, idx) => (
                  <li key={idx} className="border border-line rounded-xl bg-elevated/40 pl-3 pr-1 py-2 flex items-center gap-2">
                    <FileText size={16} className="text-fg-muted shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-mono text-fg break-all">{file.file_name}</div>
                      <div className="text-[12px] font-mono text-fg-subtle mt-0.5">
                        #{idx + 1} · <span className="text-emerald-600 dark:text-emerald-400">{file.chunk_count} chunks</span> · <span className="text-cyan-600 dark:text-cyan-400">{file.file_size}</span>
                      </div>
                    </div>
                    {canManage ? (
                      <button onClick={() => handleDeleteFile(file.file_name)} aria-label="Xóa tệp khỏi Kho tri thức" className="shrink-0 p-2.5 rounded-lg text-fg-subtle hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/20 transition-all"><Trash2 size={18} /></button>
                    ) : (<span className="shrink-0 pr-2 text-[12px] text-fg-subtle">Chỉ xem</span>)}
                  </li>
                ))
              )}
            </ul>

            <div className="hidden sm:block flex-1 overflow-x-auto custom-scrollbar">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-line text-fg-muted font-semibold bg-elevated">
                    <th className="py-3 px-4 font-medium w-12 text-center">STT</th>
                    <th className="py-3 px-4 font-medium">Tên tệp tài liệu tri thức</th>
                    <th className="py-3 px-4 font-medium w-36 text-center">Số phân đoạn</th>
                    <th className="py-3 px-4 font-medium w-40 text-center">Dung lượng vật lý</th>
                    <th className="py-3 px-4 font-medium w-24 text-center">Hành động</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFiles.length === 0 ? (
                    <tr><td colSpan={5} className="py-12 text-center text-fg-subtle italic">Không tìm thấy tài liệu số hóa nào.</td></tr>
                  ) : (
                    filteredFiles.map((file, idx) => (
                      <tr key={idx} className="border-b border-line hover:bg-hover transition-all font-medium">
                        <td className="py-3.5 px-4 font-mono text-fg-subtle text-center">{idx + 1}</td>
                        <td className="py-3.5 px-4 text-fg flex items-center gap-2 truncate max-w-md"><FileText size={13} className="text-fg-muted shrink-0" /><span className="truncate font-mono">{file.file_name}</span></td>
                        <td className="py-3.5 px-4 text-center font-mono text-emerald-600 dark:text-emerald-400">{file.chunk_count} chunks</td>
                        <td className="py-3.5 px-4 text-center font-mono text-cyan-600 dark:text-cyan-400">{file.file_size}</td>
                        <td className="py-3.5 px-4 text-center">{canManage ? (<button onClick={() => handleDeleteFile(file.file_name)} title="Xóa tệp khỏi Kho tri thức" className="p-1.5 rounded-lg text-fg-subtle hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/20 transition-all"><Trash2 size={13} /></button>) : (<span className="text-[10px] text-fg-subtle">Chỉ xem</span>)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

