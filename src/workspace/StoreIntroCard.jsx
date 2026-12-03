// Thẻ trạng thái Kho Tri thức đang làm việc ở đầu khung AI Chat/Work.
// Tách từ App.jsx: trạng thái và xử lý vẫn nằm ở App, thành phần này chỉ hiển thị và gọi lại qua props.
import {
  Database
} from 'lucide-react';
import { storeScopeLabel, storeDescription, storeIconOf } from './constants';

export default function StoreIntroCard({ activeCollection, canManageActive, focusStorePicker, hasMessages, storeList, workspaceOrgName }) {
  const ActiveStoreIcon = storeIconOf(activeCollection);
  return (<>
    {/* Điện thoại: tên Kho đã có trên thanh tiêu đề, ở đây chỉ còn một dòng gọn (mô tả, số tệp, quyền); ẩn khi đã có hội thoại */}
    {activeCollection && !hasMessages && (
      <div className="sm:hidden w-full rounded-2xl bg-card border border-line px-4 py-3 flex flex-col gap-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <ActiveStoreIcon size={16} className="shrink-0 text-blue-600 dark:text-blue-400" />
          <span className="truncate text-[15px] font-semibold text-fg-strong">{activeCollection.display_name}</span>
          <span className="shrink-0 text-[13px] text-fg-subtle">· {storeScopeLabel(activeCollection)}</span>
        </div>
        {storeDescription(activeCollection) && (
          <p className="text-[14px] text-fg-muted leading-snug line-clamp-2">{storeDescription(activeCollection)}</p>
        )}
        <div className="flex items-center justify-between gap-2 text-[13px] text-fg-subtle">
          <span>{activeCollection.file_count} tệp · {canManageActive ? 'Quản trị' : 'Chỉ khai thác'}</span>
          {storeList.length > 1 && (
            <button type="button" onClick={focusStorePicker} className="-my-2 -mr-2 px-2 py-2 font-semibold text-blue-600 dark:text-blue-400">
              Đổi Kho ({storeList.length})
            </button>
          )}
        </div>
      </div>
    )}
    <div className="hidden sm:flex w-full bg-card border-line border rounded-xl p-4 shadow-sm flex-col gap-1">
      <div className="text-sm font-bold text-fg flex items-center gap-2">
        <Database size={15} className="text-blue-600 dark:text-blue-400" />
        <span>Hệ thống Quản lý Phân vùng Kho Tri thức tự động</span>
      </div>
      {activeCollection ? (<>
        <div className="text-[13px] text-fg-muted flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <span>Không gian làm việc của <b className="text-fg">{workspaceOrgName}</b> đã sẵn sàng với Kho Tri thức</span>
          <span className="inline-flex items-center gap-1 max-w-full px-2 py-0.5 rounded-md bg-blue-600/10 border border-blue-500/30 text-fg-strong font-semibold">
            <ActiveStoreIcon size={12} className="shrink-0 text-blue-600 dark:text-blue-400" />
            <span className="truncate">{activeCollection.display_name}</span>
          </span>
          <span className="text-fg-subtle">({storeScopeLabel(activeCollection)})</span>
        </div>
        {storeDescription(activeCollection) && (
          <span className="text-[13px] text-fg leading-relaxed break-words">{storeDescription(activeCollection)}</span>
        )}
        <div className="text-[11px] text-fg-subtle flex flex-wrap items-center gap-x-3 gap-y-1 mt-0.5">
          <span>{activeCollection.file_count} tệp · {activeCollection.chunk_count} đoạn tri thức</span>
          <span className={canManageActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
            Quyền của bạn: {canManageActive ? 'Quản trị' : 'Chỉ khai thác'}
          </span>
          {storeList.length > 1 && (
            <button type="button" onClick={focusStorePicker} className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
              Chọn Kho Tri thức khác ({storeList.length})
            </button>
          )}
        </div>
      </>) : (
        <span className="text-[13px] text-fg-muted">Không gian làm việc đã sẵn sàng...</span>
      )}
    </div>
  </>);
}
