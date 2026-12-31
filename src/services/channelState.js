/**
 * Kết nối bảo mật qua Contact Point (ứng dụng Windows, Linux, Android): bộ kết nối nằm ở src-tauri/secure-channel, mở một địa chỉ http://127.0.0.1:<cổng>/<mã>
 * dùng thay cho địa chỉ AI Gateway. Tệp này chỉ giữ trạng thái; xin và gia hạn chứng thư ở auth/secureChannel.js.
 * Song song với HTTPS: kênh chưa nối, bị đứt hoặc không dùng được thì yêu cầu đi thẳng HTTPS như trước. Riêng thao tác quản trị khi Tổ chức
 * đặt chế độ Tăng cường, và mọi yêu cầu ở chế độ Đóng, thì không: xem gatewayMode.js.
 */
import { useSyncExternalStore } from "react";
import { CHANNEL_ONLY, refusal, refuseDirect } from "./gatewayMode";

const PROBE_MS = 8000, RETRY_PROBE_MS = 60000, FAILED_PROBE_MS = 5000, READY_WAIT_MS = 15000;
const IDLE = { gateway: "", url: "", up: false, stage: null, contact_point: "", user: "", renew: true, error: "" };

let status = IDLE;
let lastSeq = 0;             // số thứ tự lớn nhất đã nhận từ bộ kết nối
let usable = false;          // đã gọi thử được AI Gateway qua kênh hiện tại
let probing = 0;
let retryTimer = null;
let listening = null;
let problem = "";            // lý do chưa có kết nối bảo mật mà chờ thêm cũng không được, để báo ở chế độ Đóng
const listeners = new Set();

const isAndroid = () => window.Capacitor?.getPlatform?.() === "android" && Boolean(window.Capacitor.isPluginAvailable?.("SecureChannel"));
const isDesktop = () => Boolean(window.__TAURI_INTERNALS__) && /Windows|Linux/.test(navigator.userAgent);
export const channelSupported = () => typeof window !== "undefined" && (isDesktop() || isAndroid());
let plugin = null;           // Android: SecureChannelPlugin.java. Bọc trong mảng: đối tượng của Capacitor có "then" giả nên không await được
const androidPlugin = async () => (plugin ||= [(await import("@capacitor/core")).registerPlugin("SecureChannel")]);
export const invokeChannel = async (command, args) => {
  if (!isAndroid()) return (await import("@tauri-apps/api/core")).invoke(command, args);
  const [channel] = await androidPlugin();
  return (await channel.call({ command, args: args || {} })).value;
};

const hasToken = () => { try { return Boolean(localStorage.getItem("tara_token")); } catch { return false; } };
// Người đang đăng nhập (App.jsx ghi tara_user cùng lúc với tara_token)
export const currentUser = () => { try { return String(JSON.parse(localStorage.getItem("tara_user") || "null")?.userId ?? ""); } catch { return ""; } };
const notify = () => listeners.forEach(fn => fn());
export const onChannelChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const channelStatus = () => status;
export const setChannelProblem = (text) => { if (problem !== text) { problem = text; notify(); } };

// Địa chỉ của kênh cho AI Gateway này khi kênh đã gọi thử được, '' khi phải đi HTTPS thẳng
export const channelAddress = (gateway) => (usable && status.up && gateway && status.gateway === gateway ? status.url : "");
// Dùng cho mọi API. Đã có phiên đăng nhập thì chỉ dùng chặng làm việc với chứng thư của chính người đó (máy dùng chung), chưa có thì đi
// HTTPS thẳng tới khi xin xong. Chặng đăng nhập chỉ tới được các API trước khi đăng nhập.
export const channelUrl = (gateway) => (!hasToken() || (status.stage === "work" && status.user === currentUser()) ? channelAddress(gateway) : "");

// Nhãn "Kết nối bảo mật": các yêu cầu tới AI Gateway đang hiển thị thật sự đi qua Contact Point (kênh có thể còn mở tới AI Gateway trước đó)
export const useChannelActive = (gateway) => useSyncExternalStore(onChannelChange, () => Boolean(channelUrl(gateway)));

// Kênh nối được chưa chắc dùng được: nginx của AI Gateway tắt, chứng chỉ HTTPS lạ, hoặc WebView chặn gọi 127.0.0.1
async function probe() {
  const run = ++probing, { url, gateway } = status;
  clearTimeout(retryTimer);
  let ok = false, revoked = "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_MS);
  try {
    const r = await fetch(`${url}/api/org/info`, { signal: controller.signal });
    const data = await r.json();
    ok = r.ok && Boolean(data?.org_id);
    if (r.status === 403 && data?.code === "CHANNEL_REVOKED") revoked = data.message || "Thiết bị hoặc tệp mời đã bị thu hồi.";
  } catch { /* đi HTTPS thẳng */ } finally { clearTimeout(timer); }
  if (run !== probing || !status.up || status.gateway !== gateway) return;
  if (revoked) { setChannelProblem(revoked); await forgetChannel(gateway); return; }   // secureChannel.js xin khóa mới khi đang có phiên đăng nhập
  usable = ok;
  if (ok) problem = "";
  if (!ok) {
    console.warn("[Secure Channel] Kênh đã nối nhưng chưa gọi được AI Gateway, dùng HTTPS.");
    retryTimer = setTimeout(probe, RETRY_PROBE_MS);
  }
  notify();
}

export function applyChannelStatus(next) {
  if (next.seq) {
    if (next.seq < lastSeq) return;      // kết quả lệnh và sự kiện tới bằng hai đường: bỏ bản cũ
    lastSeq = next.seq;
  }
  const before = status;
  status = { ...IDLE, ...next };
  const same = before.up && status.up && before.url === status.url && before.stage === status.stage && before.contact_point === status.contact_point;
  if (!same) {
    usable = false;
    probing++;
    clearTimeout(retryTimer);
    if (status.up) probe();
  }
  notify();
}

const listen = () => (listening ||= isAndroid()
  ? androidPlugin().then(([channel]) => channel.addListener("status", applyChannelStatus))
  : import("@tauri-apps/api/event").then(({ listen }) => listen("secure-channel", (e) => applyChannelStatus(e.payload))));

/** Mở kênh cho AI Gateway này nếu máy đã được cấp chứng thư; chờ tối đa waitMs tới khi dùng được, không được thì đi HTTPS thẳng. */
export async function startChannel(gateway, waitMs = 0) {
  if (!channelSupported() || !/^https:/i.test(gateway || "")) return;
  const deadline = Date.now() + waitMs;
  const opening = (async () => {
    try {
      await listen();
      applyChannelStatus(await invokeChannel("channel_start", { gateway }));
      return true;
    } catch (error) {
      console.warn("[Secure Channel] Không mở được bộ kết nối:", error);
      return false;
    }
  })();
  // Linux có thể đang hỏi mật khẩu kho khóa: không giữ màn hình mở ứng dụng lâu hơn waitMs
  if (!(await (waitMs ? Promise.race([opening, new Promise(resolve => setTimeout(resolve, waitMs))]) : opening))) return;
  // Hết việc phải chờ: dùng được rồi, chưa có chứng thư, hoặc đã thử hết các Contact Point mà không nối được
  const settled = () => channelAddress(gateway) || !status.url || (!status.up && status.error);
  if (!waitMs || settled()) return;
  await new Promise(resolve => {
    const done = () => { off(); clearTimeout(timer); resolve(); };
    const off = onChannelChange(() => { if (settled()) done(); });
    const timer = setTimeout(done, Math.max(0, deadline - Date.now()));
  });
}

export async function stopChannel() {
  if (!status.gateway) return;
  applyChannelStatus(IDLE);
  await invokeChannel("channel_stop").catch(() => {});
}

// Khóa kênh đã bị thu hồi: bỏ khóa, lần đăng nhập sau xin khóa mới
export async function forgetChannel(gateway) {
  if (status.gateway === gateway) applyChannelStatus(IDLE);
  await invokeChannel("channel_forget", { gateway }).catch(() => {});
}

/**
 * Đọc tệp mời do Quản trị viên cấp; apply: lưu vào máy. Trả { gateway, org_id, org_name }, ném lỗi có lời giải thích khi tệp không dùng được.
 * Xong thì nối tới gateway như khi nhập địa chỉ: máy chưa có chứng thư nào vẫn vào được phần đăng nhập, đăng ký.
 */
export async function openInvite(text, apply) {
  const info = await invokeChannel("channel_invite", { text, apply });
  if (apply) {
    problem = "";
    if (status.gateway === info.gateway) applyChannelStatus(IDLE);
  }
  return info;
}

// Chế độ Đóng: kênh đang nối lại, hoặc vừa đăng nhập và đang xin chứng thư làm việc. Chờ thay vì báo lỗi ngay.
const connecting = (gateway) => !problem && status.gateway === gateway && Boolean(status.url);
function channelReady(gateway, signal) {
  return new Promise(resolve => {
    const done = () => { off(); clearTimeout(timer); signal?.removeEventListener("abort", done); resolve(channelUrl(gateway)); };
    const off = onChannelChange(() => { if (channelUrl(gateway) || !connecting(gateway)) done(); });
    const timer = setTimeout(done, READY_WAIT_MS);
    signal?.addEventListener("abort", done);
    if (channelUrl(gateway) || !connecting(gateway) || signal?.aborted) done();
  });
}

// Mọi yêu cầu đi thẳng HTTPS đều qua đây
const sendDirect = async (gateway, url, init) => {
  // Lần đầu chưa biết chế độ thì yêu cầu đọc dữ liệu vẫn gửi đi, và bị từ chối ở AI Gateway
  const refused = await refuseDirect(gateway, url, init, channelSupported()) || await fetch(url, init);
  if (refused.status !== 403 || !channelSupported()) return refused;
  if ((await refused.clone().json().catch(() => null))?.code !== CHANNEL_ONLY) return refused;
  const base = await channelReady(gateway, init?.signal);       // chưa làm gì ở AI Platform nên gửi qua kênh không bị làm hai lần
  if (base) return fetch(base + String(url).slice(gateway.length), init);
  if (problem) return refusal(CHANNEL_ONLY, problem);
  return status.gateway === gateway && status.url
    ? refusal(CHANNEL_ONLY, `Tổ chức chỉ nhận kết nối bảo mật hoặc mạng nội bộ, và kết nối bảo mật hiện chưa dùng được${status.error ? ` (${status.error})` : ""}. Hãy thử lại sau ít phút.`)
    : refused;
};

/**
 * fetch qua kênh có đường lùi. X-Sgw-Local: bộ kết nối chưa gửi gì tới AI Gateway nên gửi lại qua HTTPS không bị làm hai lần.
 * onRevoked(message): thiết bị đã bị thu hồi khi đang có phiên đăng nhập. target: AI Gateway đang dùng, khi url có thể là địa chỉ HTTPS của nó.
 */
export async function channelFetch(url, init, onRevoked, target) {
  const { url: base, gateway } = status;
  if (!base || !String(url).startsWith(`${base}/`)) return sendDirect(target, url, init);
  const direct = gateway + String(url).slice(base.length);
  const response = await fetch(url, init);
  if (response.status === 502 && response.headers.get("X-Sgw-Local") === "down") {
    if (usable && status.url === base) {      // yêu cầu và WebSocket kế tiếp đi HTTPS ngay, không chờ kênh hỏng thêm lần nữa
      usable = false;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => { if (status.up) probe(); }, FAILED_PROBE_MS);
      notify();
    }
    return sendDirect(gateway, direct, init);
  }
  if (response.status === 403) {
    const data = await response.clone().json().catch(() => null);
    if (data?.code === "CHANNEL_REVOKED") {
      await forgetChannel(gateway);
      if (!hasToken()) return sendDirect(gateway, direct, init);
      onRevoked?.(data.message);
    }
  }
  return response;
}
