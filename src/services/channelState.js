/**
 * Kết nối bảo mật qua Contact Point (ứng dụng Windows): bộ kết nối nằm ở src-tauri/secure-channel, mở một địa chỉ http://127.0.0.1:<cổng>/<mã>
 * dùng thay cho địa chỉ AI Gateway. Tệp này chỉ giữ trạng thái; xin và gia hạn chứng thư ở auth/secureChannel.js.
 * Song song với HTTPS: kênh chưa nối, bị đứt hoặc không dùng được thì yêu cầu đi thẳng HTTPS như trước.
 */
import { useSyncExternalStore } from "react";

const PROBE_MS = 8000, RETRY_PROBE_MS = 60000;
const IDLE = { gateway: "", url: "", up: false, stage: null, contact_point: "", renew: true, error: "" };

let status = IDLE;
let usable = false;          // đã gọi thử được AI Gateway qua kênh hiện tại
let probing = 0;
let retryTimer = null;
let listening = null;
const listeners = new Set();

export const channelSupported = () => typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__) && /Windows/.test(navigator.userAgent);
export const invokeChannel = async (command, args) => (await import("@tauri-apps/api/core")).invoke(command, args);

const hasToken = () => { try { return Boolean(localStorage.getItem("tara_token")); } catch { return false; } };
const notify = () => listeners.forEach(fn => fn());
export const onChannelChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const channelStatus = () => status;

// Địa chỉ của kênh cho AI Gateway này khi kênh đã gọi thử được, '' khi phải đi HTTPS thẳng
export const channelAddress = (gateway) => (usable && status.up && gateway && status.gateway === gateway ? status.url : "");
// Dùng cho mọi API. Chặng đăng nhập chỉ tới được các API trước khi đăng nhập: đã có phiên thì đi thẳng cho tới khi gia hạn xong
export const channelUrl = (gateway) => (status.stage === "work" || !hasToken() ? channelAddress(gateway) : "");

// Nhãn "Kết nối bảo mật": các yêu cầu đang thật sự đi qua Contact Point
export const useChannelActive = () => useSyncExternalStore(onChannelChange, () => Boolean(channelUrl(status.gateway)));

// Kênh nối được chưa chắc dùng được: nginx của AI Gateway tắt, chứng chỉ HTTPS lạ, hoặc WebView chặn gọi 127.0.0.1
async function probe() {
  const run = ++probing, { url, gateway } = status;
  clearTimeout(retryTimer);
  let ok = false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_MS);
  try {
    const r = await fetch(`${url}/api/org/info`, { signal: controller.signal });
    ok = r.ok && Boolean((await r.json())?.org_id);
  } catch { /* đi HTTPS thẳng */ } finally { clearTimeout(timer); }
  if (run !== probing || !status.up || status.gateway !== gateway) return;
  usable = ok;
  if (!ok) {
    console.warn("[Secure Channel] Kênh đã nối nhưng chưa gọi được AI Gateway, dùng HTTPS.");
    retryTimer = setTimeout(probe, RETRY_PROBE_MS);
  }
  notify();
}

export function applyChannelStatus(next) {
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

const listen = () => (listening ||= import("@tauri-apps/api/event").then(({ listen }) => listen("secure-channel", (e) => applyChannelStatus(e.payload))));

/** Mở kênh cho AI Gateway này nếu máy đã được cấp chứng thư; chờ tối đa waitMs tới khi dùng được, không được thì đi HTTPS thẳng. */
export async function startChannel(gateway, waitMs = 0) {
  if (!channelSupported() || !/^https:/i.test(gateway || "")) return;
  try {
    await listen();
    applyChannelStatus(await invokeChannel("channel_start", { gateway }));
  } catch (error) {
    console.warn("[Secure Channel] Không mở được bộ kết nối:", error);
    return;
  }
  if (!waitMs || !status.url || channelAddress(gateway)) return;
  await new Promise(resolve => {
    const done = () => { off(); clearTimeout(timer); resolve(); };
    const off = onChannelChange(() => { if (channelAddress(gateway)) done(); });
    const timer = setTimeout(done, waitMs);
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
 * fetch qua kênh có đường lùi. X-Sgw-Local: bộ kết nối chưa gửi gì tới AI Gateway nên gửi lại qua HTTPS không bị làm hai lần.
 * onRevoked(message): thiết bị đã bị thu hồi khi đang có phiên đăng nhập.
 */
export async function channelFetch(url, init, onRevoked) {
  const { url: base, gateway } = status;
  if (!base || !String(url).startsWith(`${base}/`)) return fetch(url, init);
  const direct = gateway + String(url).slice(base.length);
  const response = await fetch(url, init);
  if (response.status === 502 && response.headers.get("X-Sgw-Local") === "down") return fetch(direct, init);
  if (response.status === 403) {
    const data = await response.clone().json().catch(() => null);
    if (data?.code === "CHANNEL_REVOKED") {
      await forgetChannel(gateway);
      if (!hasToken()) return fetch(direct, init);
      onRevoked?.(data.message);
    }
  }
  return response;
}
