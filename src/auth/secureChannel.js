// Xin và gia hạn chứng thư kết nối bảo mật (AI Platform: /api/channel). Khóa kênh do bộ kết nối giữ, giao diện chỉ chuyển chữ ký.
// Điều kiện: AI Platform bật secure_channel, đã đăng nhập, thiết bị đã đăng ký FaceID. Thiếu điều kiện nào thì vẫn dùng HTTPS như trước.
import iThunderAPI, { gatewayAPI, gatewayKind } from '../services/api';
import { channelAddress, channelFetch, channelStatus, channelSupported, forgetChannel, invokeChannel, startChannel, stopChannel } from '../services/channelState';
import { signWithDeviceKey } from './deviceKey';

const CHECK_MS = 10 * 60 * 1000, BOOT_WAIT_MS = 4000;
let running = null;
let declined = '';   // phiên đăng nhập mà AI Platform đã trả lời là thiết bị chưa đủ điều kiện: không hỏi lại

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
  await invokeChannel('channel_save', { gateway, certificates: res.data });
  return '';
}

async function check() {
  const gateway = gatewayAPI.current(), token = currentToken();
  if (!token || gatewayKind(gateway) !== 'onclouds' || declined === token) return;
  const org = await iThunderAPI.getOrgInfo();
  if (org?.status !== 'SUCCESS') return;
  if (org.features?.secure_channel !== true) { await stopChannel(); return; }
  if (channelStatus().gateway !== gateway) await startChannel(gateway);
  if (channelStatus().gateway === gateway && !channelStatus().renew) return;
  let problem = await requestCertificate(gateway, token);
  if (problem === 'CHANNEL_REVOKED') {          // khóa cũ đã thu hồi mà thiết bị còn hiệu lực: xin bằng khóa mới
    await forgetChannel(gateway);
    problem = await requestCertificate(gateway, token);
  }
  if (['CHANNEL_DEVICE_INACTIVE', 'CHANNEL_FORBIDDEN', 'NO_DEVICE_KEY'].includes(problem)) declined = token;
  if (problem) { console.warn('[Secure Channel] Chưa có chứng thư, dùng HTTPS:', problem); return; }
  if (channelStatus().gateway !== gateway) await startChannel(gateway);
}

const ensure = () => (running ||= check().catch(error => console.warn('[Secure Channel]', error)).finally(() => { running = null; }));

/** Gọi một lần khi mở ứng dụng, trước khi vẽ giao diện: chờ ngắn để các yêu cầu đầu tiên đi qua kênh. */
export async function initSecureChannel() {
  if (!channelSupported() || !gatewayAPI.isClientApp()) return;
  window.addEventListener('tara:auth', ensure);
  window.addEventListener('online', ensure);
  setInterval(ensure, CHECK_MS);
  if (gatewayAPI.saved()) await startChannel(gatewayAPI.saved(), BOOT_WAIT_MS);
  ensure();
}
