// Khối chọn AI Gateway và hiển thị Tổ chức trên các màn hình xác thực (tách từ App.jsx)
import { useRef, useState } from 'react';
import {
  Loader2, Building2, Eye, EyeOff, FileKey2, ShieldCheck
} from 'lucide-react';
import { gatewayAPI, normalizeGatewayUrl } from '../services/api';
import { channelSupported, openInvite, useChannelActive } from '../services/channelState';
import { OTHER_ORG_HINT, ONPREM_ORG_HINT, isSafeWorkspaceUrl } from './gatewayUtils';
import { EDITION_LABEL } from './useGatewayFeatures';

// Chọn Tổ chức khác rồi chuyển sang AI Workspace của Tổ chức đó (AI Gateway chạy trên Internet)
const OrgSwitcher = ({ organizations, onSwitch }) => {
  const [target, setTarget] = useState('');
  const others = organizations.filter(o => !o.current && isSafeWorkspaceUrl(o.workspace_url));
  const chosen = others.find(o => o.org_id === target);
  if (others.length === 0) return <div className="text-[11px] text-slate-400 mt-2 leading-relaxed">{OTHER_ORG_HINT}</div>;
  return (
    <div className="mt-2 flex flex-col gap-2">
      <label htmlFor="org-switch" className="text-[11px] text-slate-400 leading-relaxed">
        Không phải Tổ chức của bạn? Chọn Tổ chức để chuyển sang AI Workspace tương ứng:
      </label>
      <div className="flex gap-2">
        <select id="org-switch" value={target} onChange={e => setTarget(e.target.value)}
          className="flex-1 min-w-0 bg-slate-900 border border-slate-600 text-slate-100 text-xs rounded-lg px-2 py-1.5 focus:outline-none focus:border-cyan-400">
          <option value="">— Chọn Tổ chức —</option>
          {others.map(o => <option key={o.org_id} value={o.org_id}>{o.org_name} ({o.org_id})</option>)}
        </select>
        <button type="button" disabled={!chosen} onClick={() => (onSwitch ? onSwitch(chosen.workspace_url) : window.location.assign(chosen.workspace_url))}
          className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-white disabled:bg-slate-700 disabled:text-slate-400 transition-colors">
          Chuyển
        </button>
      </div>
      {chosen && !onSwitch && (
        <div className="text-[10px] text-slate-500 break-all leading-relaxed">
          {onSwitch ? 'Kết nối AI Gateway' : 'Mở AI Workspace'}: {chosen.workspace_url}{chosen.description ? ` · ${chosen.description}` : ''}
        </div>
      )}
    </div>
  );
};

// Ứng dụng máy trạm: không có danh sách Tổ chức / AI Gateway để chọn. Muốn vào Tổ chức khác thì nhập địa chỉ AI Gateway do
// Quản trị viên của Tổ chức đó cung cấp (địa chỉ mới chỉ được ghi nhớ sau khi đăng nhập thành công).
// onManual trống: đang mở ô nhập địa chỉ, không cần nút.
const ClientGatewayChange = ({ onManual, disabled }) => onManual && (
  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
    <span className="text-[11px] text-slate-400 leading-relaxed">Không phải Tổ chức của bạn?</span>
    <button type="button" onClick={onManual} disabled={disabled}
      className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 border border-slate-600/60 text-slate-100 disabled:text-slate-500 transition-colors">
      Nhập địa chỉ AI Gateway khác
    </button>
  </div>
);

// Khối "Tổ chức" trên trang Đăng nhập: người dùng biết mình đang vào AI Workspace của Tổ chức nào trước khi nhập PassCode.
// client: ứng dụng máy trạm (đổi Tổ chức bằng cách nhập địa chỉ AI Gateway khác, không hiện mạng Internet / nội bộ).
export const GatewayOrgCard = ({ org, onRetry, onSwitch, onManual, client = false, disabled = false }) => {
  const secureChannel = useChannelActive(gatewayAPI.current());
  if (org.status === 'none') return null;   // ứng dụng máy trạm chưa có AI Gateway: chỉ hiện ô nhập địa chỉ
  if (org.status === 'loading') {
    return (
      <div className="w-full bg-cyan-950/40 border border-cyan-500/40 text-cyan-300 text-xs rounded-xl py-3 px-4 mt-4 flex items-center justify-center gap-2">
        <Loader2 size={13} className="animate-spin" /> Đang xác định Tổ chức...
      </div>
    );
  }
  if (org.status === 'error') {
    return (
      <div role="alert" className="w-full bg-amber-950/40 border border-amber-500/60 text-amber-100 text-xs rounded-xl py-3 px-4 mt-4 text-left leading-relaxed">
        <b>Chưa kết nối được AI Workspace của Tổ chức</b>{org.detail ? `: ${org.detail}` : ' (máy chủ chưa phản hồi).'}
        <button type="button" onClick={onRetry} className="ml-1 underline font-bold text-amber-300 hover:text-amber-200">Thử lại</button>
      </div>
    );
  }
  return (
    <div className="w-full bg-cyan-950/40 border border-cyan-500/50 rounded-xl py-3 px-4 mt-4 text-left shadow-sm">
      <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-400 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5"><Building2 size={12} /> AI Workspace của Tổ chức</span>
        <span className="flex items-center gap-1">
          {/* Bản của AI Platform (AI Workspace dùng chung cho bản Doanh nghiệp và bản Giáo dục); 6.12.x chưa trả edition */}
          {EDITION_LABEL[org.edition] && (
            <span className="px-1.5 py-0.5 rounded border border-violet-400/50 text-violet-200 text-[9px]">{EDITION_LABEL[org.edition]}</span>
          )}
          {client && secureChannel && (
            <span title="Đang đi qua Contact Point, không gọi thẳng AI Gateway trên Internet"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-emerald-400/50 text-emerald-200 text-[9px]"><ShieldCheck size={10} /> Kết nối bảo mật</span>
          )}
          {!client && org.network && (
            <span className={`px-1.5 py-0.5 rounded border text-[9px] ${org.network === 'internet' ? 'border-cyan-500/50 text-cyan-300' : 'border-slate-500/60 text-slate-300'}`}>
              {org.network === 'internet' ? 'Internet' : 'Mạng nội bộ'}
            </span>
          )}
        </span>
      </div>
      <div className="text-sm font-extrabold text-white mt-1 leading-snug">{org.orgName}</div>
      <div className="text-[11px] text-cyan-200/80 mt-0.5 font-mono">
        Mã Tổ chức: {org.orgId}{org.location ? ` · Máy chủ: ${org.location}` : ''}
      </div>
      {client
        ? <ClientGatewayChange onManual={onManual} disabled={disabled} />
        : org.switchEnabled
          ? <OrgSwitcher organizations={org.organizations} onSwitch={onSwitch} />
          : <div className="text-[11px] text-slate-400 mt-2 leading-relaxed">{org.network === 'onpremise' ? ONPREM_ORG_HINT : OTHER_ORG_HINT}</div>}
    </div>
  );
};

// Tổ chức không mở HTTPS ra Internet: Quản trị viên cấp tệp mời thay cho địa chỉ AI Gateway. Hỏi lại kèm tên máy chủ vì tên Tổ chức
// trong tệp do người cấp tệp ghi, chưa được kiểm.
const InviteButton = ({ onConnect, onError, disabled }) => {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const open = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';                       // chọn lại đúng tệp đó vẫn có sự kiện
    if (!file) return;
    setBusy(true); onError('');
    try {
      const text = file.size > 65536 ? '' : await file.text();
      const { gateway, org_name: name, org_id: id } = await openInvite(text, false);
      const { url } = normalizeGatewayUrl(gateway);
      if (url !== gateway) throw new Error('Địa chỉ AI Gateway trong tệp mời không hợp lệ');
      if (!window.confirm(`Tệp mời vào ${name || id || 'Tổ chức'}, máy chủ ${new URL(url).host}.\n\nChỉ tiếp tục khi bạn nhận tệp từ Quản trị viên của Tổ chức.`)) return;
      await openInvite(text, true);
      onConnect(url);
    } catch (error) {
      onError(`${error?.message || error}.`);
    } finally { setBusy(false); }
  };
  return (
    <>
      <input ref={input} type="file" onChange={open} className="hidden" aria-label="Tệp mời" />
      <button type="button" onClick={() => input.current?.click()} disabled={disabled || busy}
        className="inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:text-cyan-200 underline disabled:text-slate-500">
        {busy ? <Loader2 size={12} className="animate-spin" /> : <FileKey2 size={12} />} Dùng tệp mời
      </button>
    </>
  );
};

// Ứng dụng máy trạm: nhập địa chỉ AI Gateway do Quản trị viên cung cấp. Hiện khi chưa có AI Gateway (lần đầu mở ứng dụng),
// khi bấm "Nhập địa chỉ AI Gateway khác" hoặc khi AI Gateway hiện tại không phản hồi. Ô nhập che ký tự (nút mắt để xem khi gõ), chặn sao chép; địa chỉ chỉ được ghi nhớ
// sau khi xác thực PassCode thành công và không hiển thị lại.
export const GatewayAddressForm = ({ status, onConnect, onCancel, disabled }) => {
  const [text, setText] = useState('');
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState('');
  const connect = () => {
    const res = normalizeGatewayUrl(text);
    if (res.error) { setError(res.error); return; }
    setError('');
    onConnect(res.url);
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); connect(); }} className="w-full mt-4 text-left flex flex-col gap-2">
      <label htmlFor="gateway-address" className="text-[11px] text-slate-400 leading-relaxed">
        Nhập địa chỉ AI Gateway do Quản trị viên của Tổ chức cung cấp, dạng https://&lt;tên miền&gt; hoặc http://&lt;địa chỉ IP&gt;:&lt;cổng&gt;:
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1 min-w-0">
          {/* Che ký tự bằng CSS (không dùng type=password để trình duyệt không đề nghị lưu như mật khẩu) */}
          <input id="gateway-address" type="text" value={text} onChange={e => { setText(e.target.value); setError(''); }}
            autoComplete="off" inputMode="url" spellCheck={false} autoCapitalize="off" autoFocus
            onCopy={e => e.preventDefault()} onCut={e => e.preventDefault()} onContextMenu={e => e.preventDefault()}
            className={`w-full bg-slate-900 border border-slate-600 text-slate-100 text-xs font-mono rounded-lg pl-2 pr-7 py-1.5 focus:outline-none focus:border-cyan-400 ${reveal ? '' : '[-webkit-text-security:disc]'}`} />
          <button type="button" onClick={() => setReveal(v => !v)} aria-label={reveal ? 'Che địa chỉ' : 'Hiện địa chỉ đang nhập'}
            title={reveal ? 'Che địa chỉ' : 'Hiện địa chỉ đang nhập'}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200">
            {reveal ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        </div>
        <button type="submit" disabled={disabled || status === 'loading' || !text.trim()}
          className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-white disabled:bg-slate-700 disabled:text-slate-400 transition-colors">
          {status === 'loading' ? <Loader2 size={13} className="animate-spin" /> : 'Kết nối'}
        </button>
      </div>
      {error && <div role="alert" className="text-[11px] text-red-300 leading-relaxed">{error}</div>}
      <div className="flex items-center justify-between gap-3">
        {channelSupported() ? <InviteButton onConnect={onConnect} onError={setError} disabled={disabled || status === 'loading'} /> : <span />}
        {onCancel && <button type="button" onClick={onCancel} className="text-[11px] text-slate-400 hover:text-slate-200 underline">Hủy</button>}
      </div>
    </form>
  );
};

// Một dòng "Tổ chức" cho các màn hình nhận PassCode, đăng ký, FaceID
export const GatewayOrgLine = ({ org }) => (org.status === 'ok' ? (
  <p className="text-[11px] text-cyan-300 mt-1.5 flex items-center justify-center gap-1" title={OTHER_ORG_HINT}>
    <Building2 size={11} className="shrink-0" />
    <span>Tổ chức: <b className="text-white">{org.orgName}</b> ({org.orgId})</span>
  </p>
) : null);
