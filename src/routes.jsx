/**
 * TARA AI Platform - Main Entry Point (V6.09.11)
 * Tập tin điều phối môi trường Desktop App độc lập cho máy trạm.
 */

import React, { Suspense, useEffect, useState } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import App from './App'; // Component giao diện chính chứa Workspace/Login tích hợp của bạn
import KnowledgeManager from './pages/KnowledgeManager'; // Trang phụ quản trị nâng cao chuyên sâu
import AnalyticsDashboard from './pages/AnalyticsDashboard'; // Trang phụ thống kê tải GPU/Hạ tầng
import IdentityManager from './pages/IdentityManager'; // Trang phụ Quản trị Định danh (OpenLDAP)
import McpManager from './pages/McpManager'; // Trang phụ Tích hợp MCP (MCP Server /api/mcp và MCP Server bên ngoài)
import AgentManager from './pages/AgentManager'; // Trang phụ Trợ lý AI lập trình (khóa Trợ lý AI, /api/agent)
import CommManager from './pages/CommManager'; // Trang phụ Trao đổi trực tuyến (Text Chat người dùng/nhóm/Trợ lý AI)
import ArchiveManager from './pages/comm/ArchiveManager'; // Lưu trữ nhóm đã kết thúc (Quản trị viên, chỉ đọc)
import HistoryManager from './pages/HistoryManager'; // Trang phụ Lịch sử Làm việc (phiên hội thoại trên các Kho Tri thức)
import DataStoreManager from './pages/DataStoreManager'; // Trang phụ Kho Dữ liệu (thư mục, tập tin, Metadata, RAG của một Kho)
import { loadEduInfo } from './pages/edu/useEduInfo'; // Bản Giáo dục có bật trên AI Platform đang kết nối không
// Bản Giáo dục: tải riêng (chunk khác) khi mở /edu, người dùng Tổ chức không bật EDU không tải mã này
const EduManager = React.lazy(() => import('./pages/EduManager')); // Lớp Học phần, Thời khóa biểu, đăng ký, xếp lớp, quản trị đào tạo
const EduClassPage = React.lazy(() => import('./pages/edu/ClassPage')); // Một Lớp HP – Bài tập, chấm AI, Bảng điểm
import CommProvider from './comm/CommProvider'; // Kết nối /ws/comm dùng chung: cuộc gọi đến đổ chuông ở mọi trang
import CompactTabBar from './mobile/CompactTabBar'; // Giao diện gọn (điện thoại): thanh tab dưới cùng
import StepUpHost from './auth/StepUpHost';   // hộp thoại nhập lại PassCode dùng chung (HTTP 428)
import DgxRail from './dgx/DgxRail';
import AdminHome from './dgx/AdminHome';
import { isAdminSession } from './dgx/adminConsole';
import { DGX } from './dgx/edition';
import DesktopOnlyRoute from './mobile/DesktopOnly'; // Trang quản trị: thẻ "dùng trên máy tính" trong giao diện gọn

// --- RÀO CHẮN BẢO MẬT PHÂN QUYỀN (ROUTER GUARD) ---
const ProtectedRoute = ({ children }) => {
  const token = localStorage.getItem("tara_token");

  // Nếu chưa quét FaceID hoặc chưa đăng nhập, cưỡng bức nhảy về màn hình gốc
  if (!token || token === "None") {
    return <Navigate to="/" replace />;
  }
  return children;
};

// Giám sát Hệ thống chỉ dành cho vai trò admin (Backend vẫn kiểm tra SYSTEM_MONITOR_ROLES ở từng API)
// Giám sát Hệ thống: admin và manager (Quản trị Đơn vị); tab AI On-Clouds chỉ admin
const MonitorRoute = ({ children }) => {
  let role = '';
  try { role = JSON.parse(localStorage.getItem("tara_user") || "null")?.userRole || ''; } catch { /* phiên hỏng */ }
  return ['admin', 'manager'].includes(role) ? <ProtectedRoute>{children}</ProtectedRoute> : <Navigate to="/" replace />;
};

// Trang Quản trị AI Platform (bản DGX Spark): đọc vai trò mỗi lần mở trang, không phải lúc dựng danh sách trang (khi đó chưa đăng nhập)
const AdminRoute = ({ children }) => (isAdminSession() ? <ProtectedRoute>{children}</ProtectedRoute> : <Navigate to="/" replace />);

// Bản Giáo dục: chỉ mở khi AI Platform của Tổ chức bật EDITION=edu (GET /api/edu/info); không bật => về trang chủ.
// Quyền chi tiết (xem danh mục, quản trị) vẫn do AI Platform kiểm tra ở từng API /api/edu/*.
const EduLoading = () => <div className="h-app flex items-center justify-center text-xs text-fg-subtle">Đang tải...</div>;

const EduRoute = ({ children }) => {
  const [info, setInfo] = useState(undefined);   // undefined: đang hỏi AI Platform
  useEffect(() => {
    let alive = true;
    loadEduInfo().then(res => { if (alive) setInfo(res); });
    return () => { alive = false; };
  }, []);
  if (info === undefined) return <ProtectedRoute><EduLoading /></ProtectedRoute>;
  if (!info?.enabled) return <Navigate to="/" replace />;
  return <ProtectedRoute><Suspense fallback={<EduLoading />}>{children}</Suspense></ProtectedRoute>;
};

export default function AppRoutes() {
  return (
    <CommProvider>
    <Routes>
      {/* 1. Trang chủ tích hợp (Chứa các state chuyển đổi LOGIN -> FACEID -> WORKSPACE) */}
      <Route path="/" element={<App />} />

      {/* 2. Trang phụ Quản trị Kho Tri thức chuyên sâu phong cách NotebookLM */}
      <Route 
        path="/knowledge" 
        element={
          <ProtectedRoute>
            <DesktopOnlyRoute><KnowledgeManager /></DesktopOnlyRoute>
          </ProtectedRoute>
        } 
      />

      {/* 3. Trang phụ Giám sát tài nguyên máy chủ AI (GPU, Chunks, Octet Size) */}
      <Route 
        path="/analytics" 
        element={
          <MonitorRoute>
            <DesktopOnlyRoute><AnalyticsDashboard /></DesktopOnlyRoute>
          </MonitorRoute>
        } 
      />

      {/* 4. Trang phụ Quản trị Định danh: người dùng, vai trò, nhóm (quản trị viên) và hồ sơ cá nhân (mọi thành viên) */}
      <Route
        path="/identity"
        element={
          <ProtectedRoute>
            <IdentityManager />
          </ProtectedRoute>
        }
      />

      {/* 5. Trang phụ Tích hợp MCP: kết nối Claude Desktop/Claude Code (mọi thành viên), MCP Server bên ngoài (quản trị viên) */}
      <Route
        path="/mcp"
        element={
          <ProtectedRoute>
            <DesktopOnlyRoute><McpManager /></DesktopOnlyRoute>
          </ProtectedRoute>
        }
      />

      {/* 5b. Trang phụ Trợ lý AI lập trình: khóa Trợ lý AI, hạn mức, cấu hình mẫu (mọi thành viên), khóa của Tổ chức (quản trị viên) */}
      <Route
        path="/agents"
        element={
          <ProtectedRoute>
            <DesktopOnlyRoute><AgentManager /></DesktopOnlyRoute>
          </ProtectedRoute>
        }
      />

      {/* 6. Trang phụ Trao đổi trực tuyến: nhắn tin người dùng ↔ người dùng / nhóm / Trợ lý AI (dữ liệu lưu ở Backend) */}
      <Route
        path="/comm"
        element={
          <ProtectedRoute>
            <CommManager />
          </ProtectedRoute>
        }
      />

      {/* 6b. Lưu trữ nhóm đã kết thúc: chỉ Quản trị viên Tổ chức, chỉ đọc (AI Platform kiểm tra quyền, trả 403 cho vai trò khác) */}
      <Route
        path="/comm/archive"
        element={
          <ProtectedRoute>
            <DesktopOnlyRoute><ArchiveManager /></DesktopOnlyRoute>
          </ProtectedRoute>
        }
      />

      {/* 7. Trang phụ Lịch sử Làm việc: xem lại, tiếp tục hoặc xóa phiên hội thoại của chính người dùng */}
      <Route
        path="/history"
        element={
          <ProtectedRoute>
            <HistoryManager />
          </ProtectedRoute>
        }
      />

      {/* 7b. Trang phụ Kho Dữ liệu: thư mục, tập tin, Metadata, RAG của Kho Tri thức (trước đây ở thanh bên phải) */}
      <Route
        path="/data"
        element={
          <ProtectedRoute>
            <DataStoreManager />
          </ProtectedRoute>
        }
      />

      {/* 8. Bản Giáo dục (EDITION=edu): lớp của tôi, Thời khóa biểu, đăng ký học phần, quản lý lớp, quản trị đào tạo */}
      <Route
        path="/edu"
        element={
          <EduRoute>
            <EduManager />
          </EduRoute>
        }
      />
      <Route
        path="/edu/class/:code"
        element={
          <EduRoute>
            <EduClassPage />
          </EduRoute>
        }
      />

      {/* 9. Bản DGX Spark: trang Quản trị AI Platform của Quản trị viên (AI Platform vẫn kiểm tra quyền ở từng API) */}
      {DGX && <Route path="/admin" element={<AdminRoute><AdminHome /></AdminRoute>} />}

      {/* Rẽ nhánh dự phòng: Mọi đường dẫn không hợp lệ đều chuyển hướng về trang chủ */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    <CompactTabBar />
    {DGX && <DgxRail />}
    <StepUpHost />
    </CommProvider>
  );
}
