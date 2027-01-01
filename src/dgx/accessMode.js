// Cách máy trạm khác vào AI Platform trên DGX Spark, theo chế độ Tổ chức đặt (GET /api/gateway/policy).
const MODES = {
  parallel: { label: 'Song song', outside: 'https:// hoặc Secure Contact Points' },
  enhanced: { label: 'Tăng cường', outside: 'https:// hoặc Secure Contact Points; riêng việc quản trị phải qua Secure Contact Points' },
  closed: { label: 'Đóng', outside: 'Chỉ Secure Contact Points' },
};

export function accessMode(policy) {
  return MODES[policy?.mode] || MODES.parallel;      // AI Platform cũ chưa có API này: như "Song song"
}

// Việc cần Quản trị viên xử lý: dịch vụ lỗi trước, rồi cảnh báo cấu hình
export function pendingIssues(status) {
  const rank = { error: 0, danger: 0, warning: 1 };
  return [
    ...(status?.services || []).filter(s => s.state in rank).map(s => ({ level: s.state, title: s.name, text: s.detail })),
    ...(status?.warnings || []).filter(w => w.level in rank).map(w => ({ level: w.level, title: 'Cấu hình', text: w.message })),
  ].sort((a, b) => rank[a.level] - rank[b.level]);
}
