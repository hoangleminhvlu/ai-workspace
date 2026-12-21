// Đăng ký cài đặt AI Workspace trên thiết bị Apple (iPhone, iPad, máy Mac).
// Ứng dụng cho Apple đang trong giai đoạn phát triển, chưa có trên App Store / trang tải: người dùng đã có tài khoản trên
// iThunder AI OS (đã nhận email kích hoạt hoặc PassCode) bấm nút này để soạn sẵn email gửi bộ phận hỗ trợ kỹ thuật của đối tác.
// Đối tác kích hoạt phần mềm cho thiết bị Apple và trả lời qua Email của tài khoản đã đăng ký để hướng dẫn cài đặt.
// Email gửi từ ứng dụng thư của chính người dùng (mailto:), nên địa chỉ người gửi là bằng chứng chủ tài khoản; AI Workspace
// không gửi thư thay và không cần AI Platform hỗ trợ. Không bao giờ đưa PassCode vào nội dung thư.
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Apple, Check, CircleAlert, Copy, Mail, Send, X } from 'lucide-react';
import { copyText } from '../components/clipboard';
import { devicePlatform } from './appDownload';

const APPLE_SUPPORT_EMAIL = 'ldvhai@gmail.com';

const DEVICES = [
  { id: 'iphone', label: 'iPhone' },
  { id: 'ipad', label: 'iPad' },
  { id: 'mac', label: 'Máy Mac (macOS)' },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const defaultDevices = () => {
  const platform = devicePlatform();
  if (platform === 'mac') return ['mac'];
  if (platform === 'ios') return [/iPhone|iPod/i.test(navigator.userAgent) ? 'iphone' : 'ipad'];
  return [];
};

// Nội dung thư; tách riêng để dùng cho cả mailto: và nút Sao chép nội dung (máy không có ứng dụng thư).
const buildAppleRequest = ({ email, fullName, devices, appleId, org, gateway }) => {
  const deviceText = DEVICES.filter(d => devices.includes(d.id)).map(d => d.label).join(', ');
  const orgText = org?.status === 'SUCCESS' ? `${org.org_name || org.org_id} (${org.org_id})` : '(chưa xác định)';
  const subject = `[iThunder AI OS] Đăng ký cài đặt AI Workspace cho thiết bị Apple – ${email}`;
  const body = [
    'Kính gửi Bộ phận Hỗ trợ kỹ thuật,',
    '',
    'Tôi đã đăng ký tài khoản thành công trên iThunder AI OS và đề nghị được kích hoạt, hướng dẫn cài đặt ứng dụng AI Workspace trên thiết bị Apple của tôi.',
    '',
    `- Họ và tên: ${fullName}`,
    `- Email tài khoản iThunder AI OS: ${email}`,
    `- Tổ chức: ${orgText}`,
    `- Địa chỉ AI Gateway: ${gateway || '(chưa xác định)'}`,
    `- Thiết bị cần cài đặt: ${deviceText}`,
    `- Apple ID (nếu khác Email tài khoản): ${appleId || '(như Email tài khoản)'}`,
    '',
    `Vui lòng phản hồi hướng dẫn cài đặt qua Email tài khoản: ${email}`,
    '',
    'Trân trọng.',
    '',
    '---',
    'Thư được soạn tự động từ AI Workspace (iThunder AI OS). Thư không chứa PassCode; không gửi PassCode qua email.',
  ].join('\n');
  return { subject, body, mailto: `mailto:${APPLE_SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` };
};

const inputCls = 'w-full bg-slate-950/60 text-slate-100 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none border border-slate-600/60 focus:border-cyan-500';
const labelCls = 'text-[11px] font-bold text-slate-400 uppercase tracking-wider';

function RequestDialog({ org, gateway, onClose }) {
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [devices, setDevices] = useState(defaultDevices);
  const [appleId, setAppleId] = useState('');
  const [registered, setRegistered] = useState(false);
  const [opened, setOpened] = useState(false);
  const [copied, setCopied] = useState(false);

  const emailOk = EMAIL_RE.test(email.trim());
  const appleIdOk = !appleId.trim() || EMAIL_RE.test(appleId.trim());
  const ready = emailOk && fullName.trim() && devices.length > 0 && appleIdOk && registered;
  const request = () => buildAppleRequest({
    email: email.trim(), fullName: fullName.trim(), devices, appleId: appleId.trim(), org, gateway,
  });

  const toggle = (id) => setDevices(list => (list.includes(id) ? list.filter(d => d !== id) : [...list, id]));

  const send = (e) => {
    e.preventDefault();
    if (!ready) return;
    // Liên kết mailto: mở ứng dụng thư mặc định (Mail trên iPhone / máy Mac, Outlook, Gmail...); Tauri chuyển qua plugin opener
    const link = document.createElement('a');
    link.href = request().mailto;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setOpened(true);
  };

  const copy = async () => {
    const { subject, body } = request();
    if (await copyText(`Gửi tới: ${APPLE_SUPPORT_EMAIL}\nTiêu đề: ${subject}\n\n${body}`)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  // Gắn thẳng vào <body>: khung trang chứa thẻ (WebPortal, AppRecommendScreen) có backdrop-blur, làm "fixed" bám theo khung
  // thay vì màn hình; trên điện thoại khung dài hơn màn hình nên hộp thoại hiện ở giữa trang, ngoài vùng đang xem.
  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby="apple-request-title"
      className="fixed inset-0 z-50 flex justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <form onSubmit={send} onClick={e => e.stopPropagation()}
        className="w-full min-w-0 max-w-md my-auto bg-slate-900 border border-slate-700/60 rounded-2xl p-5 shadow-2xl text-slate-200">
        <div className="flex items-start gap-2">
          <h2 id="apple-request-title" className="min-w-0 flex-1 flex items-center gap-2 text-base font-extrabold text-white">
            <Apple size={18} className="shrink-0 text-cyan-400" /> Đăng ký cài đặt trên thiết bị Apple
          </h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X size={18} />
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-300 leading-relaxed">
          AI Workspace cho iPhone, iPad, máy Mac đang trong giai đoạn phát triển, hoàn thiện nên chưa có trên App Store.
          Điền thông tin dưới đây và bấm <b>Soạn email đăng ký</b>: ứng dụng thư của bạn mở sẵn thư gửi tới
          bộ phận hỗ trợ kỹ thuật <b className="whitespace-nowrap">{APPLE_SUPPORT_EMAIL}</b>. Đối tác kích hoạt phần mềm cho thiết bị Apple và
          phản hồi hướng dẫn cài đặt qua Email tài khoản của bạn.
        </p>

        <div className="mt-4 space-y-3">
          <label className="flex flex-col gap-1.5">
            <span className={labelCls}>Email tài khoản iThunder AI OS *</span>
            <input type="email" required autoComplete="email" placeholder="username@company.vn" value={email}
              onChange={e => setEmail(e.target.value)} className={inputCls} />
            <span className="text-[11px] text-slate-400">Email đã đăng ký, đã nhận email kích hoạt hoặc PassCode. Hãy gửi thư từ chính hộp thư này.</span>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={labelCls}>Họ và tên *</span>
            <input type="text" required autoComplete="name" value={fullName} onChange={e => setFullName(e.target.value)} className={inputCls} />
          </label>
          <fieldset className="flex flex-col gap-1.5">
            <legend className={`${labelCls} mb-1.5`}>Thiết bị cần cài đặt *</legend>
            <div className="flex flex-wrap gap-2">
              {DEVICES.map(({ id, label }) => {
                const on = devices.includes(id);
                return (
                  <button key={id} type="button" aria-pressed={on} onClick={() => toggle(id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold ${on ? 'bg-cyan-600 border-cyan-400 text-white' : 'bg-slate-800 border-slate-600/60 text-slate-200 hover:bg-slate-700'}`}>
                    {on && <Check size={13} />} {label}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <label className="flex flex-col gap-1.5">
            <span className={labelCls}>Apple ID (nếu khác Email tài khoản)</span>
            <input type="email" placeholder="Không bắt buộc" value={appleId} onChange={e => setAppleId(e.target.value)} className={inputCls} />
            {!appleIdOk && <span className="text-[11px] text-red-400">Apple ID phải là một địa chỉ email.</span>}
          </label>
          <label className="flex items-start gap-2 text-xs text-slate-300 leading-relaxed">
            <input type="checkbox" checked={registered} onChange={e => setRegistered(e.target.checked)} className="mt-0.5 shrink-0 accent-cyan-500" />
            <span>Tôi đã đăng ký tài khoản thành công trên iThunder AI OS (đã nhận email kích hoạt hoặc được cung cấp PassCode).</span>
          </label>
        </div>

        <p className="mt-3 flex items-start gap-1.5 text-[11px] text-amber-200 leading-relaxed">
          <CircleAlert size={13} className="shrink-0 mt-0.5" />
          <span>Không ghi PassCode hay mật khẩu vào thư. Chưa có tài khoản? Liên hệ Quản trị viên của Tổ chức để đăng ký trước.</span>
        </p>

        {opened && (
          <p role="status" className="mt-3 p-2.5 bg-emerald-950/40 border border-emerald-700/50 text-emerald-200 text-xs rounded-xl leading-relaxed">
            Đã mở thư soạn sẵn. Kiểm tra lại rồi bấm <b>Gửi</b> trong ứng dụng thư. Không thấy ứng dụng thư mở ra? Bấm <b>Sao chép nội dung</b> và
            gửi tới {APPLE_SUPPORT_EMAIL} từ hộp thư của bạn.
          </p>
        )}

        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <button type="submit" disabled={!ready}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-400 py-2.5 text-sm font-bold text-white">
            <Send size={15} /> Soạn email đăng ký
          </button>
          <button type="button" disabled={!ready} onClick={copy}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:text-slate-500 border border-slate-600/60 py-2.5 text-sm font-bold text-slate-100">
            {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Đã chép' : 'Sao chép nội dung'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

// Nút (thẻ) mở hộp đăng ký; highlight khi thiết bị đang mở là iPhone / iPad / máy Mac.
export default function AppleInstallRequest({ org, gateway, highlight = false }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className={`w-full text-left flex flex-col gap-1 rounded-xl border p-4 transition-all ${highlight ? 'bg-blue-600 hover:bg-blue-500 border-blue-400 text-white shadow-lg shadow-blue-500/20' : 'bg-slate-800/70 hover:bg-slate-700/80 border-slate-600/60 text-slate-100'}`}>
        <span className="flex items-center gap-2 text-sm font-extrabold">
          <Apple size={18} className="shrink-0" /> <span className="min-w-0 flex-1">iPhone, iPad, máy Mac</span> <Mail size={16} className="shrink-0" />
        </span>
        <span className="text-xs font-bold">Đang phát triển · đăng ký cài đặt{highlight ? ' · phù hợp với thiết bị này' : ''}</span>
        <span className={`text-xs ${highlight ? 'text-blue-50' : 'text-slate-300'}`}>
          Đã có tài khoản (nhận email kích hoạt hoặc PassCode)? Bấm để gửi email đăng ký tới bộ phận hỗ trợ kỹ thuật; bạn sẽ nhận hướng dẫn cài đặt qua Email tài khoản.
        </span>
      </button>
      {open && <RequestDialog org={org} gateway={gateway} onClose={() => setOpen(false)} />}
    </>
  );
}
