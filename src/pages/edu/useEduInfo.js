// Bản Giáo dục có bật trên AI Platform đang kết nối không (GET /api/edu/info, có ở mọi phiên bản; AI Platform cũ trả 404
// => coi như tắt). Đọc một lần cho mỗi phiên đăng nhập (khóa theo mã truy cập), các trang dùng chung kết quả.
import { useEffect, useState } from 'react';
import { eduAPI } from '../../services/api';

let cached = { token: null, promise: null };

const currentToken = () => { try { return localStorage.getItem('tara_token') || ''; } catch { return ''; } };

export const loadEduInfo = () => {
  const token = currentToken();
  if (!token) return Promise.resolve(null);
  if (cached.token !== token || !cached.promise) {
    cached = {
      token,
      promise: eduAPI.info().then(res => (res?.status === 'SUCCESS' ? res : null)).catch(() => null),
    };
  }
  return cached.promise;
};

// reloadKey: đọc lại khi giá trị đổi (thanh tab của giao diện gọn gắn sẵn trước khi đăng nhập, đọc lại khi hiện ra)
export default function useEduInfo(reloadKey) {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    let alive = true;
    loadEduInfo().then(res => { if (alive) setInfo(res); });
    return () => { alive = false; };
  }, [reloadKey]);
  return info;
}
