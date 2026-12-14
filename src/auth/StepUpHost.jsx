/**
 * Hộp thoại nhập lại PassCode dùng chung cho mọi trang (api.js: setDefaultStepUpHandler). Trang có hộp thoại riêng (Quản trị Định danh,
 * On-Clouds, Bản Giáo dục...) đăng ký setStepUpHandler và được ưu tiên. Cần nhất khi đăng nhập bằng thiết bị tin cậy (không quét FaceID):
 * tải tệp Kho, kết thúc nhóm, hỏi mô hình On-Clouds với dữ liệu Kho... đều trả HTTP 428 tới khi nhập lại PassCode.
 */
import React, { useEffect, useState } from 'react';
import { setDefaultStepUpHandler } from '../services/api';
import StepUpDialog from '../pages/identity/StepUpDialog';

export default function StepUpHost() {
  const [request, setRequest] = useState(null);   // { message, resolve }

  useEffect(() => {
    setDefaultStepUpHandler((message) => new Promise(resolve => setRequest({ message, resolve })));
    return () => setDefaultStepUpHandler(null);
  }, []);

  if (!request) return null;
  return <StepUpDialog request={request} minutes={10} onDone={(ok) => { request.resolve(ok); setRequest(null); }} />;
}
