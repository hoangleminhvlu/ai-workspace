// Chức năng của AI Platform đang kết nối: một AI Workspace dùng chung cho bản Doanh nghiệp 6.12.x và bản Giáo dục.
// AI Platform bản Giáo dục trả edition + features trong /api/org/info (công khai, đọc được trước khi đăng nhập).
// AI Platform 6.12.x (đóng băng) và bản Giáo dục cũ không trả => sau khi đăng nhập dò từng API: Giáo dục qua /api/edu/info,
// Trợ lý AI lập trình qua /api/agent/config (404 = AI Platform không có). Chỉ để ẩn / hiện giao diện; quyền vẫn do từng
// API kiểm tra. Kết quả dùng chung cho mọi trang, đọc lại khi đổi AI Gateway hoặc đổi phiên đăng nhập.
import { useEffect, useState } from 'react';
import iThunderAPI, { agentAPI, gatewayAPI } from '../services/api';
import { loadEduInfo } from '../pages/edu/useEduInfo';

// Ảnh RAG được khi AI Platform có OCR (khớp Config.OCR_IMAGE_EXTENSIONS của AI Platform)
export const OCR_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.tif', '.tiff', '.bmp', '.webp'];

export const EDITION_LABEL = { edu: 'Bản Giáo dục', enterprise: 'Bản Doanh nghiệp' };

// agent: 'enabled' | 'disabled' (AI Platform có nhưng Tổ chức chưa bật) | 'absent' (AI Platform không có) | 'unknown'
// ocr: AI Platform đọc được ảnh, PDF quét (OCR) khi RAG; AI Platform cũ không báo => false (chỉ nhận PDF có chữ, DOCX, TXT, MD)
const UNKNOWN = { source: 'none', edition: '', edu: false, agent: 'unknown', comm: true, mcpServer: true, ocr: false };

let cached = { key: null, promise: null };

const currentToken = () => { try { return localStorage.getItem('tara_token') || ''; } catch { return ''; } };

async function detect(token) {
  const org = await iThunderAPI.getOrgInfo();
  const f = org?.status === 'SUCCESS' && org.features && typeof org.features === 'object' ? org.features : null;
  if (f) {
    return { source: 'org', edition: String(org.edition || ''), edu: !!f.edu, agent: f.agent_api ? 'enabled' : 'disabled',
      comm: f.comm !== false, mcpServer: f.mcp_server !== false, ocr: !!f.ocr };
  }
  if (!token) return UNKNOWN;   // chưa đăng nhập: chưa dò được các API cần mã truy cập
  const [edu, agent] = await Promise.all([loadEduInfo(), agentAPI.getConfig()]);
  const agentState = agent?.status === 'SUCCESS' ? (agent.enabled ? 'enabled' : 'disabled')
    : agent?.httpStatus === 404 ? 'absent' : 'unknown';
  return { source: 'probe', edition: edu?.edition || (edu?.enabled ? 'edu' : 'enterprise'), edu: !!edu?.enabled,
    agent: agentState, comm: true, mcpServer: true, ocr: false };
}

export const loadGatewayFeatures = () => {
  const token = currentToken();
  const key = `${gatewayAPI.current()}|${token}`;
  if (cached.key !== key || !cached.promise) {
    const promise = detect(token).catch(() => UNKNOWN);
    cached = { key, promise };
    // Mất mạng / máy chủ lỗi: không giữ kết quả, lần sau dò lại
    promise.then(r => { if (r.agent === 'unknown' && cached.promise === promise) cached = { key: null, promise: null }; });
  }
  return cached.promise;
};

// reloadKey: đọc lại khi giá trị đổi (vd. viewState: trang Đăng nhập => Workspace sau khi có mã truy cập)
export default function useGatewayFeatures(reloadKey) {
  const [features, setFeatures] = useState(null);
  useEffect(() => {
    let alive = true;
    loadGatewayFeatures().then(f => { if (alive) setFeatures(f); });
    return () => { alive = false; };
  }, [reloadKey]);
  return features;
}
