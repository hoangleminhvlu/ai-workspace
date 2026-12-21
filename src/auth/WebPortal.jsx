// Trang Web của AI Workspace khi Web App đã đóng (mặc định, xem webAppClosed trong appDownload.js):
// giới thiệu iThunder AI OS, tải tài liệu Hướng dẫn sử dụng, tải ứng dụng Desktop (khuyến nghị) / Mobile và cho biết địa chỉ
// AI Gateway của Tổ chức để nhập trong ứng dụng. Không đăng nhập, không mở kết nối nào khác ngoài /api/org/info (công khai).
import { useEffect, useState } from 'react';
import {
  BookOpen, Building2, Check, Copy, Database, Download, ExternalLink, FileText, Globe, Mail, Monitor, Server,
  ShieldCheck, Smartphone,
} from 'lucide-react';
import { gatewayAPI, iThunderAPI } from '../services/api';
import { copyText } from '../components/clipboard';
import { DOCS_URL, GUIDE_URL, RELEASE_URL, TL1_PDF_URL, devicePlatform, isApplePlatform } from './appDownload';
import AppleInstallRequest from './AppleInstallRequest';

const CONTACT_EMAIL = 'ai-tech.center@vlu.edu.vn';

const APPS = [
  {
    id: 'windows', icon: Monitor, name: 'Desktop App', badge: 'Khuyến nghị', device: 'Máy tính Windows 11 (64-bit)',
    file: '…-Windows.zip', text: 'Đầy đủ chức năng của AI Workspace: Kho tri thức, AI Chat / Work, Trao đổi trực tuyến, quản trị.',
  },
  {
    id: 'linux', icon: Monitor, name: 'Desktop App cho Linux', badge: 'Bản thử nghiệm', device: 'Máy tính Linux 64-bit: Ubuntu 22.04, Debian 12 trở lên',
    file: '…-Linux.zip', text: 'Cùng chức năng với Desktop App cho Windows; gói AppImage chạy ngay, gói .deb cài trên Ubuntu, Debian.',
  },
  {
    id: 'android', icon: Smartphone, name: 'Mobile App', badge: 'Để trải nghiệm', device: 'Điện thoại, máy tính bảng Android 7.0 trở lên',
    file: '…-Android.zip', text: 'Dùng để trải nghiệm khi không có máy tính. Sau này một số chức năng của AI Workspace sẽ chỉ có trên Desktop App.',
  },
];

const ABOUT = [
  { icon: Server, title: 'On-Premise là mặc định', text: 'Mô hình AI và dữ liệu của Tổ chức chạy trên máy chủ của chính Tổ chức. On-Clouds chỉ dùng khi vai trò của bạn được phép.' },
  { icon: Database, title: 'Kho tri thức riêng', text: 'Tài liệu nội bộ được lưu và tra cứu trong Kho của Tổ chức, không tự đẩy lên dịch vụ đám mây.' },
  { icon: ShieldCheck, title: 'AI Gateway của Tổ chức', text: 'Mỗi Tổ chức tự quản lý AI Gateway; chỉ thành viên được cấp địa chỉ và tài khoản mới đăng nhập được.' },
];

const linkCls = 'inline-flex items-center gap-1 font-semibold text-cyan-400 hover:text-cyan-300 underline';

const Section = ({ title, icon, children }) => {
  const Icon = icon;
  return (
    <section className="mt-6">
      <h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-slate-300">
        <Icon size={16} className="shrink-0 text-cyan-400" /> {title}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
};

function GatewayAddress({ url, org }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (await copyText(url)) { setCopied(true); setTimeout(() => setCopied(false), 2000); }
  };
  if (org?.status !== 'SUCCESS') {
    return (
      <p className="text-sm text-slate-300 leading-relaxed">
        Mở ứng dụng, nhập địa chỉ AI Gateway do Quản trị viên của Tổ chức cung cấp: dạng <b className="whitespace-nowrap">https://&lt;tên miền&gt;.vn</b> qua
        Internet, hoặc <b className="whitespace-nowrap">http://&lt;địa chỉ IP&gt;:&lt;cổng&gt;</b> trong mạng nội bộ. Ứng dụng ghi nhớ địa chỉ sau lần đăng nhập đầu tiên.
      </p>
    );
  }
  return (
    <div className="text-sm text-slate-300 leading-relaxed">
      <p>Mở ứng dụng, chọn hoặc nhập địa chỉ AI Gateway của Tổ chức <b className="text-white">{org.org_name || org.org_id}</b>, rồi đăng nhập bằng tài khoản như trước:</p>
      <div className="mt-2 flex items-center gap-2 rounded-xl border border-slate-600/60 bg-slate-950/60 p-2.5">
        <Globe size={16} className="shrink-0 text-cyan-400" />
        <code className="min-w-0 flex-1 break-all font-mono text-white">{url}</code>
        <button type="button" onClick={copy} aria-label="Sao chép địa chỉ AI Gateway"
          className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/60 px-2.5 py-1.5 text-xs font-bold text-slate-100">
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Đã chép' : 'Sao chép'}
        </button>
      </div>
      <p className="mt-2 text-xs text-slate-400">Ứng dụng ghi nhớ địa chỉ sau lần đăng nhập đầu tiên. Không chia sẻ địa chỉ này ra ngoài Tổ chức.</p>
    </div>
  );
}

export default function WebPortal() {
  const platform = devicePlatform();
  const apps = [...APPS].sort((a, b) => (b.id === platform) - (a.id === platform));
  const gateway = gatewayAPI.current() || window.location.origin;
  const [org, setOrg] = useState(null);

  useEffect(() => {
    document.title = 'iThunder AI OS – AI Workspace';
    let alive = true;
    iThunderAPI.getOrgInfo(gateway).then(data => { if (alive) setOrg(data); });
    return () => { alive = false; };
  }, [gateway]);

  return (
    <div
      className="w-screen h-app overflow-y-auto bg-[#090d16] flex justify-center p-4 text-slate-200 antialiased bg-cover bg-center bg-no-repeat"
      style={{ backgroundImage: "linear-gradient(rgba(4,8,16,.78), rgba(4,8,16,.78)), url('/background.jpg')" }}
    >
      <main aria-labelledby="portal-title" className="w-full min-w-0 max-w-2xl my-auto bg-slate-900/85 border border-slate-700/40 backdrop-blur-md rounded-2xl p-5 sm:p-7 shadow-2xl animate-fade-in">
        <header className="text-center">
          <img src="/logo.png" alt="iThunder Logo" className="w-36 aspect-[3/1] object-contain mx-auto" />
          <h1 id="portal-title" className="mt-2 text-xl sm:text-2xl font-extrabold tracking-tight text-white">iThunder AI OS – AI Workspace</h1>
          {org?.status === 'SUCCESS' && (
            <p className="text-xs text-cyan-300 mt-1.5 flex items-center justify-center gap-1">
              <Building2 size={12} className="shrink-0" />
              <span>Tổ chức: <b className="text-white">{org.org_name || org.org_id}</b> ({org.org_id})</span>
            </p>
          )}
        </header>

        <div role="note" className="mt-4 p-3.5 bg-blue-950/50 border border-blue-500/60 text-blue-50 text-sm rounded-xl leading-relaxed">
          AI Workspace <b>không còn dùng trên trình duyệt web</b>. Để đăng nhập và làm việc, hãy cài <b>Desktop App</b> (khuyến nghị)
          hoặc <b>Mobile App</b>, rồi kết nối tới AI Gateway của Tổ chức bạn.
        </div>

        <Section title="Tải ứng dụng" icon={Download}>
          <div className="grid gap-3 sm:grid-cols-2">
            {isApplePlatform(platform) && <AppleInstallRequest org={org} gateway={gateway} highlight />}
            {apps.map(({ id, icon, name, badge, device, file, text }) => {
              const Icon = icon;
              const primary = id === 'windows';
              return (
                <a key={id} href={RELEASE_URL} target="_blank" rel="noopener noreferrer"
                  className={`flex flex-col gap-1 rounded-xl border p-4 transition-all ${primary ? 'bg-blue-600 hover:bg-blue-500 border-blue-400 text-white shadow-lg shadow-blue-500/20' : 'bg-slate-800/70 hover:bg-slate-700/80 border-slate-600/60 text-slate-100'}`}>
                  <span className="flex items-center gap-2 text-sm font-extrabold">
                    <Icon size={18} className="shrink-0" /> <span className="min-w-0 flex-1">{name}</span> <Download size={16} className="shrink-0" />
                  </span>
                  <span className="text-xs font-bold">{badge}{id === platform ? ' · phù hợp với thiết bị này' : ''}</span>
                  <span className={`text-xs ${primary ? 'text-blue-50' : 'text-slate-300'}`}>{device}</span>
                  <span className={`text-xs ${primary ? 'text-blue-50' : 'text-slate-300'}`}>{text}</span>
                  <span className={`text-xs ${primary ? 'text-blue-50' : 'text-slate-300'}`}>Trên trang GitHub, chọn tệp <b className="whitespace-nowrap">{file}</b></span>
                </a>
              );
            })}
            {!isApplePlatform(platform) && <AppleInstallRequest org={org} gateway={gateway} />}
          </div>
          {isApplePlatform(platform) && (
            <p className="mt-3 text-sm text-amber-200 leading-relaxed">
              Ứng dụng cho iPhone, iPad, máy Mac đang trong giai đoạn phát triển, hoàn thiện: bấm thẻ <b>iPhone, iPad, máy Mac</b> để
              đăng ký cài đặt, hoặc cài ứng dụng trên máy Windows 11, máy Linux hay thiết bị Android của bạn.
            </p>
          )}
          {platform === 'other' && (
            <p className="mt-3 text-sm text-amber-200 leading-relaxed">
              Chưa có ứng dụng cho hệ điều hành của thiết bị này: hãy cài ứng dụng trên máy Windows 11, máy Linux hoặc thiết bị Android của bạn.
            </p>
          )}
          <p className="mt-3 text-xs text-slate-400 leading-relaxed">
            Bản dùng thử: Windows, Linux hoặc Android có thể hiện cảnh báo khi cài đặt. Chỉ tải từ trang GitHub chính thức trên và làm theo tệp
            HUONG_DAN_CAI_DAT.txt trong gói. Desktop App và Mobile App quét FaceID chỉ cần nhìn thẳng vào camera; thiết bị mới xác nhận
            một lần bằng mã gửi tới Email của bạn.
          </p>
        </Section>

        <Section title="Kết nối AI Gateway" icon={Globe}>
          <GatewayAddress url={gateway} org={org} />
        </Section>

        <Section title="Tài liệu" icon={BookOpen}>
          <ul className="grid gap-2 text-sm">
            <li>
              <a href={TL1_PDF_URL} target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-2.5 rounded-xl border border-slate-600/60 bg-slate-800/70 hover:bg-slate-700/80 p-3 text-slate-100">
                <FileText size={18} className="shrink-0 text-cyan-400" />
                <span className="min-w-0 flex-1"><b>Hướng dẫn sử dụng AI Workspace (TL1)</b><span className="block text-xs text-slate-300">Tệp PDF, bản mới nhất trên GitHub</span></span>
                <Download size={16} className="shrink-0" />
              </a>
            </li>
            <li className="text-slate-300 leading-relaxed">
              Tài liệu khác (Cài đặt và Vận hành AI Platform – TL2, Hướng dẫn Bản Giáo dục – TL3):{' '}
              <a href={DOCS_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>kho ai-os-reference <ExternalLink size={12} /></a>.
              Câu hỏi thường gặp, hướng dẫn cài đặt:{' '}
              <a href={GUIDE_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>Wiki AI Workspace <ExternalLink size={12} /></a>.
            </li>
          </ul>
        </Section>

        <Section title="Về iThunder AI OS" icon={Server}>
          <p className="text-sm text-slate-300 leading-relaxed">
            iThunder AI OS là nền tảng AI cho Tổ chức do Trung tâm AI-TECH, Trường Đại học Văn Lang phát triển, gồm AI Platform,
            AI Gateway và ứng dụng AI Workspace.
          </p>
          <ul className="mt-3 grid gap-3 sm:grid-cols-3">
            {ABOUT.map(({ icon, title, text }) => {
              const Icon = icon;
              return (
                <li key={title} className="text-sm leading-relaxed">
                  <span className="flex items-center gap-2 font-bold text-white"><Icon size={16} className="shrink-0 text-cyan-400" /> {title}</span>
                  <p className="mt-1 text-slate-300">{text}</p>
                </li>
              );
            })}
          </ul>
        </Section>

        <footer className="mt-6 pt-4 border-t border-slate-700/50 text-xs text-slate-400 leading-relaxed">
          Góp ý, báo lỗi, đặt hàng phát triển:{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className={linkCls}><Mail size={12} /> {CONTACT_EMAIL}</a>.
          Không gửi PassCode hay địa chỉ AI Gateway nội bộ qua kênh công khai.
        </footer>
      </main>
    </div>
  );
}
