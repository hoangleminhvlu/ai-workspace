/**
 * Thiết bị FaceID: các ứng dụng Desktop / Mobile đã đăng ký khóa riêng (AI Platform: identity/devices.py). Thu hồi để thiết bị
 * không quét FaceID đăng nhập được nữa; khôi phục khi thu hồi nhầm. Cần xác nhận lại PassCode (hộp thoại step-up).
 * Điện thoại tin cậy (trusted_until): đăng nhập chỉ cần PassCode tới hạn đó; Bỏ tin cậy để lần sau phải quét FaceID.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Ban, Loader2, Monitor, RefreshCw, RotateCcw, ShieldCheck, ShieldOff, Smartphone } from 'lucide-react';
import { gatewayAPI, handleUnauthorized, identityAPI } from '../../services/api';
import { currentDeviceId } from '../../auth/deviceKey';
import { useChannelActive } from '../../services/channelState';
import { Button, Notice, Section } from './shared';
import { formatDateTime } from './utils';

// Phiên hiện tại đăng nhập bằng thiết bị tin cậy (không quét FaceID): App.jsx ghi trustedDevice vào tara_user
const trustedSession = () => { try { return Boolean(JSON.parse(localStorage.getItem('tara_user') || '{}').trustedDevice); } catch { return false; } };
const formatDate = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('vi-VN'); };

export default function FaceDevicesPanel({ mode = 'self', uid }) {
  const secureChannel = useChannelActive(gatewayAPI.current());
  const [devices, setDevices] = useState(null);
  const [current, setCurrent] = useState('');      // mã thiết bị đang dùng (chỉ ở Hồ sơ của tôi)
  const [trustedDays, setTrustedDays] = useState(30);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState('');
  const isAdmin = mode === 'admin';

  const load = useCallback(async () => {
    setBusy('load');
    try {
      const res = isAdmin ? await identityAPI.getUserFaceDevices(uid) : await identityAPI.getMyFaceDevices();
      if (Array.isArray(res?.devices)) {
        setDevices(res.devices);
        if (!isAdmin) { setCurrent(res.current_device_id || currentDeviceId()); if (res.trusted_days !== undefined) setTrustedDays(res.trusted_days); }
      }
      else setNotice({ type: 'error', text: res?.detail || 'Không tải được danh sách thiết bị.' });
    } catch { setNotice({ type: 'error', text: 'Không tải được danh sách thiết bị.' }); }
    finally { setBusy(''); }
  }, [isAdmin, uid]);

  useEffect(() => { setDevices(null); setNotice(null); load(); }, [load]);

  const change = async (device, revoked) => {
    const name = device.name || device.device_id.slice(0, 8);
    if (!window.confirm(revoked ? `Thu hồi thiết bị ${name}? Thiết bị sẽ không quét FaceID đăng nhập được nữa.` : `Khôi phục thiết bị ${name}?`)) return;
    setBusy(device.device_id); setNotice(null);
    try {
      const res = isAdmin ? await identityAPI.setUserFaceDevice(uid, device.device_id, revoked) : await identityAPI.setMyFaceDevice(device.device_id, revoked);
      if (res?.status === 'SUCCESS') { setDevices(res.devices); setNotice({ type: 'success', text: res.message }); }
      else setNotice({ type: 'error', text: res?.detail || 'Không cập nhật được thiết bị.' });
    } finally { setBusy(''); }
  };

  const untrust = async (device) => {
    const name = device.name || device.device_id.slice(0, 8);
    const self = !isAdmin && device.device_id === current;
    if (!window.confirm(`Bỏ tin cậy thiết bị ${name}? Lần đăng nhập sau trên thiết bị này phải quét FaceID.`
      + (self ? ' Nếu bạn đang đăng nhập bằng thiết bị tin cậy, phiên này kết thúc ngay.' : ''))) return;
    setBusy(device.device_id); setNotice(null);
    try {
      const res = isAdmin ? await identityAPI.untrustUserFaceDevice(uid, device.device_id) : await identityAPI.untrustMyFaceDevice(device.device_id);
      if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không bỏ tin cậy được thiết bị.' }); return; }
      if (self && trustedSession()) { handleUnauthorized('Đã bỏ tin cậy điện thoại này. Hãy đăng nhập lại và quét FaceID.'); return; }
      setDevices(res.devices); setNotice({ type: 'success', text: res.message });
    } finally { setBusy(''); }
  };

  return (
    <Section title="Thiết bị FaceID" icon={Smartphone}
      actions={<Button icon={RefreshCw} busy={busy === 'load'} disabled={!!busy} onClick={load} aria-label="Tải lại danh sách thiết bị" />}>
      <p className="text-[11px] text-fg-muted leading-relaxed">
        Ứng dụng Desktop / Mobile đăng ký khóa riêng ở lần quét FaceID đầu tiên, sau khi nhập mã xác nhận gửi qua Email. Thu hồi thiết bị bị mất hoặc lạ: thiết bị không quét
        FaceID đăng nhập được nữa; phiên đang mở và PassTime còn hiệu lực không bị ngắt. Cần nhập lại PassCode.
        {trustedDays > 0 && <> Điện thoại là <b>thiết bị tin cậy</b> {trustedDays} ngày sau mỗi lần quét FaceID: đăng nhập chỉ cần PassCode, thao tác quan trọng phải
        nhập lại PassCode. Đăng xuất vẫn giữ tin cậy; Bỏ tin cậy hoặc Thu hồi để lần sau phải quét FaceID.</>}
      </p>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {!devices && busy === 'load' && <div className="text-xs text-fg-subtle flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Đang tải...</div>}
      {devices?.length === 0 && <div className="text-xs text-fg-subtle italic">Chưa có thiết bị nào đăng ký.</div>}
      {devices?.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {devices.map(d => {
            const Icon = d.kind === 'desktop' ? Monitor : Smartphone;
            return (
              <li key={d.device_id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs bg-elevated border border-line rounded-lg px-3 py-2">
                <Icon size={14} className="shrink-0 text-fg-muted" />
                <div className="min-w-[12rem] flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-fg">{d.name || (d.kind === 'desktop' ? 'Desktop' : 'Mobile')}</span>
                    <span className="font-mono text-[10px] text-fg-subtle">{d.device_id.slice(0, 8)}</span>
                    {d.revoked_at && <span className="px-1.5 py-0.5 rounded-full border text-[10px] font-semibold text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/40">Đã thu hồi</span>}
                    {!isAdmin && d.device_id === current && <span className="whitespace-nowrap px-1.5 py-0.5 rounded-full border text-[10px] font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900/40">Thiết bị này</span>}
                    {!isAdmin && d.device_id === current && secureChannel && <span title="Phiên này đang đi qua Contact Point" className="whitespace-nowrap px-1.5 py-0.5 rounded-full border text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/40">Kết nối bảo mật</span>}
                    {d.trusted_until && !d.revoked_at && <span title={`Tin cậy đến ${formatDateTime(d.trusted_until)}`} className="inline-flex items-center gap-1 whitespace-nowrap px-1.5 py-0.5 rounded-full border text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/40"><ShieldCheck size={10} className="shrink-0" /> Tin cậy đến {formatDate(d.trusted_until)}</span>}
                  </div>
                  <div className="text-[10px] text-fg-subtle">
                    Đăng ký {formatDateTime(d.created_at)} · dùng gần nhất {formatDateTime(d.last_used_at)}{d.last_ip ? ` · ${d.last_ip}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2 ml-auto">
                  {d.trusted_until && !d.revoked_at && (
                    <Button icon={ShieldOff} busy={busy === d.device_id} disabled={!!busy} onClick={() => untrust(d)}>Bỏ tin cậy</Button>
                  )}
                  {d.revoked_at
                    ? <Button icon={RotateCcw} busy={busy === d.device_id} disabled={!!busy} onClick={() => change(d, false)}>Khôi phục</Button>
                    : <Button variant="danger" icon={Ban} busy={busy === d.device_id} disabled={!!busy} onClick={() => change(d, true)}>Thu hồi</Button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
