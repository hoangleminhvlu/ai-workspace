/**
 * Tệp mời: đưa thiết bị mới vào kết nối bảo mật khi Tổ chức không mở HTTPS ra Internet (AI Platform: secure_channel/invites.py).
 * Tệp có khóa tạm, chỉ tải về một lần lúc cấp; AI Platform không giữ nên không tải lại được.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Ban, FileKey2, RefreshCw } from 'lucide-react';
import { identityAPI } from '../../services/api';
import { Button, Field, Notice, Section, inputCls } from './shared';
import { formatDateTime } from './utils';

const STATES = {
  waiting: ['Chờ dùng', 'text-blue-700 dark:text-blue-400'],
  used: ['Đã dùng', 'text-emerald-700 dark:text-emerald-400'],
  expired: ['Hết hạn', 'text-fg-subtle'],
  revoked: ['Đã thu hồi', 'text-red-700 dark:text-red-400'],
};

function save(name, invite) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(invite, null, 1)], { type: 'application/octet-stream' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function InvitesPanel() {
  const [data, setData] = useState(null);       // { invites, max_days }
  const [note, setNote] = useState('');
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    setBusy('load');
    const res = await identityAPI.listInvites();
    setBusy('');
    if (Array.isArray(res?.invites)) setData(res);
    else setNotice({ type: 'error', text: res?.detail || 'Không tải được danh sách tệp mời.' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const create = async (e) => {
    e.preventDefault();
    setBusy('create'); setNotice(null);
    const res = await identityAPI.createInvite(days, note.trim());
    setBusy('');
    if (!res?.invite) { setNotice({ type: 'error', text: res?.detail || 'Không cấp được tệp mời.' }); return; }
    save(res.file_name, res.invite);
    setNote('');
    setNotice({ type: 'success', text: `Đã cấp và tải về ${res.file_name}. Trao tệp cho người nhận qua đường riêng; tệp không tải lại được, mất tệp thì thu hồi rồi cấp tệp khác.` });
    load();
  };

  const revoke = async (invite) => {
    if (!window.confirm(`Thu hồi tệp mời ${invite.note || invite.id.slice(0, 8)}? Tệp sẽ không vào được nữa. Thiết bị đã dùng tệp này để đăng nhập không bị ảnh hưởng.`)) return;
    setBusy(invite.id); setNotice(null);
    const res = await identityAPI.revokeInvite(invite.id);
    setBusy('');
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không thu hồi được tệp mời.' }); return; }
    load();
  };

  return (
    <Section title="Tệp mời" icon={FileKey2} actions={<Button icon={RefreshCw} busy={busy === 'load'} disabled={!!busy} onClick={load} aria-label="Tải lại danh sách tệp mời" />}>
      <p className="text-[11px] text-fg-muted leading-relaxed">
        Dành cho thiết bị ở ngoài mạng nội bộ khi Tổ chức không mở HTTPS ra Internet. Người nhận mở tệp trong ứng dụng AI Workspace (Windows, Linux, Android) ở trang Đăng nhập,
        rồi đăng ký hoặc đăng nhập bằng PassCode và FaceID như thường. Mỗi tệp dùng cho một thiết bị và chỉ tới được phần đăng nhập.
      </p>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <form onSubmit={create} className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[14rem]"><Field label="Cấp cho ai, máy nào"><input className={inputCls} value={note} maxLength={200} required onChange={e => setNote(e.target.value)} placeholder="Ví dụ: Nguyễn Văn A, máy tính ở nhà" /></Field></div>
        <div className="w-32"><Field label="Số ngày hiệu lực"><input className={inputCls} type="number" min={1} max={data?.max_days || 30} required value={days} onChange={e => setDays(Number(e.target.value))} /></Field></div>
        <Button type="submit" variant="primary" icon={FileKey2} busy={busy === 'create'} disabled={!!busy || !note.trim()}>Cấp tệp mời</Button>
      </form>
      {data?.invites.length === 0 && <div className="text-xs text-fg-subtle italic">Chưa cấp tệp mời nào.</div>}
      {data?.invites.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {data.invites.map(i => (
            <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs bg-elevated border border-line rounded-lg px-3 py-2">
              <div className="min-w-[12rem] flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-fg break-words min-w-0">{i.note || 'Không ghi chú'}</span>
                  <span className="font-mono text-[10px] text-fg-subtle">{i.id.slice(0, 8)}</span>
                  <span className={`text-[10px] font-semibold ${STATES[i.state]?.[1] || ''}`}>{STATES[i.state]?.[0] || i.state}</span>
                </div>
                <div className="text-[11px] text-fg-muted mt-0.5">
                  Cấp {formatDateTime(i.created_at)}{i.created_by ? ` bởi ${i.created_by}` : ' từ máy chủ'}
                  {i.used_at ? ` · Dùng ${formatDateTime(i.used_at)} bởi ${i.used_by}` : ` · Hết hạn ${formatDateTime(i.expires_at)}`}
                </div>
              </div>
              {i.state === 'waiting' && <Button variant="danger" icon={Ban} busy={busy === i.id} disabled={!!busy} onClick={() => revoke(i)}>Thu hồi</Button>}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
