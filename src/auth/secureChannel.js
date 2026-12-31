// Xin và gia hạn chứng thư kết nối bảo mật (AI Platform: /api/channel). Khóa kênh do bộ kết nối giữ, giao diện chỉ chuyển chữ ký.
// Điều kiện: AI Platform bật secure_channel, đã đăng nhập, thiết bị đã đăng ký FaceID. Thiếu điều kiện nào thì vẫn dùng HTTPS như trước.
import iThunderAPI, { gatewayAPI, gatewayKind } from '../services/api';
import { channelAddress, channelFetch, channelStatus, channelSupported, currentUser, forgetChannel, invokeChannel, onChannelChange, setChannelProblem, startChannel, stopChannel } from '../services/channelState';
import { signWithDeviceKey } from './deviceKey';

const CHECK_MS = 10 * 60 * 1000, BOOT_WAIT_MS = 4000, RETRY_MS = 2 * 60 * 1000;
let running = null;
let declined = '';   // phiên đăng nhập mà AI Platform đã trả lời là thiết bị chưa đủ điều kiện: không hỏi lại

// Ở chế độ Đóng người dùng thấy lý do này; các chế độ khác vẫn dùng HTTPS
const PROBLEMS = {
  NO_DEVICE_KEY: 'Thiết bị này chưa đăng ký FaceID nên chưa có kết nối bảo mật. Hãy đăng xuất rồi đăng nhập lại và quét FaceID.',
  CHANNEL_DEVICE_INACTIVE: 'Thiết bị này chưa đăng ký FaceID hoặc đã bị thu hồi nên chưa có kết nối bảo mật. Hãy đăng nhập lại và quét FaceID, hoặc liên hệ Quản trị viên.',
  CHANNEL_FORBIDDEN: 'Vai trò của bạn chưa được dùng kết nối bảo mật. Hãy liên hệ Quản trị viên.',
  CHANNEL_INVITE_USED: 'Tệp mời đã được dùng trên thiết bị khác. Hãy xin Quản trị viên tệp mời mới.',
};

const currentToken = () => { try { return localStorage.getItem('tara_token') || ''; } catch { return ''; } };

async function post(gateway, path, body, token) {
  const response = await channelFetch(`${channelAddress(gateway) || gateway}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, code: data?.detail?.code || data?.code || '', data };
}

async function requestCertificate(gateway, token) {
  const challenge = await post(gateway, '/api/channel/challenge', {}, token);
  if (!challenge.ok) return challenge.code || 'ERROR';
  const { nonce, org_id: org, user_id: user } = challenge.data;
  const key = await invokeChannel('channel_key', { gateway });
  const device = await signWithDeviceKey(gateway, `iThunder-Channel:v1:${org}:${user}:${nonce}:${key.channel_id}`);
  if (!device) return 'NO_DEVICE_KEY';
  const signature = await invokeChannel('channel_sign', { gateway, org, user: String(user), nonce });
  const res = await post(gateway, '/api/channel/certificate', {
    nonce, channel_key: key.channel_key, channel_signature: signature, device_key: device.publicKey, device_signature: device.signature
  }, token);
  if (!res.ok) return res.code || 'ERROR';
  if (gatewayAPI.current() !== gateway || currentToken() !== token) return 'CHANGED';   // vừa đổi AI Gateway hoặc đăng xuất
  await invokeChannel('channel_save', { gateway, user: String(user), certificates: res.data });
  return '';
}

async function check() {
  const gateway = gatewayAPI.current(), token = currentToken();
  if (!token || gatewayKind(gateway) !== 'onclouds' || declined === token) return;
  // Hỏi qua kênh khi có, kể cả chặng đăng nhập: ở chế độ Đóng, các yêu cầu khác đang chờ chính lượt xin này
  await startChannel(gateway, BOOT_WAIT_MS);
  const org = await iThunderAPI.getOrgInfo(channelAddress(gateway) || gateway);
  if (org?.status !== 'SUCCESS') return;
  if (org.features?.secure_channel !== true) { await stopChannel(); return; }
  await startChannel(gateway);      // đang chạy thì chỉ đọc lại trạng thái: thời hạn trôi qua không tạo sự kiện
  const { gateway: active, renew, user } = channelStatus();
  if (active === gateway && !renew && user === currentUser()) return;
  setChannelProblem('');
  let problem = await requestCertificate(gateway, token);
  if (problem === 'CHANNEL_REVOKED') {          // khóa cũ đã thu hồi mà thiết bị còn hiệu lực: xin bằng khóa mới
    await forgetChannel(gateway);
    problem = await requestCertificate(gateway, token);
  }
  if (PROBLEMS[problem]) { declined = token; setChannelProblem(PROBLEMS[problem]); }
  if (problem) { console.warn('[Secure Channel] Chưa có chứng thư, dùng HTTPS:', problem); return; }
  if (channelStatus().gateway !== gateway) await startChannel(gateway);
}

// Được gọi khi lượt trước chưa xong (vd. người khác vừa đăng nhập): chạy thêm một lượt sau đó, lượt đang chạy là của phiên cũ
let again = false, lastEnsure = 0;
function ensure() {
  lastEnsure = Date.now();
  if (running) { again = true; return running; }
  running = check().catch(error => console.warn('[Secure Channel]', error)).finally(() => {
    running = null;
    if (again) { again = false; ensure(); }
  });
  return running;
}

// Kênh vừa cần chứng thư mới (hết hạn lúc máy ngủ, bị Contact Point từ chối, vừa bị thu hồi): xin ngay, không chờ lượt định kỳ
let needed = 0, lastTry = 0;
function onChange() {
  const { gateway, renew } = channelStatus();
  // 2: đã gọi được AI Gateway qua kênh. Lúc mới cần (1) mà kênh chưa nối thì ở chế độ Đóng chưa xin được, phải xin lại khi kênh nối xong
  const now = !gateway || !renew ? 0 : channelAddress(gateway) ? 2 : 1;
  if (now > needed && !running && Date.now() - lastTry > (now === 2 ? RETRY_MS / 4 : RETRY_MS)) { lastTry = Date.now(); ensure(); }
  needed = now;
}

/** Gọi một lần khi mở ứng dụng, trước khi vẽ giao diện: chờ ngắn để các yêu cầu đầu tiên đi qua kênh. */
export async function initSecureChannel() {
  if (!channelSupported() || !gatewayAPI.isClientApp()) return;
  window.addEventListener('tara:auth', ensure);
  window.addEventListener('online', ensure);
  // Điện thoại ngưng bộ đếm giờ khi ứng dụng ở nền: chứng thư có thể đã hết hạn lúc mở lại
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - lastEnsure > RETRY_MS) ensure(); });
  onChannelChange(onChange);
  setInterval(ensure, CHECK_MS);
  if (gatewayAPI.saved()) await startChannel(gatewayAPI.saved(), BOOT_WAIT_MS);
  ensure();
}
