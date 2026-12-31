// Nhập mã trong Email để kích hoạt tài khoản hoặc gia nhập Tổ chức. AI Platform gửi mã thay cho liên kết ở chế độ Đóng: người ở ngoài
// không mở được liên kết của AI Gateway, còn ứng dụng thì đang nối qua kênh bảo mật.
import { useState } from 'react';
import { CircleAlert, Loader2, MailCheck } from 'lucide-react';
import iThunderAPI from '../services/api';

const LENGTH = 14;   // XXXX-XXXXX-XXXXX; dấu gạch, chữ thường, O với 0 do AI Platform tự hiểu

export default function EmailCodeForm({ email: known = '', message, onDone }) {
  const [email, setEmail] = useState(known);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const letters = code.replace(/[^0-9a-z]/gi, '');

  const submit = async (e) => {
    e.preventDefault();
    if (busy || letters.length !== LENGTH || !email.trim()) return;
    setBusy(true); setError('');
    const res = await iThunderAPI.confirmEmailCode(email.trim(), letters);
    setBusy(false);
    if (res.status === 'SUCCESS') onDone(res.message);
    else setError(res.message || 'Không xác nhận được mã. Hãy thử lại!');
  };

  const field = 'w-full bg-[#162235]/60 text-slate-100 font-medium rounded-xl px-4 py-3 text-xs focus:outline-none border border-slate-700/60 focus:border-emerald-500';
  return (
    <form onSubmit={submit} className="space-y-3.5 text-left">
      {message && (
        <div role="status" className="p-3 bg-emerald-950/30 border border-emerald-900/30 text-emerald-300 text-[11px] rounded-xl flex items-start gap-2 leading-relaxed">
          <MailCheck size={14} className="shrink-0 mt-0.5" /> <span className="min-w-0 break-words">{message}</span>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="code-email" className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Email nhận mã *</label>
        <input id="code-email" type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="username@company.vn" className={field} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="email-code" className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Mã trong Email *</label>
        <input id="email-code" type="text" required value={code} onChange={e => { setCode(e.target.value.toUpperCase()); setError(''); }} maxLength={24}
          autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXXX-XXXXX" className={`${field} font-mono tracking-widest text-center`} />
      </div>
      {error && (
        <div role="alert" className="p-3 bg-red-950/30 border border-red-900/30 text-red-300 text-[11px] rounded-xl flex items-start gap-2 leading-relaxed">
          <CircleAlert size={13} className="shrink-0 mt-0.5" /> <span>{error}</span>
        </div>
      )}
      <button type="submit" disabled={busy || letters.length !== LENGTH || !email.trim()}
        className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 text-white font-bold text-xs rounded-xl py-3 flex items-center justify-center gap-2">
        {busy ? <Loader2 size={14} className="animate-spin" /> : 'Xác nhận mã'}
      </button>
    </form>
  );
}
