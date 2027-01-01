/**
 * iThunder AI OS - React SPA Service Layer (api.js)
 * Managed by: AI-TECH Center - Vanlang University
 * Version 6.09.27
 */
import { channelFetch, channelUrl } from "./channelState";
import { DGX, LOCAL_GATEWAYS } from "../dgx/edition.js";

// ── AI Gateway mà AI Workspace kết nối ───────────────────────────────────────────────────────────────────────────
// 1. Web (https://<tên miền của Tổ chức>): AI Gateway là CHÍNH TÊN MIỀN đang mở AI Workspace — nginx của mỗi Tổ chức
//    chuyển /api và /ws về Backend của Tổ chức đó, nên một bản build dùng chung cho mọi Tổ chức.
// 2. Ứng dụng máy trạm (AI Workspace mở tại http://localhost trên máy Desktop, ứng dụng Desktop Tauri/Electron, Mobile
//    Capacitor): không có tên miền của Tổ chức, người dùng TỰ NHẬP địa chỉ AI Gateway do Quản trị viên cung cấp ngay trên
//    trang Đăng nhập — On-Premise (http, IP/tên máy nội bộ) hoặc On-Clouds (https qua Internet); không có danh sách sẵn.
//    (Bản DGX Spark: luôn là AI Platform trên chính máy này, src/dgx/edition.js.)
//    Địa chỉ chỉ được GHI NHỚ khi đăng nhập thành công (gatewayAPI.commit); trước đó là "AI Gateway ứng viên" trong bộ nhớ.
// 3. API_GATEWAY_URL trong window.TARA_CONFIG (index.html): cố định một AI Gateway, không cho chọn.
const GATEWAY_KEY = "tara_gateway";
const GATEWAY_HISTORY_KEY = "tara_gateways";   // danh sách AI Gateway của bản 6.12.8 trở về trước: chỉ còn để xóa
const PROBE_TIMEOUT_MS = 8000;
let candidateGateway = "";

const trimUrl = (url) => String(url || "").trim().replace(/\/+$/, "");
const readStorage = (key) => { try { return localStorage.getItem(key) || ""; } catch { return ""; } };
let localGateway = LOCAL_GATEWAYS[0];     // bản DGX Spark: địa chỉ của máy này đã phản hồi (resolveLocalGateway)
const fixedGateway = () => (DGX ? localGateway : trimUrl(window.TARA_CONFIG?.API_GATEWAY_URL));

// AI Workspace chạy như ứng dụng máy trạm (không do AI Gateway của Tổ chức phục vụ) => cần chọn AI Gateway
export const isClientApp = () => {
  if (fixedGateway()) return false;
  if (!/^https?:$/.test(window.location.protocol)) return true;   // tauri://, capacitor://, file://
  const host = window.location.hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");
};

// Trang do vỏ ứng dụng native phục vụ (Capacitor Android: http://localhost; Tauri Windows: http://tauri.localhost):
// địa chỉ đang mở chỉ chứa giao diện, không phải AI Gateway nên không dò /api trên đó. Có cổng (vd. localhost:5173 khi
// npm run win:dev) là Vite dev server, vẫn chuyển /api về Backend như trên trình duyệt.
const isNativeShell = () => !window.location.port
  && (window.location.hostname === "tauri.localhost" || Boolean(window.Capacitor?.isNativePlatform?.()));
// Loại máy trạm gửi kèm khi quét FaceID: 'desktop' (Tauri) | 'mobile' (Capacitor) | 'web' (trình duyệt, kể cả http://localhost).
// AI Platform đối chiếu với Origin: ứng dụng Desktop / Mobile có khóa thiết bị quét FaceID không kiểm tra người thật, Web luôn kiểm tra.
export const clientKind = () => {
  if (window.Capacitor?.isNativePlatform?.()) return "mobile";
  if (window.location.protocol === "tauri:" || window.location.hostname === "tauri.localhost") return "desktop";
  return "web";
};
// Chính địa chỉ đang mở có thể là AI Gateway (Web sau nginx, dev proxy của Vite)
const pageMayBeGateway = () => /^https?:$/.test(window.location.protocol) && !isNativeShell();

// Máy trong mạng nội bộ: loopback, IP riêng (RFC 1918, link-local, IPv6 ULA), tên máy một nhãn, .local/.lan/.internal...
const PRIVATE_HOST = /^(localhost|.+\.localhost|127(\.\d{1,3}){3}|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}|169\.254(\.\d{1,3}){2}|\[::1\]|\[f[cd][0-9a-f:]*\]|\[fe80:[0-9a-f:]*\]|[a-z0-9-]+|.+\.(local|lan|internal|intranet|corp|home\.arpa))$/i;
const LOOPBACK_HOST = /^(localhost|.+\.localhost|127(\.\d{1,3}){3}|\[::1\])$/i;
export const isPrivateHost = (host) => PRIVATE_HOST.test(String(host || ""));

// 'onpremise' (http/https trong mạng nội bộ) | 'onclouds' (https qua Internet)
export const gatewayKind = (url) => {
  try { return isPrivateHost(new URL(url).hostname) ? "onpremise" : "onclouds"; } catch { return ""; }
};

/**
 * Chuẩn hóa địa chỉ AI Gateway người dùng nhập: thiếu giao thức => http cho máy nội bộ, https cho Internet.
 * PassCode không được đi qua Internet dưới dạng http; trang https không gọi được http (Mixed Content) trừ localhost.
 * Trả { url } hoặc { error }.
 */
export const normalizeGatewayUrl = (input) => {
  let text = String(input || "").trim();
  if (!text) return { error: "Hãy nhập địa chỉ AI Gateway của Tổ chức." };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    const host = text.startsWith("[") ? text.slice(0, text.indexOf("]") + 1) : text.split(/[/:?#]/)[0];
    text = `${isPrivateHost(host) ? "http" : "https"}://${text}`;
  }
  let url;
  try { url = new URL(text); } catch { return { error: "Địa chỉ AI Gateway không hợp lệ." }; }
  if (!/^https?:$/.test(url.protocol)) return { error: "AI Gateway chỉ dùng http:// (mạng nội bộ) hoặc https://." };
  if (url.username || url.password) return { error: "Địa chỉ AI Gateway không được chứa tên đăng nhập hay mật khẩu." };
  if (url.protocol === "http:" && !isPrivateHost(url.hostname)) {
    return { error: "AI Gateway trên Internet (On-Clouds) phải dùng https:// để bảo vệ PassCode. http:// chỉ dùng cho AI Gateway trong mạng nội bộ (On-Premise)." };
  }
  if (url.protocol === "http:" && window.location.protocol === "https:" && !LOOPBACK_HOST.test(url.hostname)) {
    return { error: "Ứng dụng đang chạy trên https nên không gọi được AI Gateway http:// (Mixed Content). Hãy dùng https cho AI Gateway này." };
  }
  return { url: trimUrl(url.origin + url.pathname) };
};

// gateway: địa chỉ thật của AI Gateway (định danh, ghi nhớ, khóa thiết bị). httpUrl, wsUrl: địa chỉ để gọi, là 127.0.0.1 khi ứng dụng
// Windows đang dùng kết nối bảo mật qua Contact Point (channelState.js).
export const getGatewayConfig = () => {
  const config = window.TARA_CONFIG || {};
  const fixed = fixedGateway();
  let httpUrl = fixed;
  if (!httpUrl && isClientApp()) httpUrl = candidateGateway || readStorage(GATEWAY_KEY);
  if (!httpUrl && pageMayBeGateway()) httpUrl = window.location.origin;
  httpUrl = trimUrl(httpUrl);
  const gateway = httpUrl;
  httpUrl = (!fixed && channelUrl(gateway)) || gateway;
  const wsUrl = trimUrl((fixed && !DGX && config.WS_GATEWAY_URL) || httpUrl.replace(/^http/, "ws"));
  return { gateway, httpUrl, wsUrl };
};

const gatewayUrl = () => getGatewayConfig().httpUrl;

// fetch tới AI Gateway khi chưa cần step-up; tự lùi về HTTPS khi kết nối bảo mật vừa đứt (trừ thao tác quản trị ở chế độ Tăng cường)
export const gatewayFetch = (url, init) => channelFetch(url, init, (message) => handleUnauthorized(message), getGatewayConfig().gateway);

// Chọn / ghi nhớ AI Gateway của ứng dụng máy trạm (trang Đăng nhập)
export const gatewayAPI = {
  isClientApp,
  // Địa chỉ đang dùng; '' khi ứng dụng máy trạm chưa chọn AI Gateway
  current: () => getGatewayConfig().gateway,
  saved: () => readStorage(GATEWAY_KEY),
  // Chế độ truy cập do Tổ chức đặt: { mode: parallel | enhanced | closed }; null khi AI Platform chưa có API này
  getPolicy: async () => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/gateway/policy`, { headers: getAuthHeaders() });
      return response.ok ? await response.json() : null;
    } catch { return null; }
  },
  // Thứ tự tự dò khi chưa ghi nhớ: chỉ chính địa chỉ đang mở khi đó có thể là AI Gateway (dev proxy của Vite). Ứng dụng
  // Desktop / Mobile không có danh sách AI Gateway sẵn: người dùng tự nhập địa chỉ do Quản trị viên của Tổ chức cung cấp.
  discoveryOrder: () => (pageMayBeGateway() ? [window.location.origin] : []),
  // AI Gateway ứng viên trên trang Đăng nhập (chưa ghi nhớ)
  setCandidate: (url) => { candidateGateway = trimUrl(url); },
  // Đăng nhập thành công trọn vẹn (PassCode trong thời hạn PassTime, hoặc FaceID sau khi Tổ chức chấp nhận thiết bị): ghi
  // nhớ AI Gateway để lần sau mở ứng dụng vào thẳng. Chỉ nhớ MỘT địa chỉ; danh sách AI Gateway của bản 6.12.8 trở về trước bị xóa.
  commit: (url = getGatewayConfig().gateway) => {
    const value = trimUrl(url);
    if (!isClientApp() || !value) return;
    try {
      localStorage.setItem(GATEWAY_KEY, value);
      localStorage.removeItem(GATEWAY_HISTORY_KEY);
    } catch { /* trình duyệt chặn lưu trữ: lần sau nhập lại địa chỉ AI Gateway */ }
    candidateGateway = "";
  },
};

/**
 * Hàm phụ trợ đính kèm mã định danh JWT vào Header bảo mật
 */
const getAuthHeaders = () => {
  const token = localStorage.getItem("tara_token") || "";
  return {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${token}`
  };
};

/**
 * Phiên làm việc hết hạn / token không hợp lệ (HTTP 401): xóa phiên cục bộ và đưa người dùng về màn hình đăng nhập.
 * App.jsx lắng nghe sự kiện "tara:session-expired" để chuyển phân cảnh LOGIN mà không cần tải lại trang.
 */
// Đăng nhập / đăng xuất trong tab này: CommProvider (kết nối /ws/comm dùng chung, cuộc gọi) đọc lại mã truy cập
export const notifyAuthChanged = () => window.dispatchEvent(new Event("tara:auth"));

export const handleUnauthorized = (message = "Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại!") => {
  localStorage.removeItem("tara_token");
  localStorage.removeItem("tara_user");
  notifyAuthChanged();
  if (window.location.pathname !== "/") {
    try { sessionStorage.setItem("tara_logout_reason", message); } catch { /* bỏ qua */ }
    window.location.assign("/");
  } else {
    window.dispatchEvent(new CustomEvent("tara:session-expired", { detail: message }));
  }
};

/**
 * Chuẩn hóa thông điệp lỗi của FastAPI: `detail` có thể là chuỗi hoặc mảng lỗi kiểm tra dữ liệu (HTTP 422)
 */
export const describeError = (errData, httpStatus) => {
  const detail = errData?.detail ?? errData?.message;
  if (Array.isArray(detail)) return detail.map(d => d.msg || JSON.stringify(d)).join("; ");
  if (detail && typeof detail === "object") return detail.message || JSON.stringify(detail);  // vd. { code, message }
  return detail || `Lỗi phản hồi hệ thống (Mã ${httpStatus})`;
};

/**
 * Bóc tách phản hồi chung: 401 => hủy phiên; các lỗi HTTP khác => { status: "FAIL", detail } để giao diện hiển thị
 */
const parseResponse = async (response) => {
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    handleUnauthorized(describeError(data, 401));
    return { status: "FAIL", detail: describeError(data, 401), httpStatus: 401 };
  }
  if (!response.ok) {
    return { status: "FAIL", detail: describeError(data, response.status), httpStatus: response.status };
  }
  return data;
};

export const iThunderAPI = {

  // --- CHUẨN HÓA LẠI ĐỊNH DẠNG JSON BODY ĐỂ TRÁNH LỖI 422 ---
  getCode: async (email) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/auth/get-code`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json" // Chuyển đổi định dạng nhận dữ liệu JSON
        },
        body: JSON.stringify({ email: email }) // Đóng gói chuỗi JSON Object chuẩn
      });

      return await response.json();
    } catch (error) {
      console.error("[iThunder API] Thất bại trong tiến trình yêu cầu cấp lại PassCode:", error);
      return { status: "FAIL", message: "Không thể kết nối cổng Gateway xử lý Email." };
    }
  },

  // GỬI YÊU CẦU ĐĂNG KÝ THÀNH VIÊN MỚI (CHUẨN HÓA CẤU TRÚC JSON BODY) ---
  registerUser: async (email, fullName) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/auth/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json" // Chuyển sang JSON để triệt tiêu lỗi 422
        },
        body: JSON.stringify({
          email: email.trim(),
          name: fullName.trim() // Trường 'name' ánh xạ khớp chính xác với RegisterRequest Pydantic ở Backend
        })
      });

      if (!response.ok) {
        // Trích xuất thông tin chi tiết từ hệ thống phản hồi nếu có lỗi HTTP phát sinh
        const errData = await response.json().catch(() => ({}));
        return { status: "FAIL", message: describeError(errData, response.status) };
      }

      return await response.json();
    } catch (error) {
      console.error("[iThunder API] Lỗi gửi yêu cầu đăng ký tài khoản mới:", error);
      return { status: "FAIL", message: "Có lỗi kết nối Gateway đăng ký tài khoản mới." };
    }
  },

  // Mã trong Email thay cho liên kết kích hoạt / gia nhập (chế độ Đóng, features.email_code)
  confirmEmailCode: async (email, code) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/register/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code })
      });
      const data = await response.json().catch(() => ({}));
      return response.ok ? data : { status: "FAIL", message: describeError(data, response.status) };
    } catch (error) {
      console.error("[iThunder API] Lỗi xác nhận mã trong Email:", error);
      return { status: "FAIL", message: "Không kết nối được AI Gateway để xác nhận mã." };
    }
  },

  // Tài khoản hợp lệ (PassCode đúng) nhưng chưa thuộc Tổ chức: /api/auth/login trả JOIN_REQUIRED kèm join_token.
  // Người dùng đồng ý => Backend gửi liên kết xác nhận trở thành Khách (visitor) tới Email đăng ký của tài khoản.
  requestJoin: async (joinToken) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/auth/join-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ join_token: joinToken })
      });
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        return { status: "FAIL", message: describeError(errData, response.status) };
      }
      return await response.json();
    } catch (error) {
      console.error("[iThunder API] Lỗi gửi yêu cầu trở thành Khách của Tổ chức:", error);
      return { status: "FAIL", message: "Có lỗi kết nối Gateway khi gửi yêu cầu trở thành Khách." };
    }
  },

  // --- QUẢN LÝ PHIÊN LÀM VIỆC VÀ LỊCH SỬ CHAT ---
  // Định danh người dùng do Backend lấy từ JWT; không cần (và không nên) gửi user_id

  // Tổ chức sở hữu AI Gateway này (công khai, không cần đăng nhập): { org_id, org_name, org_url, location, ... }
  // Trang Đăng nhập dùng để người dùng biết đang vào AI Workspace của Tổ chức nào. Lỗi mạng => { status: "FAIL" }
  // Ứng dụng máy trạm dùng luôn API này để kiểm tra AI Gateway vừa nhập (url) trước khi cho nhập PassCode.
  getOrgInfo: async (url = gatewayUrl()) => {
    const base = trimUrl(url);
    if (!base) return { status: "FAIL", detail: "Chưa chọn AI Gateway." };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    try {
      const response = await gatewayFetch(`${base}/api/org/info`, { method: "GET", signal: controller.signal });
      const data = await response.json().catch(() => null);
      // Chế độ Đóng, tệp mời hết hạn, thiết bị bị thu hồi: đúng địa chỉ nhưng chưa vào được, lý do nằm trong câu trả lời
      if (response.status === 403 && /^CHANNEL_/.test(data?.code || "")) return { status: "FAIL", code: data.code, detail: data.message };
      if (!response.ok) return { status: "FAIL", detail: `Địa chỉ này chưa phải AI Gateway của iThunder AI OS (HTTP ${response.status}).` };
      if (data?.status !== "SUCCESS" || !data.org_id) return { status: "FAIL", detail: "Địa chỉ này chưa phải AI Gateway của iThunder AI OS." };
      return data;
    } catch (error) {
      console.warn("[iThunder API] Không đọc được thông tin Tổ chức của AI Gateway:", error);
      return {
        status: "FAIL",
        detail: error?.name === "AbortError"
          ? `AI Gateway không phản hồi sau ${PROBE_TIMEOUT_MS / 1000} giây.`
          : "Không kết nối được AI Gateway (sai địa chỉ, mất mạng, chứng chỉ https không hợp lệ, hoặc AI Gateway chưa cho phép ứng dụng máy trạm)."
      };
    } finally {
      clearTimeout(timer);
    }
  },

  // Thông tin phiên + chính sách theo vai trò do Backend khai báo trong config.py
  // (vd. chat_history_enabled, chat_history_roles, org_id, org_name) để giao diện không phải tự khai báo lại
  getCurrentUser: async () => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/auth/me`, {
        method: "GET",
        headers: getAuthHeaders()
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi truy vấn thông tin phiên làm việc:", error);
      throw error;
    }
  },

  // Lấy danh sách các luồng hội thoại cũ của user theo domain phân vùng
  getChatThreads: async (domain = "Personal") => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/chat/threads?domain=${encodeURIComponent(domain)}`, {
        method: "GET",
        headers: getAuthHeaders()
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi trích xuất danh sách luồng chat:", error);
      throw error;
    }
  },

  // Trang Lịch sử Làm việc: phiên hội thoại của chính người dùng trên mọi Kho Tri thức (lọc theo tên phiên, kho)
  getAllThreads: async (q = "", domain = "", limit = 200) => {
    try {
      const params = new URLSearchParams({ q, domain, limit: String(limit) });
      const response = await authFetch(`${gatewayUrl()}/api/chat/threads/all?${params}`, {
        method: "GET",
        headers: getAuthHeaders()
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi truy vấn lịch sử làm việc:", error);
      throw error;
    }
  },

  // Trích xuất chi tiết nội dung tin nhắn cũ bên trong một Thread
  getChatHistory: async (threadId) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/chat/history?thread_id=${encodeURIComponent(threadId)}`, {
        method: "GET",
        headers: getAuthHeaders()
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi truy vấn lịch sử hội thoại:", error);
      throw error;
    }
  },

  // Xóa vĩnh viễn một luồng chat và các tin nhắn liên quan ( PostgreSQL Transaction )
  deleteThread: async (threadId) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/chat/delete-thread?thread_id=${encodeURIComponent(threadId)}`, {
        method: "DELETE",
        headers: getAuthHeaders()
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Thao tác hủy bỏ luồng chat thất bại:", error);
      throw error;
    }
  },

  // Đăng xuất an toàn: Backend xác định chính chủ phiên qua JWT để hủy PassTime trên OpenLDAP
  logout: async () => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/logout`, {
        method: "GET",
        headers: getAuthHeaders()
      });
      return await response.json();
    } catch (error) {
      console.error("[iThunder API] Lỗi đăng xuất hệ thống:", error);
      return { status: "FAIL" };
    } finally {
      localStorage.removeItem("tara_token");
      localStorage.removeItem("tara_user");
    }
  },

  // --- QUẢN TRỊ KHO DỮ LIỆU - TRI THỨC (RAG DATA) ---

  // Thống kê dashboard các kho tri thức được phân quyền (RBAC).
  // Vai trò được Backend đọc từ JWT; mỗi kho trả về kèm trường permission: 'manage' | 'read'
  // Kèm các phân vùng (Public) người dùng tự mở: Backend kiểm tra lại quyền, khóa không còn hợp lệ bị bỏ qua và được gỡ ở đây
  getCollections: async () => {
    try {
      const opened = getOpenedClouds();
      const qs = opened.length ? `?open=${encodeURIComponent(opened.join(","))}` : "";
      const response = await authFetch(`${gatewayUrl()}/api/rag/collections${qs}`, {
        method: "GET",
        headers: getAuthHeaders()
      });
      const data = await parseResponse(response);
      if (Array.isArray(data) && opened.length) {
        const valid = new Set(data.filter(c => c.opened).map(c => c.storage_key));
        saveOpenedClouds(opened.filter(key => valid.has(key)));
      }
      return data;
    } catch (error) {
      console.error("[iThunder API] Lỗi lấy danh mục kho tri thức pgvector:", error);
      throw error;
    }
  },

  // Phân vùng Public người dùng không tham gia nhưng được khai thác:
  // { clouds: [{ storage_key, display_name, cloud, permission }], max_opened, can_include_private }
  // includePrivate (chỉ quản trị viên): gồm cả phân vùng Private, quyền quản trị
  listPublicClouds: async (q = "", includePrivate = false) => {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    if (includePrivate) query.set("include_private", "true");
    const qs = query.toString();
    const response = await authFetch(`${gatewayUrl()}/api/rag/public-clouds${qs ? `?${qs}` : ""}`, {
      method: "GET",
      headers: getAuthHeaders()
    });
    return await parseResponse(response);
  },

  // Trích xuất danh sách file độc bản trong một phân vùng cụ thể
  getCollectionFiles: async (collectionName) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/rag/collection/files?collection_name=${encodeURIComponent(collectionName)}`, {
        method: "GET",
        headers: getAuthHeaders()
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi trích xuất danh sách file:", error);
      throw error;
    }
  },

  // Tải tài liệu trực tuyến (Multipart Upload)
  uploadDocument: async (file, domain = "Personal") => {
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("domain", domain);

      const token = localStorage.getItem("tara_token") || "";
      const response = await authFetch(`${gatewayUrl()}/api/rag/upload`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`
          // Lưu ý: Không set Content-Type để trình duyệt tự nhận diện Multipart boundary
        },
        body: formData
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi đẩy tệp tài liệu RAG lên Server:", error);
      throw error;
    }
  },

  // Xóa vĩnh viễn tệp tin và giải phóng các đoạn vector đặc trưng
  deleteFile: async (collectionName, fileName) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/rag/collection/delete-file?collection_name=${encodeURIComponent(collectionName)}&file_name=${encodeURIComponent(fileName)}`, {
        method: "DELETE",
        headers: getAuthHeaders()
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi gỡ bỏ tệp tri thức:", error);
      throw error;
    }
  },

  // Gửi lệnh đồng bộ thư mục vật lý tại máy chủ Backend
  // Quản trị viên của Tổ chức đổi tên gọi / mô tả một kho cấp Tổ chức (lưu trên OpenLDAP; khóa kho và quyền không đổi).
  // Kho của phân vùng (Dự án, Thực tập, Hội đồng) sửa tại Quản trị Định danh > Phân vùng.
  updateStoreInfo: async (storageKey, displayName, description = "") => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/rag/store-info`, {
        method: "PUT",
        headers: getAuthHeaders(),
        body: JSON.stringify({ storage_key: storageKey, display_name: displayName, description })
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi cập nhật tên gọi / mô tả Kho Tri thức:", error);
      throw error;
    }
  },

  // RAG theo yêu cầu: toàn bộ Kho Dữ liệu hoặc một thư mục con (subdir). Mặc định chỉ nạp tệp chưa RAG / đã sửa;
  // force: nạp lại cả tệp đã đồng bộ. Kho lớn được nạp theo từng đợt: res.remaining > 0 thì gọi lại để nạp tiếp.
  syncDirectory: async (domain, { subdir = "", force = false } = {}) => {
    try {
      const token = localStorage.getItem("tara_token") || "";

      // MẤU CHỐT: Sử dụng URLSearchParams để ép định dạng gửi đi thành application/x-www-form-urlencoded
      const formData = new URLSearchParams();
      formData.append("domain", domain);
      if (subdir) formData.append("subdir", subdir);
      if (force) formData.append("force", "true");

      const response = await authFetch(`${gatewayUrl()}/api/rag/sync-directory`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/x-www-form-urlencoded" // Khớp với Form(...) của FastAPI
        },
        body: formData // Truyền payload dạng form-urlencoded
      });

      // Lỗi 401/403/422/500 được chuẩn hóa thành { status: "FAIL", detail } để không làm sập luồng catch
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Kiệt quệ đường truyền đồng bộ:", error);
      throw error; // Ném ra để khối catch ở App.jsx bắt được nếu rớt mạng thật
    }
  },

  // --- QUẢN TRỊ KHO DỮ LIỆU (TẬP TIN TRÊN MÁY CHỦ BACKEND) ---

  // Danh sách tập tin của kho kèm trạng thái đồng bộ vào Kho Tri thức (synced | outdated | not_synced)
  // Mỗi lần gọi trả MỘT CẤP thư mục: folders (thư mục con, chỉ tên) và files (tệp nằm ngay trong subdir; '' = thư mục gốc).
  // Người dùng bấm vào một thư mục con thì gọi lại với subdir = folder.path.
  listDataFiles: async (domain, subdir = "") => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/data/files?domain=${encodeURIComponent(domain)}&subdir=${encodeURIComponent(subdir)}`, {
        method: "GET",
        headers: getAuthHeaders()
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi đọc danh sách tập tin Kho Dữ liệu:", error);
      throw error;
    }
  },

  // Nội dung văn bản của tập tin (PDF/DOCX được bóc tách văn bản tại Backend)
  getDataFileText: async (domain, path) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/data/file/text?domain=${encodeURIComponent(domain)}&path=${encodeURIComponent(path)}`, {
        method: "GET",
        headers: getAuthHeaders()
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi đọc nội dung tập tin:", error);
      throw error;
    }
  },

  // Tệp gốc dạng Blob (hiển thị PDF trong khung xem hoặc tải về máy)
  getDataFileBlob: async (domain, path) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/data/file/raw?domain=${encodeURIComponent(domain)}&path=${encodeURIComponent(path)}`, {
        method: "GET",
        headers: { "Authorization": `Bearer ${localStorage.getItem("tara_token") || ""}` }
      });
      if (!response.ok) return await parseResponse(response);
      return { status: "SUCCESS", blob: await response.blob() };
    } catch (error) {
      console.error("[iThunder API] Lỗi tải tập tin gốc:", error);
      throw error;
    }
  },

  // Lưu một câu trả lời của khung AI Chat/Work thành tập tin DOCX (AI Gateway dựng từ Markdown); tên tập tin do Gateway đặt
  exportChatDocx: async (content, title = "") => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/chat/export-docx`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ content, title })
      });
      if (!response.ok) return await parseResponse(response);
      const named = /filename\*=UTF-8''([^;]+)/i.exec(response.headers.get("Content-Disposition") || "");
      let filename = "iThunder-AI.docx";
      try { if (named) filename = decodeURIComponent(named[1]); } catch { /* giữ tên mặc định */ }
      return { status: "SUCCESS", blob: await response.blob(), filename };
    } catch (error) {
      console.error("[iThunder API] Lỗi tạo tập tin DOCX:", error);
      throw error;
    }
  },

  // Tải tập tin mới vào Kho Dữ liệu; sync=true để RAG ngay; HTTP 409 (trùng tên) => hỏi người dùng rồi gửi lại với overwrite=true
  uploadDataFile: async (file, domain, { subdir = "", overwrite = false, sync = true } = {}) => {
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("domain", domain);
      formData.append("subdir", subdir);
      formData.append("overwrite", overwrite ? "true" : "false");
      formData.append("sync", sync ? "true" : "false");
      const response = await authFetch(`${gatewayUrl()}/api/data/upload`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${localStorage.getItem("tara_token") || ""}` },
        body: formData
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi tải tập tin lên Kho Dữ liệu:", error);
      throw error;
    }
  },

  // Xóa tập tin: Backend chuyển vào thùng rác .Trash của Kho và gỡ tri thức liên quan
  // Gỡ các đoạn tri thức (chunks) của một tệp đã RAG khỏi Kho Tri thức, không đụng tới tập tin trong Kho Dữ liệu.
  // ragId: "rag_id" của tệp trong Kho Dữ liệu hoặc "id" của mục rag_only do listDataFiles trả về
  deleteRagChunks: async (domain, ragId) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/data/rag-chunks?domain=${encodeURIComponent(domain)}&id=${encodeURIComponent(ragId)}`, {
        method: "DELETE",
        headers: getAuthHeaders()
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi gỡ đoạn tri thức khỏi Kho Tri thức:", error);
      throw error;
    }
  },

  deleteDataFile: async (domain, path) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/data/file?domain=${encodeURIComponent(domain)}&path=${encodeURIComponent(path)}`, {
        method: "DELETE",
        headers: getAuthHeaders()
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi xóa tập tin Kho Dữ liệu:", error);
      throw error;
    }
  },

  // Đồng bộ (RAG) một tập tin vào Kho Tri thức
  syncDataFile: async (domain, path) => {
    try {
      const formData = new URLSearchParams();
      formData.append("domain", domain);
      formData.append("path", path);
      const response = await authFetch(`${gatewayUrl()}/api/data/sync-file`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${localStorage.getItem("tara_token") || ""}`,
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: formData
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi đồng bộ tập tin vào Kho Tri thức:", error);
      throw error;
    }
  },

  // Mô hình LLM chọn được trong khung AI Chat/Work, đọc động từ Máy chủ AI (Ollama /api/tags)
  // { models: [{ name, runtime, runtime_name, family, parameter_size, quantization, context_length, size_gb, capabilities, loaded }],
  //   runtimes, default_model, default_runtime } - gửi lại aimodel + runtime cho /api/chat/rag-stream
  // Mặc định chỉ có mô hình vai trò của mình được dùng (allowed); { all: true } trả cả mô hình On-Clouds bị ẩn (allowed=false)
  // cho Trao đổi trực tuyến, nơi danh sách theo vai trò cao nhất của nhóm (conversation.ai.onclouds)
  getModels: async ({ all = false } = {}) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/models${all ? '?all=true' : ''}`, {
        method: "GET",
        headers: getAuthHeaders()
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi truy vấn danh mục mô hình AI:", error);
      return { status: "FAIL", detail: "Không thể kết nối AI Gateway. Hãy thử lại!" };
    }
  },

  // Thống kê nhanh số lượng tài liệu phục vụ kết xuất Sidebar
  getSidebarSummary: async () => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/sidebar/rag-summary`, {
        method: "GET",
        headers: getAuthHeaders()
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi trích xuất tóm tắt tri thức hệ thống:", error);
      throw error;
    }
  }
};

/**
 * Quản trị Định danh (OpenLDAP) - /api/identity/...
 * Backend đọc lại vai trò của người gọi trên OpenLDAP ở mỗi yêu cầu; giao diện dùng getMyPermissions()
 * để bật/tắt chức năng, còn việc chặn quyền luôn do Backend thực hiện (HTTP 403).
 */
const identityGet = async (path, label) => {
  try {
    const response = await authFetch(`${gatewayUrl()}/api/identity${path}`, {
      method: "GET",
      headers: getAuthHeaders()
    });
    return await parseResponse(response);
  } catch (error) {
    console.error(`[iThunder API] Lỗi ${label}:`, error);
    throw error;
  }
};

/**
 * Xác thực bổ sung (step-up): thao tác nhạy cảm trả HTTP 428 { detail: { code: "STEP_UP_REQUIRED" } }.
 * Trang Quản trị Định danh đăng ký một handler (hộp thoại nhập lại PassCode) qua setStepUpHandler; khi người dùng
 * xác nhận, mã step-up ngắn hạn được giữ trong bộ nhớ (không lưu localStorage) và thao tác được gửi lại một lần.
 */
const STEP_UP_HEADER = "X-Identity-Step-Up";
let stepUpToken = null;          // { token, expiresAt (ms) }
let stepUpHandler = null;        // async (message) => boolean: hộp thoại của trang đang mở
let defaultStepUpHandler = null; // hộp thoại dùng chung (StepUpHost) cho mọi trang khác

export const setStepUpHandler = (handler) => { stepUpHandler = handler; };
export const setDefaultStepUpHandler = (handler) => { defaultStepUpHandler = handler; };
export const clearStepUp = () => { stepUpToken = null; };
const currentStepUp = () => (stepUpToken && stepUpToken.expiresAt > Date.now() ? stepUpToken.token : null);

/**
 * fetch tới AI Gateway kèm mã step-up còn hạn. Thao tác nhạy cảm trả 428 STEP_UP_REQUIRED (Quản trị Định danh, khóa API On-Clouds...,
 * và mọi thao tác quan trọng khi đăng nhập bằng thiết bị tin cậy, không quét FaceID): hỏi PassCode một lần rồi gửi lại.
 * Người dùng hủy => trả về phản hồi 428 để nơi gọi báo lỗi như thường.
 */
export const authFetch = async (url, init = {}) => {
  const send = () => {
    const headers = { ...(init.headers || {}) };
    const token = currentStepUp();
    if (token && headers.Authorization) headers[STEP_UP_HEADER] = token;
    return gatewayFetch(url, { ...init, headers });
  };
  let response = await send();
  const handler = stepUpHandler || defaultStepUpHandler;
  if (response.status !== 428 || !handler) return response;
  const data = await response.clone().json().catch(() => ({}));
  if (data?.detail?.code !== "STEP_UP_REQUIRED") return response;
  stepUpToken = null;
  if (!(await handler(data.detail.message || "Hãy nhập lại PassCode để xác nhận thao tác.", data.detail))) return response;
  return send();
};

// Thao tác ghi: trả { status: "SUCCESS", message, changes, user } hoặc { status: "FAIL", detail, httpStatus }.
// options.form: gửi FormData (multipart); options.raw: trả về Response gốc (tải tệp) khi thành công.
// Dùng chung cho Quản trị Định danh (/api/identity) và khóa API dịch vụ AI On-Clouds (/api/cloud-ai).
const stepUpSend = async (url, method, body, label, options = {}) => {
  try {
    const headers = getAuthHeaders();
    if (options.form) delete headers["Content-Type"];   // để trình duyệt tự đặt multipart boundary
    const response = await authFetch(`${gatewayUrl()}${url}`, {
      method,
      headers,
      body: body === undefined ? undefined : (options.form ? body : JSON.stringify(body))
    });
    if (response.status === 428) {
      const data = await response.json().catch(() => ({}));
      return { status: "FAIL", detail: "Thao tác đã hủy: chưa xác nhận PassCode.", httpStatus: 428, code: data?.detail?.code };
    }
    if (options.raw && response.ok) return response;
    return await parseResponse(response);
  } catch (error) {
    console.error(`[iThunder API] Lỗi ${label}:`, error);
    return { status: "FAIL", detail: "Không thể kết nối AI Gateway. Hãy thử lại!" };
  }
};

const identitySend = (method, path, body, label, options = {}) =>
  stepUpSend(`/api/identity${path}`, method, body, label, options);

const uidPath = (uidNumber) => `/users/${encodeURIComponent(uidNumber)}`;
const cloudPath = (branch, gid) => `/clouds/${encodeURIComponent(branch)}/${encodeURIComponent(gid)}`;

export const identityAPI = {
  // Vai trò, danh sách quyền mới nhất của người đăng nhập (vd. "identity.users.read")
  getMyPermissions: () => identityGet("/me/permissions", "truy vấn quyền Quản trị Định danh"),

  // Hồ sơ định danh của chính người đăng nhập
  getMyProfile: () => identityGet("/me/profile", "truy vấn hồ sơ định danh cá nhân"),

  // Danh mục vai trò Workspace, nhóm/đơn vị (ou) và số thành viên
  getRoles: () => identityGet("/roles", "truy vấn danh mục vai trò"),

  // Danh sách người dùng: { q, role, status: active|inactive|template, sort: name|owner_id|uid|role, page, size }
  listUsers: (params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") query.set(key, value);
    });
    const qs = query.toString();
    return identityGet(`/users${qs ? `?${qs}` : ""}`, "truy vấn danh sách người dùng");
  },

  // Hồ sơ chi tiết một người dùng theo uidNumber
  getUser: (uidNumber) => identityGet(`/users/${encodeURIComponent(uidNumber)}`, "truy vấn hồ sơ người dùng"),

  // Số tài khoản trống (template) còn cấp phát được
  getAccountPool: () => identityGet("/pool", "truy vấn kho tài khoản trống"),

  // --- Đơn vị: phần thứ ba của ou "<ORGID>:<vai trò>:<đơn vị>" (bộ môn, khóa học...), chỉ đọc ---
  // { units: [{ unit, member_count, role_counts }], can_manage: false }
  listUnits: () => identityGet("/units", "truy vấn danh mục đơn vị"),

  // --- Phân vùng làm việc iDragonCloud: cn=<gid>,ou=<Nhánh>,ou=<ORGID> (Dự án, Thực tập, Hội đồng) ---
  // params: { branch, q, lifecycle, include_templates }
  // => { clouds: [{ dn, branch, gid_number, name, description, type, status: { raw, visibility, lifecycle, schedule },
  //      primary_member, supervisors, member_uids, legacy_member_uids, folder, collection, template }],
  //      templates_free, branches, types, lifecycle, visibility, can_manage }
  listClouds: (params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "" && value !== false) query.set(key, value);
    });
    const qs = query.toString();
    return identityGet(`/clouds${qs ? `?${qs}` : ""}`, "truy vấn danh mục phân vùng");
  },
  getCloud: (branch, gid) => identityGet(cloudPath(branch, gid), "truy vấn phân vùng"),
  // data: { branch, name, description, type, status, primary_member, supervisors: [uid], members: [uid] }
  allocateCloud: (data) => identitySend("POST", "/clouds", data, "cấp phát phân vùng"),
  // patch: { name, description, type, status, provider_uri, cost_rule, primary_member, supervisors }
  updateCloud: (branch, gid, patch) => identitySend("PATCH", cloudPath(branch, gid), patch, "cập nhật phân vùng"),
  changeCloudMembers: (branch, gid, add = [], remove = []) =>
    identitySend("POST", `${cloudPath(branch, gid)}/members`, { add, remove }, "cập nhật thành viên phân vùng"),
  // Thu hồi về Template (cần xác nhận PassCode): confirmName = iDCloudName hiện tại
  recycleCloud: (branch, gid, confirmName) =>
    identitySend("POST", `${cloudPath(branch, gid)}/recycle`, { confirm_name: confirmName }, "thu hồi phân vùng"),
  // Kho Tri thức đã lưu trữ khi thu hồi phân vùng: { archives: [{ collection, key, cloud_name, archived_at, chunks, files, synced_chunks }] }
  listKnowledgeArchives: (q = "") =>
    identityGet(`/knowledge/archives${q ? `?q=${encodeURIComponent(q)}` : ""}`, "truy vấn Kho Tri thức đã lưu trữ"),
  // Khôi phục vào Kho của một phân vùng đã cấp phát (cần xác nhận PassCode) => { mode: rename | merge, chunks, message }
  restoreKnowledgeArchive: (collection, branch, gid) =>
    identitySend("POST", `/knowledge/archives/${encodeURIComponent(collection)}/restore`, { branch, gid_number: Number(gid) },
      "khôi phục Kho Tri thức"),

  // --- Tự phục vụ: hồ sơ và email của chính người đăng nhập ---
  updateMyProfile: (patch) => identitySend("PATCH", "/me/profile", patch, "cập nhật hồ sơ cá nhân"),
  addMyEmail: (email) => identitySend("POST", "/me/emails", { email }, "thêm email"),
  removeMyEmail: (email) => identitySend("DELETE", `/me/emails?email=${encodeURIComponent(email)}`, undefined, "xóa email"),

  // --- Quản trị người dùng ---
  // data: { owner_id, full_name, email, roles: ["member", "member:PROJ1"], title, send_passcode }
  provisionUser: (data) => identitySend("POST", "/users", data, "cấp tài khoản"),
  updateUser: (uidNumber, patch) => identitySend("PATCH", uidPath(uidNumber), patch, "cập nhật hồ sơ người dùng"),
  changeRoles: (uidNumber, add = [], remove = []) => identitySend("POST", `${uidPath(uidNumber)}/roles`, { add, remove }, "cập nhật vai trò"),
  addUserEmail: (uidNumber, email) => identitySend("POST", `${uidPath(uidNumber)}/emails`, { email }, "thêm email người dùng"),
  removeUserEmail: (uidNumber, email) => identitySend("DELETE", `${uidPath(uidNumber)}/emails?email=${encodeURIComponent(email)}`, undefined, "xóa email người dùng"),
  resetPasscode: (uidNumber) => identitySend("POST", `${uidPath(uidNumber)}/passcode/reset`, undefined, "cấp lại PassCode"),
  deactivateUser: (uidNumber) => identitySend("POST", `${uidPath(uidNumber)}/deactivate`, undefined, "vô hiệu hóa tài khoản"),
  setPassTime: (uidNumber, passtimeMs) => identitySend("PUT", `${uidPath(uidNumber)}/passtime`, { passtime_ms: passtimeMs }, "đặt PassTime"),
  resetFaceId: (uidNumber) => identitySend("DELETE", `${uidPath(uidNumber)}/faceid`, undefined, "xóa dữ liệu FaceID"),
  // Ảnh FaceID trong hồ sơ: { photos: [{ id, image (data URL thu nhỏ), quality: good|low|unusable, issues, consistency,
  //   face_px, sharpness, brightness, width, height }], photo_count, template_count, counts }
  getUserFacePhotos: (uidNumber) => identityGet(`${uidPath(uidNumber)}/faceid/photos`, "truy vấn ảnh FaceID"),
  deleteUserFacePhotos: (uidNumber, ids) => identitySend("POST", `${uidPath(uidNumber)}/faceid/photos/delete`, { ids }, "xóa ảnh FaceID"),
  // Bắt buộc Xác thực FaceID bằng Liveness ở mọi lần đăng nhập => { liveness: { required, updated_by, updated_at }, message }
  setUserFaceLiveness: (uidNumber, required) => identitySend("PUT", `${uidPath(uidNumber)}/faceid/liveness`, { required }, "cập nhật yêu cầu Liveness"),
  // Tệp mời vào kết nối bảo mật (/api/channel/invites): { invites, max_days }; tạo trả { file_name, invite }
  listInvites: () => stepUpSend("/api/channel/invites", "GET", undefined, "truy vấn tệp mời"),
  createInvite: (days, note) => stepUpSend("/api/channel/invites", "POST", { days, note }, "cấp tệp mời"),
  revokeInvite: (id) => stepUpSend(`/api/channel/invites/${encodeURIComponent(id)}/revoke`, "POST", {}, "thu hồi tệp mời"),
  getUserFaceDevices: (uidNumber) => identityGet(`${uidPath(uidNumber)}/faceid/devices`, "truy vấn thiết bị FaceID"),
  setUserFaceDevice: (uidNumber, id, revoked) => identitySend("POST", `${uidPath(uidNumber)}/faceid/devices/${encodeURIComponent(id)}`, { revoked }, "cập nhật thiết bị FaceID"),
  getMyFaceDevices: () => identityGet("/me/faceid/devices", "truy vấn thiết bị FaceID của bạn"),
  setMyFaceDevice: (id, revoked) => identitySend("POST", `/me/faceid/devices/${encodeURIComponent(id)}`, { revoked }, "cập nhật thiết bị FaceID của bạn"),
  // Bỏ tin cậy điện thoại (lần đăng nhập sau phải quét FaceID): người dùng tự bỏ không cần PassCode, Quản trị viên cần step-up
  untrustMyFaceDevice: (id) => identitySend("POST", `/me/faceid/devices/${encodeURIComponent(id)}/untrust`, undefined, "bỏ tin cậy thiết bị"),
  untrustUserFaceDevice: (uidNumber, id) => identitySend("POST", `${uidPath(uidNumber)}/faceid/devices/${encodeURIComponent(id)}/untrust`, undefined, "bỏ tin cậy thiết bị"),
  getMyFacePhotos: () => identityGet("/me/faceid/photos", "truy vấn ảnh FaceID của bạn"),
  deleteMyFacePhotos: (ids) => identitySend("POST", "/me/faceid/photos/delete", { ids }, "xóa ảnh FaceID của bạn"),
  recycleUser: (uidNumber, confirmOwnerId) => identitySend("POST", `${uidPath(uidNumber)}/recycle`, { confirm_owner_id: confirmOwnerId }, "thu hồi tài khoản"),

  // --- Xác thực bổ sung: nhập lại PassCode của chính mình, nhận mã step-up có hiệu lực vài phút ---
  stepUp: async (passcode) => {
    const res = await identitySend("POST", "/step-up", { passcode }, "xác nhận PassCode");
    if (res?.step_up_token) {
      stepUpToken = { token: res.step_up_token, expiresAt: Date.now() + (res.expires_in - 15) * 1000 };
      return { status: "SUCCESS", expiresAt: stepUpToken.expiresAt };
    }
    return res;
  },
  hasStepUp: () => Boolean(currentStepUp()),

  // --- Nạp / xuất CSV (Quản trị toàn tổ chức) ---
  // Chạy thử: importUsers(file) -> { file_hash, summary, rows }; áp dụng: importUsers(file, { dryRun: false, expectedHash })
  importUsers: (file, { dryRun = true, expectedHash = "", sendPasscode = false } = {}) => {
    const form = new FormData();
    form.append("file", file);
    form.append("dry_run", dryRun ? "true" : "false");
    form.append("expected_hash", expectedHash);
    form.append("send_passcode", sendPasscode ? "true" : "false");
    return identitySend("POST", "/import", form, "nạp người dùng từ CSV", { form: true });
  },
  // Tải CSV về máy: { q, role, status }; trả { status: "SUCCESS", fileName } hoặc { status: "FAIL", detail }
  exportUsersCsv: async (params = {}) => {
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
    const res = await identitySend("GET", `/users/export.csv${query.toString() ? `?${query}` : ""}`, undefined, "xuất CSV", { raw: true });
    if (!(res instanceof Response)) return res;
    const fileName = (res.headers.get("Content-Disposition") || "").match(/filename="([^"]+)"/)?.[1] || "users.csv";
    const url = URL.createObjectURL(await res.blob());
    const link = Object.assign(document.createElement("a"), { href: url, download: fileName });
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { status: "SUCCESS", fileName };
  },

  // Nhật ký thao tác: { target_id (uid hoặc <Nhánh>/<gid>), actor_id, action, limit, before_id }
  listAudit: (params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") query.set(key, value);
    });
    const qs = query.toString();
    return identityGet(`/audit${qs ? `?${qs}` : ""}`, "truy vấn nhật ký Quản trị Định danh");
  }
};

/**
 * Model Context Protocol (MCP) - /api/mcp/...
 * Thông tin kết nối MCP Server của Gateway (POST /api/mcp) và quản trị MCP Server bên ngoài mà mô hình AI được gọi công cụ.
 * Trả { status: "SUCCESS", ... } hoặc { status: "FAIL", detail, httpStatus } (Backend chặn quyền bằng HTTP 403).
 */
const mcpRequest = async (method, path, body, label) => {
  try {
    const response = await authFetch(`${gatewayUrl()}/api/mcp${path}`, {
      method,
      headers: getAuthHeaders(),
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return await parseResponse(response);
  } catch (error) {
    console.error(`[iThunder API] Lỗi ${label}:`, error);
    return { status: "FAIL", detail: "Không thể kết nối AI Gateway. Hãy thử lại!" };
  }
};

const serverPath = (serverId) => `/servers/${encodeURIComponent(serverId)}`;

export const mcpAPI = {
  // Địa chỉ MCP Server, công cụ của Gateway theo vai trò, cấu hình MCP Client, is_admin
  getInfo: () => mcpRequest("GET", "/info", undefined, "truy vấn thông tin MCP"),

  // Công cụ MCP bên ngoài mà mô hình AI được gọi khi trả lời người đăng nhập
  getMyTools: () => mcpRequest("GET", "/tools", undefined, "truy vấn công cụ MCP"),

  // Quản trị viên: danh mục MCP Server bên ngoài (mã truy cập không bao giờ được trả về)
  listServers: () => mcpRequest("GET", "/servers", undefined, "truy vấn danh mục MCP Server"),
  createServer: (server) => mcpRequest("POST", "/servers", server, "đăng ký MCP Server"),
  // auth_token: bỏ khỏi body để giữ mã cũ, chuỗi rỗng để xóa
  updateServer: (serverId, changes) => mcpRequest("PATCH", serverPath(serverId), changes, "cập nhật MCP Server"),
  deleteServer: (serverId) => mcpRequest("DELETE", serverPath(serverId), undefined, "gỡ MCP Server"),
  testServer: (serverId) => mcpRequest("POST", `${serverPath(serverId)}/test`, undefined, "kết nối thử MCP Server")
};

/**
 * Trợ lý AI lập trình - /api/agent/... (khóa Trợ lý AI ith_... cho OpenCode, Qwen Code, Claude Code... gọi mô hình
 * của Tổ chức qua AI Gateway). Quản lý khóa bằng JWT của phiên đăng nhập; khóa gốc chỉ trả MỘT LẦN khi tạo.
 * Trả { status: "SUCCESS", ... } hoặc { status: "FAIL", detail, httpStatus }.
 */
const agentRequest = async (method, path, body, label) => {
  try {
    const response = await authFetch(`${gatewayUrl()}/api/agent${path}`, {
      method,
      headers: getAuthHeaders(),
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return await parseResponse(response);
  } catch (error) {
    console.error(`[iThunder API] Lỗi ${label}:`, error);
    return { status: "FAIL", detail: "Không thể kết nối AI Gateway. Hãy thử lại!" };
  }
};

const agentKeyPath = (keyId) => `/keys/${encodeURIComponent(keyId)}`;

export const agentAPI = {
  // enabled, can_create, is_admin, địa chỉ API (OpenAI / Anthropic / MCP), phạm vi được chọn, hạn dùng
  getConfig: () => agentRequest("GET", "/config", undefined, "truy vấn cấu hình Trợ lý AI lập trình"),
  // AI Tokens hôm nay, hạn mức theo vai trò, số lượt đang chạy
  getUsage: () => agentRequest("GET", "/usage", undefined, "truy vấn hạn mức Trợ lý AI lập trình"),
  listKeys: () => agentRequest("GET", "/keys", undefined, "truy vấn khóa Trợ lý AI"),
  // { name, days?, scopes? } => { key (một lần), record }
  createKey: (body) => agentRequest("POST", "/keys", body, "tạo khóa Trợ lý AI"),
  revokeKey: (keyId) => agentRequest("DELETE", agentKeyPath(keyId), undefined, "thu hồi khóa Trợ lý AI"),
  // Quản trị viên: mọi khóa của Tổ chức (không có khóa gốc), thu hồi
  listAllKeys: (userId) => agentRequest("GET", `/admin/keys${userId ? `?user_id=${encodeURIComponent(userId)}` : ""}`, undefined,
    "truy vấn khóa Trợ lý AI của Tổ chức"),
  revokeAnyKey: (keyId) => agentRequest("DELETE", `/admin${agentKeyPath(keyId)}`, undefined, "thu hồi khóa Trợ lý AI")
};

/**
 * Trao đổi trực tuyến - /api/comm/... (thời gian thực qua /ws/comm, xem services/commSocket.js)
 * Tin nhắn, thành viên, tệp đính kèm chỉ nằm trên Backend: giao diện giữ trong bộ nhớ, tải lại khi mở trang.
 */
const commRequest = async (method, path, body, label) => {
  try {
    const response = await authFetch(`${gatewayUrl()}/api/comm${path}`, {
      method,
      headers: getAuthHeaders(),
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return await parseResponse(response);
  } catch (error) {
    console.error(`[iThunder API] Lỗi ${label}:`, error);
    return { status: "FAIL", detail: "Không thể kết nối AI Gateway. Hãy thử lại!" };
  }
};

const convPath = (convId) => `/conversations/${encodeURIComponent(convId)}`;

// Tải tệp (DOCX, tệp đính kèm) từ /api/comm: { status: 'SUCCESS', blob, filename } hoặc lỗi { status, detail }
const commDownload = async (path, label) => {
  try {
    const response = await authFetch(`${gatewayUrl()}/api/comm${path}`, { headers: getAuthHeaders() });
    if (!response.ok) return await parseResponse(response);
    const disposition = response.headers.get("Content-Disposition") || "";
    const named = /filename\*=UTF-8''([^;]+)/i.exec(disposition) || /filename="?([^";]+)"?/i.exec(disposition);
    let filename = "iThunder-AI.docx";
    try { if (named) filename = decodeURIComponent(named[1]); } catch { /* giữ tên mặc định */ }
    return { status: "SUCCESS", blob: await response.blob(), filename };
  } catch (error) {
    console.error(`[iThunder API] Lỗi ${label}:`, error);
    return { status: "FAIL", detail: "Không thể kết nối AI Gateway. Hãy thử lại!" };
  }
};

export const commAPI = {
  // { allowed, can_create_group, can_bind_ldap_group, can_view_archive, assistant_available, default_model, storages, limits }
  getInfo: () => commRequest("GET", "/info", undefined, "truy vấn Trao đổi trực tuyến"),

  // { conversations: [{ id, kind: direct|group|assistant, title, ldap_unit, metadata, member_role, unread, member_count,
  //   peer: { user_id, user_name, online } | null, last_message }] }
  listConversations: () => commRequest("GET", "/conversations", undefined, "truy vấn danh sách hội thoại"),
  // { kind, title, member_ids, ldap_unit, domain, model } => { created, conversation }
  createConversation: (data) => commRequest("POST", "/conversations", data, "tạo hội thoại"),
  // { conversation: { ..., members: [{ user_id, user_name, member_role, online, last_read_id }] } }
  getConversation: (convId) => commRequest("GET", convPath(convId), undefined, "truy vấn hội thoại"),
  updateConversation: (convId, changes) => commRequest("PATCH", convPath(convId), changes, "cập nhật hội thoại"),
  addMembers: (convId, memberIds) => commRequest("POST", `${convPath(convId)}/members`, { member_ids: memberIds }, "thêm thành viên"),
  removeMember: (convId, userId) => commRequest("DELETE", `${convPath(convId)}/members/${encodeURIComponent(userId)}`, undefined, "bớt thành viên"),

  // Tin cũ hơn before (mã tin), theo thứ tự thời gian: { messages, has_more, last_read_id }
  listMessages: (convId, before) => commRequest("GET", `${convPath(convId)}/messages${before ? `?before=${encodeURIComponent(before)}` : ""}`, undefined, "tải tin nhắn"),
  // Dự phòng khi /ws/comm chưa kết nối: { content, client_msg_id, reply_to, attachments, aimodel, runtime }
  sendMessage: (convId, data) => commRequest("POST", `${convPath(convId)}/messages`, data, "gửi tin nhắn"),
  editMessage: (messageId, content) => commRequest("PATCH", `/messages/${encodeURIComponent(messageId)}`, { content }, "sửa tin nhắn"),
  deleteMessage: (messageId) => commRequest("DELETE", `/messages/${encodeURIComponent(messageId)}`, undefined, "xóa tin nhắn"),
  markRead: (convId, messageId) => commRequest("POST", `${convPath(convId)}/read`, { message_id: messageId }, "đánh dấu đã đọc"),

  // Người nhận tin (OpenLDAP, tối thiểu 2 ký tự) và phân vùng iDragonCloud được gắn hội thoại
  // listUnits => { units: [{ unit: "<Nhánh>/<gid>", description, member_count }] }
  searchUsers: (q) => commRequest("GET", `/users/search?q=${encodeURIComponent(q)}`, undefined, "tìm người dùng"),
  listUnits: () => commRequest("GET", "/units", undefined, "truy vấn phân vùng OpenLDAP"),

  // Nhật ký cuộc gọi thoại / video của hội thoại: { calls: [{ id, media, status, caller_id, callee_id, duration, ... }] }
  listCalls: (convId) => commRequest("GET", `/calls?conversation_id=${encodeURIComponent(convId)}`, undefined, "tải nhật ký cuộc gọi"),

  // Tải tệp lên hội thoại => { attachment: { id, name, size, mime } }; gửi kèm tin bằng attachments: [id]
  uploadAttachment: async (convId, file) => {
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await authFetch(`${gatewayUrl()}/api/comm${convPath(convId)}/attachments`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${localStorage.getItem("tara_token") || ""}` },
        body: formData
      });
      return await parseResponse(response);
    } catch (error) {
      console.error("[iThunder API] Lỗi tải tệp đính kèm:", error);
      return { status: "FAIL", detail: "Không thể kết nối AI Gateway. Hãy thử lại!" };
    }
  },

  // Tải tệp đính kèm (cần JWT nên không dùng liên kết trực tiếp): trả Blob hoặc { status: "FAIL", detail }
  // Kết thúc nhóm (người quản lý nhóm): lịch sử giữ nguyên trạng, chỉ Quản trị viên xem ở Lưu trữ nhóm
  endConversation: (convId) => commRequest("POST", `${convPath(convId)}/end`, undefined, "kết thúc nhóm"),
  // Xuất lịch sử ra DOCX: thành viên (hội thoại đang hoạt động) => { status, blob, filename }
  exportConversation: (convId) => commDownload(`${convPath(convId)}/export`, "xuất lịch sử hội thoại"),
  // Lưu trữ nhóm đã kết thúc: chỉ Quản trị viên (COMM_ARCHIVE_ROLES), chỉ đọc
  listArchive: () => commRequest("GET", "/archive", undefined, "truy vấn Lưu trữ nhóm"),
  // { conversation: { ..., ended_at, ended_by_name }, members: [{ user_id, user_name, member_role, joined_at, left_at }],
  //   messages: [{ ..., content (cả tin đã xóa), deleted, deleted_at, edited_at, versions: [{ content, written_at, replaced_at }] }] }
  getArchive: (convId) => commRequest("GET", `/archive/${encodeURIComponent(convId)}`, undefined, "truy vấn lưu trữ nhóm"),
  exportArchive: (convId) => commDownload(`/archive/${encodeURIComponent(convId)}/export`, "xuất lưu trữ nhóm"),
  downloadArchiveAttachment: (convId, attachmentId) =>
    commDownload(`/archive/${encodeURIComponent(convId)}/attachments/${encodeURIComponent(attachmentId)}`, "tải tệp của lưu trữ nhóm"),

  downloadAttachment: async (convId, attachmentId) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/comm${convPath(convId)}/attachments/${encodeURIComponent(attachmentId)}`, {
        headers: { "Authorization": `Bearer ${localStorage.getItem("tara_token") || ""}` }
      });
      if (!response.ok) return await parseResponse(response);
      return await response.blob();
    } catch (error) {
      console.error("[iThunder API] Lỗi tải xuống tệp đính kèm:", error);
      return { status: "FAIL", detail: "Không thể kết nối AI Gateway. Hãy thử lại!" };
    }
  }
};

// Bản DGX Spark: dò AI Gateway rồi AI Platform trên chính máy này, trả thông tin Tổ chức như getOrgInfo
export const resolveLocalGateway = async () => {
  let res;
  for (const url of LOCAL_GATEWAYS) {
    res = await iThunderAPI.getOrgInfo(url);
    if (res?.status === "SUCCESS") { localGateway = url; break; }
  }
  return res;
};

/**
 * Giám sát Hạ tầng Máy chủ AI - /api/system/...
 * Backend đọc Ollama (/api/ps, /api/tags) của từng Máy chủ AI LLM Runtime và, nếu được cấu hình,
 * NVIDIA DCGM Exporter / node_exporter / DGX Dashboard;
 * HTTP 403 khi vai trò không được xem.
 */
const usageQuery = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")).toString();

const systemGet = async (path, label) => {
  try {
    const response = await authFetch(`${gatewayUrl()}/api/system${path}`, {
      method: "GET",
      headers: getAuthHeaders()
    });
    return await parseResponse(response);
  } catch (error) {
    console.error(`[iThunder API] Lỗi ${label}:`, error);
    return { status: "FAIL", detail: "Không thể kết nối AI Gateway. Hãy thử lại!" };
  }
};

/**
 * Dịch vụ AI On-Clouds của Tổ chức - /api/cloud-ai/... (chỉ Quản trị viên). Khóa API chỉ đi một chiều: giao diện gửi khóa
 * lên khi lưu hoặc kiểm tra, AI Platform không bao giờ trả lại khóa (chỉ cờ configured). Lưu / xóa khóa, sửa mô hình,
 * bật / tắt cần xác nhận PassCode (HTTP 428 => stepUpHandler).
 */
const cloudPathOf = (provider) => `/api/cloud-ai/providers/${encodeURIComponent(provider)}`;
export const cloudAIAPI = {
  // { providers: [{ id, name, protocol, base_url, console, configured, undecryptable, enabled, models, default_models,
  //   key_set_at, key_set_by_name, updated_at, updated_by_name }], step_up_minutes, outside_knowledge_onclouds }
  listProviders: () => stepUpSend("/api/cloud-ai/providers", "GET", undefined, "truy vấn dịch vụ AI On-Clouds"),
  setKey: (provider, apiKey) => stepUpSend(`${cloudPathOf(provider)}/key`, "PUT", { api_key: apiKey }, "lưu khóa API"),
  clearKey: (provider) => stepUpSend(`${cloudPathOf(provider)}/key`, "DELETE", undefined, "xóa khóa API"),
  // patch: { models: [tên mô hình], enabled: true | false }
  updateProvider: (provider, patch) => stepUpSend(cloudPathOf(provider), "PATCH", patch, "cập nhật dịch vụ AI On-Clouds"),
  // apiKey bỏ trống: kiểm tra khóa đã lưu => { ok, http_status, detail }
  testKey: (provider, apiKey = "") => stepUpSend(`${cloudPathOf(provider)}/test`, "POST", apiKey ? { api_key: apiKey } : {}, "kiểm tra khóa API"),
};

/**
 * Kết nối Kho Dữ liệu với kho đám mây (OneDrive, Google Drive, Dropbox, S3, SFTP, WebDAV) - /api/storage-links.
 * Người có quyền quản trị Kho (Kho Cá nhân: chính người dùng). Thông tin đăng nhập chỉ đi một chiều (AI Platform không trả
 * lại, chỉ có secret_fields = tên các trường đã lưu). Tạo / sửa / xóa cần xác nhận PassCode (HTTP 428 => stepUpHandler).
 */
export const storageLinksAPI = {
  // { available, detail, providers: [{ id, label, path_help, oauth, one_of, fields: [{ name, label, kind, required,
  //   choices, default, help }] }], schedules, subdir, max_per_store, max_file_mb, max_total_mb, step_up_minutes }
  providers: () => stepUpSend("/api/storage-links/providers", "GET", undefined, "truy vấn dịch vụ đám mây"),
  list: (storage) => stepUpSend(`/api/storage-links?storage=${encodeURIComponent(storage)}`, "GET", undefined, "truy vấn kết nối đám mây"),
  // body: { storage, name, provider, options, secrets, remote_path, mode: mirror|copy, auto_index, schedule_minutes }
  create: (body) => stepUpSend("/api/storage-links", "POST", body, "tạo kết nối đám mây"),
  // patch: các trường như create (secrets bỏ trống: giữ nguyên), enabled
  update: (id, patch) => stepUpSend(`/api/storage-links/${encodeURIComponent(id)}`, "PATCH", patch, "cập nhật kết nối đám mây"),
  remove: (id) => stepUpSend(`/api/storage-links/${encodeURIComponent(id)}`, "DELETE", undefined, "xóa kết nối đám mây"),
  // { storage, path, link_id } hoặc { storage, path, provider, options, secrets } => { path, entries: [{ name, is_dir, size }] }
  browse: (body) => stepUpSend("/api/storage-links/browse", "POST", body, "xem thư mục đám mây"),
  sync: (id) => stepUpSend(`/api/storage-links/${encodeURIComponent(id)}/sync`, "POST", {}, "đồng bộ kết nối đám mây"),
};

export const systemAPI = {
  // { runtimes: [{ id, name, ollama_url, sources, ollama: { ok, version }, models: { ok, installed, loaded }, monitored,
  //   host: { ok, errors, hostname, uptime_seconds, cpu, memory, disks, gpus } | null }], config_error }
  getMetrics: () => systemGet("/metrics", "truy vấn tài nguyên AI Server"),

  // { file, lines: [{ level, text }] } - chỉ quản trị viên
  getLogs: (lines = 100) => systemGet(`/logs?lines=${encodeURIComponent(lines)}`, "truy vấn nhật ký hệ thống"),

  // Trạng thái AI Platform: { platform, services: [{ id, name, role, state, target, latency_ms, detail, items? }],
  // warnings: [{ level, message }], summary }. refresh=true: bỏ qua bộ đệm của Backend (nút "Kiểm tra lại")
  getStatus: (refresh = false) => systemGet(`/status${refresh ? "?refresh=true" : ""}`, "kiểm tra trạng thái AI Platform"),

  // Thống kê AI Tokens (admin, manager): params { granularity: day|month, start, end (YYYY-MM-DD), location, channel, user_id }
  // => { totals, locations, channels, series: [{ period, onpremise, onclouds, total_tokens, requests }], models, users, scope }
  getAiUsage: (params = {}) => systemGet(`/ai-usage?${usageQuery(params)}`, "thống kê AI Tokens"),
  // Tải CSV chi tiết (kỳ, người dùng, mô hình, nơi chạy): trả { blob, filename } hoặc { status: "FAIL", detail }
  downloadAiUsageCsv: async (params = {}) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/system/ai-usage.csv?${usageQuery(params)}`, { headers: getAuthHeaders() });
      if (!response.ok) return await parseResponse(response);
      const name = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") || "")?.[1] || "ai_tokens.csv";
      return { status: "SUCCESS", blob: await response.blob(), filename: name };
    } catch {
      return { status: "FAIL", detail: "Không thể kết nối AI Gateway. Hãy thử lại!" };
    }
  },
  // Nạp số liệu cũ từ lịch sử câu trả lời đã lưu (chỉ admin)
  backfillAiUsage: () => stepUpSend("/api/system/ai-usage/backfill", "POST", {}, "nạp số liệu AI Tokens cũ")
};

/**
 * Phân vùng (Public) người dùng tự mở thêm vào danh mục Kho Tri thức: tiện ích riêng của từng người trên máy trạm này
 * (localStorage theo uidNumber). Quyền luôn được Backend kiểm tra lại ở mỗi lần tải danh mục.
 */
const openedCloudsKey = () => {
  try {
    const user = JSON.parse(localStorage.getItem("tara_user") || "{}");
    return user?.userId ? `tara_opened_clouds:${user.userId}` : null;
  } catch {
    return null;
  }
};

export const getOpenedClouds = () => {
  const key = openedCloudsKey();
  if (!key) return [];
  try {
    const list = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(list) ? list.filter(k => typeof k === "string") : [];
  } catch {
    return [];
  }
};

const saveOpenedClouds = (list) => {
  const key = openedCloudsKey();
  if (!key) return;
  try { localStorage.setItem(key, JSON.stringify([...new Set(list)])); } catch { /* trình duyệt chặn lưu trữ: chỉ mất tiện ích */ }
};

export const openCloud = (storageKey, max = 10) => {
  const list = getOpenedClouds().filter(k => k !== storageKey);
  saveOpenedClouds([...list, storageKey].slice(-max));   // vượt giới hạn: bỏ phân vùng mở lâu nhất
};

export const closeCloud = (storageKey) => saveOpenedClouds(getOpenedClouds().filter(k => k !== storageKey));

// Lối tắt từ trang khác (vd. tab Phân vùng của Quản trị Định danh): mở phân vùng rồi chọn làm kho đang dùng khi về AI Workspace
const PENDING_DOMAIN_KEY = "tara_select_domain";
export const requestOpenDomain = (storageKey, max = 10) => {
  openCloud(storageKey, max);
  try { sessionStorage.setItem(PENDING_DOMAIN_KEY, storageKey); } catch { /* bỏ qua: chỉ không tự chọn kho */ }
};
// Về AI Workspace từ trang Kho Dữ liệu: chọn sẵn Kho đang xem (không thêm vào danh sách phân vùng đã mở)
export const requestSelectDomain = (storageKey) => {
  try { sessionStorage.setItem(PENDING_DOMAIN_KEY, storageKey); } catch { /* bỏ qua: chỉ không tự chọn kho */ }
};
export const takePendingDomain = () => {
  try {
    const key = sessionStorage.getItem(PENDING_DOMAIN_KEY);
    sessionStorage.removeItem(PENDING_DOMAIN_KEY);
    return key;
  } catch {
    return null;
  }
};

// Nút "Tiếp tục hội thoại" ở trang Lịch sử Làm việc: Workspace chọn kho của phiên rồi nạp lại toàn bộ tin nhắn
const PENDING_THREAD_KEY = "tara_open_thread";
export const requestOpenThread = (thread) => {
  try {
    sessionStorage.setItem(PENDING_THREAD_KEY, JSON.stringify({ thread_id: thread.thread_id, title: thread.title, domain: thread.domain, created_at: thread.updated_at || thread.created_at }));
  } catch { /* bỏ qua: chỉ không tự mở phiên */ }
};
export const takePendingThread = () => {
  try {
    const value = JSON.parse(sessionStorage.getItem(PENDING_THREAD_KEY) || "null");
    sessionStorage.removeItem(PENDING_THREAD_KEY);
    return value?.thread_id ? value : null;
  } catch {
    return null;
  }
};

/**
 * Quyền của người dùng trên một kho: ưu tiên trường `permission` do Backend trả về;
 * dự phòng cho Backend phiên bản cũ (chưa có trường này): Visitor chỉ đọc kho Public.
 */
export const getStoragePermission = (collection, userRole) => {
  if (!collection) return null;
  if (collection.permission) return collection.permission;
  return userRole === "visitor" && collection.storage_key === "Public" ? "read" : "manage";
};

// Ép buộc xuất bản đối tượng mặc định cho React SPA
export default iThunderAPI;

/**
 * Bản Giáo dục (EDITION=edu) - /api/edu: Học kỳ, Môn, Lớp Học phần, đăng ký / xếp lớp / phân công (edu_lms trên AI Platform).
 * Vai trò đọc lại từ OpenLDAP ở mỗi yêu cầu; giao diện chỉ ẩn / hiện nút, Backend kiểm tra quyền ở từng API.
 */
const eduQuery = (params = {}) => {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null) query.set(key, value);
  });
  const text = query.toString();
  return text ? `?${text}` : "";
};
const eduSend = (method, path, body, label) => stepUpSend(`/api/edu${path}`, method, body, label);
const enc = encodeURIComponent;

export const eduAPI = {
  // { enabled, edition, role, can_read, can_manage, current_term: { term_id, label, ... } }
  info: () => eduSend("GET", "/info", undefined, "truy vấn Bản Giáo dục"),
  // { owner_id, departments, classes: [{ class_code, term_id, course_id, course_name, section, kind, role, conv_id, cloud_gid,
  //   schedule }], course_requests, teach_requests }
  me: () => eduSend("GET", "/me", undefined, "truy vấn lớp của tôi"),
  terms: () => eduSend("GET", "/terms", undefined, "truy vấn học kỳ"),
  termCourses: (term) => eduSend("GET", `/terms/${enc(term)}/courses`, undefined, "truy vấn môn mở trong học kỳ"),
  // params { term, course, q, limit, offset } => { total, classes: [{ ..., capacity, enrolled, seats_left, schedule }] }
  classes: (params) => eduSend("GET", `/classes${eduQuery(params)}`, undefined, "truy vấn Lớp Học phần"),
  classDetail: (code) => eduSend("GET", `/classes/${enc(code)}`, undefined, "truy vấn Lớp Học phần"),
  courses: (params) => eduSend("GET", `/courses${eduQuery(params)}`, undefined, "truy vấn môn học"),
  departments: () => eduSend("GET", "/departments", undefined, "truy vấn Bộ môn"),

  // Sinh viên
  enroll: (classCode, labCode) => eduSend("POST", "/enroll", { class_code: classCode, lab_code: labCode || null }, "đăng ký Lớp Học phần"),
  withdraw: (term, course) => eduSend("POST", "/withdraw", { term_id: term, course_id: course }, "rút môn học"),
  requestCourse: (term, course) => eduSend("POST", "/course-requests", { term_id: term, course_id: course }, "đăng ký môn học"),
  cancelRequest: (term, course) => eduSend("DELETE", `/course-requests/${enc(term)}/${enc(course)}`, undefined, "hủy đăng ký môn học"),

  // Giảng viên
  teachRequest: (code, note = "") => eduSend("POST", `/classes/${enc(code)}/teach-request`, { note }, "đăng ký giảng dạy"),

  // Quản trị đào tạo / Trưởng Bộ môn / người giám sát môn
  courseRequests: (params) => eduSend("GET", `/course-requests${eduQuery(params)}`, undefined, "truy vấn đăng ký môn học"),
  teachRequests: (term) => eduSend("GET", `/teach-requests${eduQuery({ term })}`, undefined, "truy vấn đăng ký giảng dạy"),
  // body { term_id, course_id, owner_ids?, class_code?, lab_code?, force? } => { placed, failed, warnings }
  place: (body) => eduSend("POST", "/place", body, "xếp lớp"),
  roster: (code) => eduSend("GET", `/classes/${enc(code)}/roster`, undefined, "truy vấn danh sách lớp"),
  removeStudents: (code, ownerIds) => eduSend("POST", `/classes/${enc(code)}/remove`, { owner_ids: ownerIds }, "gỡ sinh viên"),
  setTeachers: (code, ownerIds) => eduSend("PUT", `/classes/${enc(code)}/teachers`, { owner_ids: ownerIds }, "phân công giảng viên"),
  // patch { capacity, status }
  updateClass: (code, patch) => eduSend("PATCH", `/classes/${enc(code)}`, patch, "cập nhật Lớp Học phần"),
  supervisors: (term, course) => eduSend("GET", `/supervisors/${enc(term)}/${enc(course)}`, undefined, "truy vấn người giám sát"),
  setSupervisors: (term, course, ownerIds) => eduSend("PUT", `/supervisors/${enc(term)}/${enc(course)}`, { owner_ids: ownerIds }, "gán người giám sát"),

  // Chỉ Quản trị đào tạo
  // patch { status, start_date, end_date, reg_start, reg_end } (null = xóa ngày)
  updateTerm: (term, patch) => eduSend("PATCH", `/terms/${enc(term)}`, patch, "cập nhật học kỳ"),
  setDepartment: (course, department) => eduSend("PUT", `/courses/${enc(course)}/department`, { department }, "gán Bộ môn"),
  summary: () => eduSend("GET", "/summary", undefined, "thống kê danh mục đào tạo"),

  // ---------------- Bài tập & chấm AI (M5)
  // GV / người quản lý môn: { manage: true, assignments: [{ id, title, component, max_score, weight, open_at, due_at, status,
  //   scores_published, attachments, submitted, graded, ai_graded, ai_pending, ... }] }
  // SV: { manage: false, assignments: [{ ..., can_submit, would_be_late, closed_reason, submission: { files, text, attempt,
  //   submitted_at, late, score, feedback, graded } }] }
  assignments: (code) => eduSend("GET", `/classes/${enc(code)}/assignments`, undefined, "truy vấn bài tập"),
  // body { class_codes: [..], title, description, component (th|gk|bc|ex), max_score, weight, open_at, due_at, allow_late,
  //   rubric, ai_enabled, ai_model, ai_runtime, status (draft|published|closed) }
  createAssignment: (body) => eduSend("POST", "/assignments", body, "giao bài tập"),
  updateAssignment: (id, patch) => eduSend("PATCH", `/assignments/${enc(id)}`, patch, "cập nhật bài tập"),
  deleteAssignment: (id, force = false) => eduSend("DELETE", `/assignments/${enc(id)}${force ? "?force=true" : ""}`, undefined, "xóa bài tập"),
  addAttachments: (id, files) => {
    const form = new FormData();
    [...files].forEach(f => form.append("files", f));
    return stepUpSend(`/api/edu/assignments/${enc(id)}/attachments`, "POST", form, "đính kèm đề bài", { form: true });
  },
  removeAttachment: (id, name) => eduSend("DELETE", `/assignments/${enc(id)}/attachments/${enc(name)}`, undefined, "xóa tệp đề bài"),
  // files: FileList | File[]; keepFiles: nộp lại chỉ sửa nội dung, giữ tệp đã nộp
  submit: (id, files, text = "", keepFiles = false) => {
    const form = new FormData();
    [...(files || [])].forEach(f => form.append("files", f));
    form.append("text", text || "");
    form.append("keep_files", keepFiles ? "true" : "false");
    return stepUpSend(`/api/edu/assignments/${enc(id)}/submit`, "POST", form, "nộp bài", { form: true });
  },
  unsubmit: (id) => eduSend("DELETE", `/assignments/${enc(id)}/submit`, undefined, "rút bài nộp"),
  // { assignment, rows: [{ owner_id, submission: {..., ai_status, ai_score, ai_feedback, ai_criteria, ai_error, score,
  //   feedback} | null, left_class? }], names }
  submissions: (id) => eduSend("GET", `/assignments/${enc(id)}/submissions`, undefined, "truy vấn bài nộp"),
  // grades: [{ owner_id, score (null = bỏ điểm), feedback }]
  setGrades: (id, grades) => eduSend("PUT", `/assignments/${enc(id)}/grades`, { grades }, "chấm điểm"),
  acceptAI: (id, ownerIds = null) => eduSend("POST", `/assignments/${enc(id)}/accept-ai`, { owner_ids: ownerIds }, "nhận điểm AI"),
  // body { owner_ids?, regrade?, model?, runtime? } => { queued: [owner_id], model }
  aiGrade: (id, body = {}) => eduSend("POST", `/assignments/${enc(id)}/ai-grade`, body, "chấm AI"),
  rubricTemplates: () => eduSend("GET", "/rubric-templates", undefined, "truy vấn mẫu tiêu chí chấm"),
  // { manage, weights, components: [{ id, label, weight }], assignments: [cột], rows: [{ owner_id, lab, cells: { [id]: { score,
  //   state } }, components: { th: { score, source, note } ... }, process, total }], names? }
  gradebook: (code) => eduSend("GET", `/classes/${enc(code)}/gradebook`, undefined, "truy vấn bảng điểm"),
  // body { term_id, course_id, owner_id, component, score (null = bỏ nhập đè), note }
  setComponent: (body) => eduSend("PUT", "/grades", body, "nhập điểm thành phần"),
  // ---------------- Thi / Kiểm tra (M6)
  // GV / người quản lý môn: { manage: true, exams: [{ id, title, kind (file|quiz), component, max_score, weight, class_codes,
  //   start_at, end_at, grace_minutes, room, allowed_ips, proctors, require_checkin, quiz_options, variants: [{ code, paper,
  //   questions, total }], status (draft|scheduled|closed), phase, scores_published, started, submitted, graded, checked_in }] }
  // SV: { manage: false, your_ip, exams: [{ ..., phase, start_reason, submit_reason, attempt: { variant, started_at,
  //   checked_in, files, text, answers, attempt, submitted_at, late, paper, questions, score, feedback, graded } | null }] }
  exams: (code) => eduSend("GET", `/classes/${enc(code)}/exams`, undefined, "truy vấn ca thi"),
  proctoring: () => eduSend("GET", "/exams/proctoring", undefined, "truy vấn ca coi thi"),
  exam: (id) => eduSend("GET", `/exams/${enc(id)}`, undefined, "truy vấn ca thi"),
  createExam: (body) => eduSend("POST", "/exams", body, "tạo ca thi"),
  updateExam: (id, patch) => eduSend("PATCH", `/exams/${enc(id)}`, patch, "cập nhật ca thi"),
  deleteExam: (id, force = false) => eduSend("DELETE", `/exams/${enc(id)}${force ? "?force=true" : ""}`, undefined, "xóa ca thi"),
  // Thêm / thay mã đề: tệp đề (thay toàn bộ khi chọn tệp mới), đáp án trắc nghiệm (nội dung hoặc tệp .asw / .txt)
  setVariant: (id, code, files, keyText, keyFile) => {
    const form = new FormData();
    form.append("code", code);
    [...(files || [])].forEach(f => form.append("files", f));
    if (keyText) form.append("key_text", keyText);
    if (keyFile) form.append("key_file", keyFile);
    return stepUpSend(`/api/edu/exams/${enc(id)}/variants`, "POST", form, "cập nhật mã đề", { form: true });
  },
  removeVariant: (id, code) => eduSend("DELETE", `/exams/${enc(id)}/variants/${enc(code)}`, undefined, "xóa mã đề"),
  startExam: (id) => eduSend("POST", `/exams/${enc(id)}/start`, undefined, "bắt đầu làm bài thi"),
  // answers: { "Q.1": ["A"], ... } (trắc nghiệm); keepFiles: nộp lại giữ tệp đã nộp
  submitExam: (id, { files, text = "", answers = {}, keepFiles = false } = {}) => {
    const form = new FormData();
    [...(files || [])].forEach(f => form.append("files", f));
    form.append("text", text || "");
    form.append("answers", JSON.stringify(answers || {}));
    form.append("keep_files", keepFiles ? "true" : "false");
    return stepUpSend(`/api/edu/exams/${enc(id)}/submit`, "POST", form, "nộp bài thi", { form: true });
  },
  // { manage (GV: có bài làm, điểm), exam, rows: [{ owner_id, outside, attempt: {...} | null }], names }
  attendance: (id) => eduSend("GET", `/exams/${enc(id)}/attendance`, undefined, "truy vấn danh sách dự thi"),
  checkin: (id, ownerIds, undo = false, note = "") => eduSend("POST", `/exams/${enc(id)}/checkin`, { owner_ids: ownerIds, undo, note }, "điểm danh dự thi"),
  setExamGrades: (id, grades) => eduSend("PUT", `/exams/${enc(id)}/grades`, { grades }, "chấm điểm thi"),
  // source quiz: điểm phiếu quy về thang ca thi; ai: điểm AI
  acceptExam: (id, source, ownerIds = null) => eduSend("POST", `/exams/${enc(id)}/accept`, { source, owner_ids: ownerIds }, "nhận điểm tự chấm"),
  aiGradeExam: (id, body = {}) => eduSend("POST", `/exams/${enc(id)}/ai-grade`, body, "chấm AI bài thi"),
  // ---------------- Tốt nghiệp (M7)
  // { settings: { grad_course_ids, intern_course_ids, specs, criteria: [{ key, label, weight }], council_weight, mentor_weight,
  //   midterm_slots: [{ id, start_at, end_at, room, capacity }], reg_start, reg_end, results_published }, manage, reg_open,
  //   student: { classes, thesis } | null, mentoring: [hồ sơ], councils_member: [{ ...Hội đồng, theses }],
  //   managed: { classes (null = cả HK), theses, candidates: [{ owner_id, class_code }], councils } | null, names }
  // Hồ sơ: { id, owner_id, class_code, spec, title, summary, mentor_id, co_mentor_id, mentor_status, mentor_note, council,
  //   council_id, midterm_slot, files, mentor_score, mentor_comment, marks: { GV: { criteria, score, note } }, council_score,
  //   final_score, eligibility }
  graduation: (term) => eduSend("GET", `/graduation/${enc(term)}`, undefined, "truy vấn Tốt nghiệp"),
  gradSettings: (term, body) => eduSend("PUT", `/graduation/${enc(term)}/settings`, body, "cấu hình Tốt nghiệp"),
  proposeThesis: (term, body) => eduSend("POST", `/graduation/${enc(term)}/thesis`, body, "đề xuất đề tài Tốt nghiệp"),
  createThesis: (term, body) => eduSend("POST", `/graduation/${enc(term)}/theses`, body, "tạo hồ sơ Tốt nghiệp"),
  updateThesis: (id, patch) => eduSend("PATCH", `/theses/${enc(id)}`, patch, "cập nhật hồ sơ Tốt nghiệp"),
  deleteThesis: (id) => eduSend("DELETE", `/theses/${enc(id)}`, undefined, "xóa hồ sơ Tốt nghiệp"),
  mentorDecision: (id, accept, note = "") => eduSend("POST", `/theses/${enc(id)}/decision`, { accept, note }, "duyệt hướng dẫn"),
  chooseMidterm: (id, slot) => eduSend("POST", `/theses/${enc(id)}/midterm`, { slot }, "đăng ký Bảo vệ giữa kỳ"),
  mentorScore: (id, score, comment = "") => eduSend("PUT", `/theses/${enc(id)}/mentor-score`, { score, comment }, "chấm điểm GVHD"),
  councilMark: (id, criteria, note = "", memberId = null) => eduSend("PUT", `/theses/${enc(id)}/marks`, { criteria, note, member_id: memberId }, "chấm điểm Hội đồng"),
  thesisFiles: (id, files) => {
    const form = new FormData();
    [...files].forEach(f => form.append("files", f));
    return stepUpSend(`/api/edu/theses/${enc(id)}/files`, "POST", form, "tải tệp hồ sơ", { form: true });
  },
  removeThesisFile: (id, name) => eduSend("DELETE", `/theses/${enc(id)}/files/${enc(name)}`, undefined, "xóa tệp hồ sơ"),
  createCouncil: (term, body) => eduSend("POST", `/graduation/${enc(term)}/councils`, body, "tạo Hội đồng"),
  updateCouncil: (id, patch) => eduSend("PATCH", `/councils/${enc(id)}`, patch, "cập nhật Hội đồng"),
  deleteCouncil: (id) => eduSend("DELETE", `/councils/${enc(id)}`, undefined, "xóa Hội đồng"),
  // ---------------- Thực tập (M7)
  // { intern_course_ids, manage, programs: [{ id, code, name, host, description, duration, cost, url, mentors, capacity,
  //   status, accepted, applied }], student: { classes, internships } | null, mentoring: [hồ sơ, không có điểm],
  //   managed: { classes (null = cả HK), internships } | null, names }
  internships: (term) => eduSend("GET", `/internships/${enc(term)}`, undefined, "truy vấn Thực tập"),
  createProgram: (term, body) => eduSend("POST", `/internships/${enc(term)}/programs`, body, "tạo Xưởng thực tập"),
  updateProgram: (id, patch) => eduSend("PATCH", `/intern-programs/${enc(id)}`, patch, "cập nhật Xưởng thực tập"),
  deleteProgram: (id) => eduSend("DELETE", `/intern-programs/${enc(id)}`, undefined, "xóa Xưởng thực tập"),
  applyInternship: (term, body) => eduSend("POST", `/internships/${enc(term)}/apply`, body, "đăng ký thực tập"),
  withdrawInternship: (id) => eduSend("POST", `/internships/${enc(id)}/withdraw`, undefined, "rút đăng ký thực tập"),
  internDecision: (id, accept, note = "") => eduSend("POST", `/internships/${enc(id)}/decision`, { accept, note }, "duyệt thực tập"),
  companyReview: (id, confirmed, note) => eduSend("POST", `/internships/${enc(id)}/company`, { confirmed, note }, "nhận xét thực tập"),
  gradeInternship: (id, score, feedback = "") => eduSend("PUT", `/internships/${enc(id)}/grade`, { score, feedback }, "chấm thực tập"),
  publishInternships: (term, classCode, published) => eduSend("POST", `/internships/${enc(term)}/publish`, { class_code: classCode, published }, "công bố điểm thực tập"),
  internFiles: (id, files) => {
    const form = new FormData();
    [...files].forEach(f => form.append("files", f));
    return stepUpSend(`/api/edu/internships/${enc(id)}/files`, "POST", form, "tải báo cáo thực tập", { form: true });
  },
  removeInternFile: (id, name) => eduSend("DELETE", `/internships/${enc(id)}/files/${enc(name)}`, undefined, "xóa báo cáo thực tập"),
  // DevOps Lab (M8): { admin, ended, servers, options: [{ course_id, course_name, servers }], containers, managed, passcode_hint }
  devops: (term) => eduSend("GET", `/devops${eduQuery({ term })}`, undefined, "truy vấn DevOps Lab"),
  buildDevops: (body) => eduSend("POST", "/devops/build", body, "xây DevOps"),
  refreshDevops: (id) => eduSend("POST", `/devops/containers/${enc(id)}/refresh`, {}, "kiểm tra DevOps"),
  removeDevops: (id) => eduSend("DELETE", `/devops/containers/${enc(id)}`, undefined, "xóa DevOps"),
  devopsCourse: (term, course, refresh = false) => eduSend("GET", `/devops/course/${enc(term)}/${enc(course)}${refresh ? "?refresh=1" : ""}`, undefined, "truy vấn DevOps của môn"),
  devopsAssign: (term, course, serverIds) => eduSend("PUT", `/devops/course/${enc(term)}/${enc(course)}/servers`, { server_ids: serverIds }, "gán máy chủ DevOps"),
  devopsBulkBuild: (term, course, serverId, ownerIds) => eduSend("POST", `/devops/course/${enc(term)}/${enc(course)}/build`, { server_id: serverId, owner_ids: ownerIds }, "xây DevOps cho SV"),
  devopsBulkRemove: (term, course, serverId, ownerIds) => eduSend("POST", `/devops/course/${enc(term)}/${enc(course)}/remove`, { server_id: serverId, owner_ids: ownerIds }, "xóa DevOps của SV"),
  devopsServers: () => eduSend("GET", "/devops/servers", undefined, "truy vấn máy chủ Lab"),
  createDevopsServer: (id, body) => eduSend("POST", `/devops/servers/${enc(id)}`, body, "thêm máy chủ Lab"),
  updateDevopsServer: (id, body) => eduSend("PATCH", `/devops/servers/${enc(id)}`, body, "sửa máy chủ Lab"),
  deleteDevopsServer: (id) => eduSend("DELETE", `/devops/servers/${enc(id)}`, undefined, "xóa máy chủ Lab"),
  checkDevopsServer: (id) => eduSend("POST", `/devops/servers/${enc(id)}/check`, {}, "kiểm tra máy chủ Lab"),
  refreshDevopsServer: (id) => eduSend("POST", `/devops/servers/${enc(id)}/refresh`, {}, "kiểm tra DevOps trên máy chủ"),
  devopsStale: () => eduSend("GET", "/devops/stale", undefined, "truy vấn DevOps của HK đã kết thúc"),
  removeStaleDevops: (ids) => eduSend("POST", "/devops/stale/remove", { ids }, "xóa DevOps của HK đã kết thúc"),
  // Lưu trữ AI-LMS (M9, chỉ đọc): { roots: [{ area, path, course_id, course_name, label }] }
  archive: () => eduSend("GET", "/archive", undefined, "truy vấn Lưu trữ AI-LMS"),
  archiveList: (area, path) => eduSend("GET", `/archive/list${eduQuery({ area, path })}`, undefined, "truy vấn Lưu trữ AI-LMS"),
  archiveFileUrl: (area, path) => `/archive/file${eduQuery({ area, path })}`,
  // Tải tệp (đề / bài nộp / bảng điểm CSV) qua phiên đăng nhập rồi lưu về máy
  download: async (path, filename) => {
    const res = await stepUpSend(`/api/edu${path}`, "GET", undefined, "tải tệp", { raw: true });
    if (!(res instanceof Response)) return res;
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { status: "SUCCESS" };
  },
};

/**
 * Metadata cho Kho Dữ liệu - /api/data/metadata. Mọi loại tệp (văn bản, ảnh, âm thanh, video...) có metadata riêng, lưu cạnh
 * tệp trong Kho; quyền theo quyền Kho (đọc: xem, tìm; quản trị: sửa, xóa). Mẫu metadata: Quản trị viên của Tổ chức.
 */
const metaQuery = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")).toString();
const metaSend = async (method, path, body, label) => {
  try {
    const response = await authFetch(`${gatewayUrl()}/api/data/metadata${path}`, {
      method,
      headers: getAuthHeaders(),
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return await parseResponse(response);
  } catch (error) {
    console.error(`[iThunder API] Lỗi ${label}:`, error);
    return { status: "FAIL", detail: "Không thể kết nối AI Gateway. Hãy thử lại!" };
  }
};
export const dataMetaAPI = {
  // { templates: [{ key, name, description, stores, fields: [{ key, label, type, required, options, dc }], builtin,
  //   overrides_builtin }], default (khi có domain), can_manage, field_types, dc_elements }
  templates: (domain = "") => metaSend("GET", `/templates?${metaQuery({ domain })}`, undefined, "truy vấn mẫu metadata"),
  createTemplate: (body) => metaSend("POST", "/templates", body, "tạo mẫu metadata"),
  updateTemplate: (key, body) => metaSend("PUT", `/templates/${encodeURIComponent(key)}`, body, "lưu mẫu metadata"),
  deleteTemplate: (key) => metaSend("DELETE", `/templates/${encodeURIComponent(key)}`, undefined, "xóa mẫu metadata"),
  // { path, name, permission, metadata: { template, fields: [{ key, label, type, value, dc, custom }], created_*, updated_* } | null,
  //   technical: { size, mime, modified, sha256, pages, width, height, duration_seconds... }, default_template }
  get: (domain, path) => metaSend("GET", `?${metaQuery({ domain, path })}`, undefined, "đọc metadata"),
  // body: { template, values: { khóa trường: giá trị }, extra: [{ label, value }] }
  save: (domain, path, body) => metaSend("PUT", `?${metaQuery({ domain, path })}`, body, "lưu metadata"),
  remove: (domain, path) => metaSend("DELETE", `?${metaQuery({ domain, path })}`, undefined, "xóa metadata"),
  // { results: [{ domain, display_name, path, name, template, title, fields, updated_by, updated_at }] }; domain trống: mọi kho
  search: ({ q = "", domain = "", template = "", limit = 50 } = {}) =>
    metaSend("GET", `/search?${metaQuery({ q, domain, template, limit })}`, undefined, "tìm theo metadata"),
  reindex: (domain) => metaSend("POST", `/reindex?${metaQuery({ domain })}`, undefined, "lập lại chỉ mục metadata"),
  // Dublin Core XML => { status: "SUCCESS", blob } hoặc lỗi
  exportDublinCore: async (domain, path) => {
    try {
      const response = await authFetch(`${gatewayUrl()}/api/data/metadata/export?${metaQuery({ domain, path })}`, {
        headers: { "Authorization": `Bearer ${localStorage.getItem("tara_token") || ""}` }
      });
      if (!response.ok) return await parseResponse(response);
      return { status: "SUCCESS", blob: await response.blob() };
    } catch (error) {
      console.error("[iThunder API] Lỗi xuất Dublin Core:", error);
      return { status: "FAIL", detail: "Không thể kết nối AI Gateway. Hãy thử lại!" };
    }
  },
};
