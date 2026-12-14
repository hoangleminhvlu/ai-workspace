// Thanh bên phải của AI Workspace: TẠM ẨN (SHOW_RIGHT_SIDEBAR = false), để dành hiển thị thông tin khác sau này.
// Nội dung trước đây (thông số phân vùng, Kho Dữ liệu, đồng bộ Kho Tri thức) đã chuyển sang trang Kho Dữ liệu (/data).
// Bật lại: đặt SHOW_RIGHT_SIDEBAR = true và truyền nội dung qua children; App.jsx đã giữ sẵn nút thu hẹp và lớp phủ trên điện thoại.
export const SHOW_RIGHT_SIDEBAR = false;

export default function RightSidebar({ isRightSidebarOpen, children = null }) {
  return (
    <aside className={`h-app bg-panel border-l border-line flex flex-col p-4 gap-4 overflow-y-auto transition-all duration-300 shrink-0 max-md:fixed max-md:top-(--safe-top) max-md:right-0 max-md:z-40 ${isRightSidebarOpen ? 'w-72 opacity-100' : 'w-0 p-0 overflow-hidden opacity-0 pointer-events-none'}`}>
      {children}
    </aside>
  );
}
