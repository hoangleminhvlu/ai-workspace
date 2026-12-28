/**
 * Xác thực FaceID bằng Liveness theo người dùng (AI Platform: identity/face_policy.py), nằm trong mục Ảnh FaceID trong hồ sơ.
 * Quản trị viên bật khi cần xác minh chính chủ tài khoản, tắt khi đã tin tưởng; cần nhập lại PassCode.
 * Người dùng chỉ thấy thông báo khi đang bị bắt buộc.
 * policy: undefined = AI Platform bản cũ chưa có chức năng (ẩn); null = không đọc được trạng thái.
 */
import React, { useState } from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { identityAPI } from '../../services/api';
import { Button, Notice } from './shared';
import { formatDateTime } from './utils';

export default function FaceLivenessPolicy({ policy, isAdmin, uid, disabled, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  if (policy === undefined) return null;
  const required = Boolean(policy?.required);
  if (!isAdmin) {
    return required ? (
      <Notice notice={{ type: 'warning', text: 'Quản trị viên yêu cầu bạn xác thực FaceID bằng Liveness (quay mặt, há miệng theo hướng dẫn) ở mỗi lần đăng nhập. PassTime và thiết bị tin cậy tạm thời không áp dụng.' }} />
    ) : null;
  }

  const change = async () => {
    const next = !required;
    if (!window.confirm(next
      ? 'Bật Xác thực FaceID bằng Liveness? Mọi phiên đang mở của người dùng bị ngắt ngay (việc chưa lưu có thể mất). Từ lần đăng nhập sau, người dùng phải qua kiểm tra người thật mỗi lần, trên Web và ứng dụng. PassTime không còn tác dụng và mọi điện thoại bị bỏ tin cậy.'
      : 'Đã tin tưởng người dùng này? Tắt Liveness thì ứng dụng trở lại quy trình FaceID đơn giản, PassTime và thiết bị tin cậy có tác dụng trở lại.')) return;
    setBusy(true); setNotice(null);
    try {
      const res = await identityAPI.setUserFaceLiveness(uid, next);
      if (res?.status === 'SUCCESS') { onChanged(res.liveness); setNotice({ type: 'success', text: res.message }); }
      else setNotice({ type: 'error', text: typeof res?.detail === 'string' ? res.detail : 'Không cập nhật được yêu cầu Liveness.' });
    } finally { setBusy(false); }
  };

  const Icon = required ? ShieldAlert : ShieldCheck;
  return (
    <div className={`flex flex-col gap-2 rounded-xl border p-3 ${required ? 'border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/20' : 'border-line bg-elevated'}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Icon size={16} className={`shrink-0 ${required ? 'text-amber-600 dark:text-amber-400' : 'text-fg-muted'}`} />
        <div className="min-w-[12rem] flex-1">
          <div className="text-xs font-semibold text-fg">Xác thực FaceID bằng Liveness</div>
          <div className="text-[11px] text-fg-muted">
            {policy === null ? 'Không đọc được trạng thái: AI Platform đang coi như bắt buộc.'
              : required ? `Đang bắt buộc ở mọi lần đăng nhập${policy.updated_at ? ` · từ ${formatDateTime(policy.updated_at)}` : ''}`
                : 'Không bắt buộc: ứng dụng chỉ kiểm tra khi đăng ký khuôn mặt hoặc thiết bị mới; Web theo cấu hình của Tổ chức.'}
          </div>
        </div>
        {policy !== null && (
          <Button variant={required ? 'secondary' : 'primary'} icon={required ? ShieldCheck : ShieldAlert} busy={busy} disabled={disabled} onClick={change}>
            {required ? 'Đã tin tưởng, tắt Liveness' : 'Bật Liveness'}
          </Button>
        )}
      </div>
      <p className="text-[11px] text-fg-muted leading-relaxed">
        Bật khi cần xác minh người đang dùng tài khoản đúng là chính chủ. Nếu ảnh trong hồ sơ không đạt hoặc không đúng người, hãy Xóa FaceID để
        đăng ký lại. Bật Liveness ngắt mọi phiên đang mở của người dùng.
      </p>
      <Notice notice={notice} onClose={() => setNotice(null)} />
    </div>
  );
}
