/**
 * Chế độ truy cập do Tổ chức đặt ở AI Platform (GET /api/gateway/policy, AI Platform cũ không có API này).
 * Tăng cường ("enhanced"): thao tác quản trị chỉ đi qua kết nối bảo mật hoặc từ mạng nội bộ. Khi kết nối bảo mật không dùng được, ứng dụng KHÔNG
 * tự gửi các thao tác đó qua HTTPS như những yêu cầu khác: dừng lại và báo lý do, chưa có gì rời khỏi máy. AI Gateway và AI Platform cũng kiểm.
 * Đóng ("closed"): áp dụng như vậy cho MỌI yêu cầu, kể cả đăng nhập. Từ ngoài mạng nội bộ, chính câu hỏi chế độ cũng bị từ chối (CHANNEL_ONLY).
 */
const STORE_KEY = "tara_gateway_mode";      // chế độ đã biết của AI Gateway gần nhất: hỏi lại không được thì vẫn giữ, không coi là đã nới
const WAIT_MS = 5000, FRESH_MS = 5 * 60 * 1000, ABSENT_MS = 30 * 60 * 1000, FAILED_MS = 30 * 1000, SHUT_MS = 5 * 1000;
const PARALLEL = { mode: "parallel", rules: [], admin: true };
export const CHANNEL_ONLY = "CHANNEL_ONLY";

let known = { gateway: "", policy: null, until: 0 };
let asking = null;                          // { gateway, promise }: các yêu cầu cùng lúc dùng chung một lần hỏi

// [cửa, phương thức, mẫu] theo thứ tự xét của AI Platform; đường dẫn không khớp mẫu nào là việc thường ngày
function read(data) {
  if (data?.mode === "closed") return { mode: "closed", rules: [], open: data.access?.work === true };
  if (data?.mode !== "enhanced") return PARALLEL;
  const rules = data.door_order.flatMap(door => data.doors[door].map(r => [door, r.methods, new RegExp(r.path)]));
  return { mode: "enhanced", rules, admin: data.access?.admin === true };
}

function remembered(gateway) {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    return saved?.gateway === gateway ? read(saved.policy) : null;
  } catch { return null; }
}

function remember(gateway, data) {
  try {
    if (data?.mode === "closed") localStorage.setItem(STORE_KEY, JSON.stringify({ gateway, policy: { mode: "closed" } }));
    else if (data?.mode === "enhanced") {
      const { mode, door_order, doors } = data;       // không nhớ access: lần sau có thể đứng ở mạng khác
      localStorage.setItem(STORE_KEY, JSON.stringify({ gateway, policy: { mode, door_order, doors } }));
    } else if (JSON.parse(localStorage.getItem(STORE_KEY) || "null")?.gateway === gateway) localStorage.removeItem(STORE_KEY);
  } catch { /* trình duyệt chặn lưu trữ: hỏi lại ở lần mở sau */ }
}

async function ask(gateway) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WAIT_MS);
  try {
    const response = await fetch(`${gateway}/api/gateway/policy`, { signal: controller.signal, cache: "no-store" });
    if (response.status === 404) { remember(gateway, null); return [PARALLEL, ABSENT_MS]; }
    const data = await response.json();
    if (response.status === 403 && data?.code === CHANNEL_ONLY) {
      const shut = { mode: "closed" };
      remember(gateway, shut);
      return [read(shut), SHUT_MS];
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (!data?.doors) throw new Error("không phải danh sách cửa");
    const policy = read(data);
    remember(gateway, data);
    return [policy, FRESH_MS];
  } catch {
    return [remembered(gateway) || PARALLEL, FAILED_MS];
  } finally { clearTimeout(timer); }
}

function load(gateway) {
  if (asking?.gateway === gateway) return asking.promise;
  const promise = ask(gateway).then(([policy, ms]) => {
    known = { gateway, policy, until: Date.now() + ms };
    return policy;
  }).finally(() => { if (asking?.promise === promise) asking = null; });
  asking = { gateway, promise };
  return promise;
}

function doorOf(policy, method, path) {
  const rule = policy.rules.find(([, methods, pattern]) => (methods.includes("*") || methods.includes(method)) && pattern.test(path));
  return rule ? rule[0] : "work";
}

export const refusal = (code, message) => new Response(JSON.stringify({ status: "ERROR", code, detail: { code, message }, message }),
  { status: 403, headers: { "Content-Type": "application/json" } });

const shutReason = (hasApp) => (hasApp
  ? "Tổ chức chỉ nhận kết nối bảo mật hoặc mạng nội bộ, và máy này chưa có kết nối bảo mật. Hãy mở tệp mời do Quản trị viên của Tổ chức cấp (nút Dùng tệp mời ở trang Đăng nhập)."
  : "Tổ chức chỉ nhận kết nối bảo mật hoặc mạng nội bộ. Hãy dùng ứng dụng AI Workspace cho Windows, Linux hoặc Android kèm tệp mời do Quản trị viên cấp, hoặc làm từ mạng nội bộ.");

const reason = (hasApp) => (hasApp
  ? "Chưa gửi thao tác: Tổ chức chỉ cho phép quản trị qua kết nối bảo mật hoặc mạng nội bộ, và kết nối bảo mật hiện chưa dùng được. Hãy thử lại sau ít phút."
  : "Chưa gửi thao tác: Tổ chức chỉ cho phép quản trị qua kết nối bảo mật hoặc mạng nội bộ. Hãy dùng ứng dụng AI Workspace có nhãn \"Kết nối bảo mật\", hoặc làm từ mạng nội bộ.");

/**
 * Gọi trước khi gửi thẳng qua HTTPS (không qua kết nối bảo mật). Trả null khi được gửi; ngược lại trả phản hồi 403 CHANNEL_REQUIRED hoặc CHANNEL_ONLY, cùng dạng với
 * AI Platform, để nơi gọi báo lỗi như thường. hasApp: ứng dụng này có bộ kết nối bảo mật.
 */
export async function refuseDirect(gateway, url, init, hasApp) {
  const base = `${gateway}/`;
  if (!gateway || !String(url).startsWith(base)) return null;
  const method = String(init?.method || "GET").toUpperCase();
  let path;
  try {
    const { pathname } = new URL(url);        // đã rút gọn ./ và ../ như khi gửi đi
    path = decodeURIComponent(pathname).slice(new URL(base).pathname.length - 1);
  } catch { return null; }
  if (!path.startsWith("/api/")) return null;
  let policy = known.gateway === gateway && Date.now() < known.until ? known.policy : null;
  let current = Boolean(policy);              // vừa hỏi xong, không phải bản đã nhớ
  if (!policy) {
    const loading = load(gateway);
    // Đọc dữ liệu thì không chờ: không làm chậm lúc mở ứng dụng, và không mang nội dung gì đi
    policy = method === "GET" ? remembered(gateway) : await loading;
    current = method !== "GET";
  }
  if (policy?.mode === "closed") {
    if (!current) policy = await load(gateway);
    if (policy.mode === "closed") return policy.open ? null : refusal(CHANNEL_ONLY, shutReason(hasApp));
  }
  if (policy?.mode !== "enhanced" || doorOf(policy, method, path) !== "admin") return null;
  // Hỏi lại ngay lúc này: máy có thể vừa đổi mạng, Tổ chức có thể vừa đổi chế độ
  policy = await load(gateway);
  if (policy.mode !== "enhanced" || doorOf(policy, method, path) !== "admin" || policy.admin) return null;
  return refusal("CHANNEL_REQUIRED", reason(hasApp));
}
