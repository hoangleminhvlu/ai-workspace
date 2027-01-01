// Bản AI Workspace cho NVIDIA DGX Spark: AI Gateway / AI Platform cài ngay trên máy này, nên không chọn AI Gateway.
// Bật khi build (npm run build:dgx, .env.dgx). Các bản khác: DGX = false.
// Không trình khóa thiết bị (App.jsx): AI Platform quét FaceID có kiểm tra người thật mỗi lần và không đòi mã qua Email,
// như với trình duyệt. Quy tắc này nằm ở AI Platform, bản DGX không nới lỏng gì.
export const DGX = import.meta.env?.VITE_EDITION === 'dgx';

// Dò theo thứ tự: AI Gateway (nginx, cổng 80) trước, rồi thẳng AI Platform. Chỉ địa chỉ của chính máy này.
export const LOCAL_GATEWAYS = ['http://localhost', 'http://localhost:8088'];
