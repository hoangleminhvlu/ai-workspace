// Trang Đăng nhập của bản DGX Spark: chỉ PassCode. Máy chủ luôn là AI Platform trên chính máy này (src/dgx/edition.js);
// chưa phản hồi (máy vừa bật) thì tự thử lại, không hỏi địa chỉ.
import { useEffect, useRef, useState } from 'react';
import { CircleAlert, Loader2 } from 'lucide-react';

const DIGITS = 6;
const RETRY_MS = 3000;

function ServerLine({ org, waiting }) {
  const ok = org.status === 'ok';
  return (
    <div role="status" className="flex items-start gap-3 text-sm">
      <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${ok ? 'bg-emerald-400' : 'bg-amber-400 motion-safe:animate-pulse'}`} />
      <div className="min-w-0">
        <p className="font-semibold text-slate-100 break-words">{ok ? org.orgName : waiting ? 'AI Platform chưa phản hồi' : 'Đang kết nối AI Platform trên máy này'}</p>
        <p className="text-slate-400">
          {ok ? 'AI Platform trên máy này đã sẵn sàng' : waiting ? 'Máy vừa bật có thể cần một lúc. Ứng dụng đang tự thử lại.' : 'Vui lòng chờ trong giây lát'}
        </p>
      </div>
    </div>
  );
}

export default function DgxLoginScreen({ errorMessage, handlePasscodeSubmit, isLoading, joinOffer, loadOrgInfo, orgInfo, passcode, setErrorMessage, setJoinOffer, setPasscode, setViewState }) {
  const formRef = useRef(null);
  const inputRef = useRef(null);
  const [waiting, setWaiting] = useState(false);   // đã có ít nhất một lần không kết nối được
  const [focused, setFocused] = useState(false);
  const ready = orgInfo.status === 'ok';
  const message = joinOffer?.message || errorMessage;

  useEffect(() => {
    if (orgInfo.status === 'ok') { setWaiting(false); return undefined; }
    if (orgInfo.status !== 'error') return undefined;
    setWaiting(true);
    const timer = setTimeout(() => loadOrgInfo(), RETRY_MS);
    return () => clearTimeout(timer);
  }, [orgInfo, loadOrgInfo]);

  // Bị từ chối: xóa ô để nhập lại ngay
  useEffect(() => {
    if (!message) return;
    setPasscode('');
    inputRef.current?.focus();
  }, [message, setPasscode]);

  const change = (e) => {
    const value = e.target.value.replace(/\D/g, '').slice(0, DIGITS);
    if (value && message) { setErrorMessage(''); setJoinOffer(null); }
    setPasscode(value);
  };

  // Đủ 6 số và máy chủ đã sẵn sàng: tự gửi, không cần bấm nút
  useEffect(() => {
    if (ready && passcode.length === DIGITS) formRef.current?.requestSubmit();
  }, [passcode, ready]);

  return (
    <div className="w-screen h-app overflow-y-auto bg-[#060b13] text-slate-200 antialiased select-none">
      <div aria-hidden="true" className="fixed inset-y-0 right-0 left-[30rem] bg-cover bg-left" style={{ backgroundImage: "linear-gradient(90deg, rgb(6 11 19), transparent 12rem), url('/background.jpg')" }} />
      <div className="relative min-h-full w-full max-w-[30rem] flex flex-col justify-between gap-10 px-8 py-10 sm:px-14">
        <img src="/logo.png" alt="iThunder Clouds" className="w-40 aspect-[3/1] object-contain object-left" />

        <form ref={formRef} onSubmit={handlePasscodeSubmit}>
          <h1 className="text-4xl font-bold tracking-tight text-white leading-tight">iThunder AI OS</h1>
          <p className="mt-2 text-base text-slate-300">trên DGX Spark</p>

          <label htmlFor="dgx-passcode" className="mt-10 block text-sm font-semibold text-slate-200">Nhập PassCode 6 số</label>
          {/* Một ô nhập thật phủ lên 6 ô hiển thị: dán, xóa, trình đọc màn hình hoạt động như ô thường */}
          <div className="relative mt-3">
            <div aria-hidden="true" className="grid grid-cols-6 gap-2">
              {Array.from({ length: DIGITS }, (_, i) => {
                const active = focused && i === Math.min(passcode.length, DIGITS - 1);
                return (
                  <span key={i} className={`h-14 rounded-lg border-2 flex items-center justify-center bg-slate-900/80 transition-colors ${active ? 'border-cyan-400' : message ? 'border-red-400/70' : 'border-slate-600'}`}>
                    {i < passcode.length && <span className="h-3 w-3 rounded-full bg-white" />}
                  </span>
                );
              })}
            </div>
            <input id="dgx-passcode" ref={inputRef} type="password" inputMode="numeric" autoComplete="one-time-code" autoFocus
              maxLength={DIGITS} value={passcode} onChange={change} readOnly={isLoading}
              onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
              aria-invalid={Boolean(message)} aria-describedby={message ? 'dgx-passcode-error' : undefined}
              className="absolute inset-0 h-full w-full cursor-text opacity-0" />
          </div>

          <div className="mt-4 min-h-12 text-sm">
            {message ? (
              <p id="dgx-passcode-error" role="alert" className="flex items-start gap-2 text-red-300">
                <CircleAlert size={16} className="mt-0.5 shrink-0" /><span>{message}</span>
              </p>
            ) : isLoading ? (
              <p className="flex items-center gap-2 text-slate-300"><Loader2 size={16} className="motion-safe:animate-spin" />Đang kiểm tra PassCode</p>
            ) : (
              <p className="text-slate-400">Bước tiếp theo: nhìn vào camera để xác thực FaceID.</p>
            )}
          </div>
          <button type="button" onClick={() => { setErrorMessage(''); setViewState('GET_CODE'); }}
            className="mt-2 text-sm font-semibold text-cyan-300 hover:text-cyan-200 hover:underline">
            Quên PassCode
          </button>
        </form>

        <ServerLine org={orgInfo} waiting={waiting} />
      </div>
    </div>
  );
}
