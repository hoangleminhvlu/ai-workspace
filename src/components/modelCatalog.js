// Ô chọn mô hình LLM dùng chung cho AI Chat/Work (ChatHeader) và Trợ lý AI của Trao đổi trực tuyến (comm/AiModelPicker):
// khóa "<runtime>::<tên>", nhãn hiển thị, nhóm theo Máy chủ AI.

export const modelKey = (runtime, name) => `${runtime}::${name}`;

// Chế độ "Tự động": AI Gateway (AI Platform, model_router) chọn mô hình theo từng câu hỏi; gửi aimodel = "auto", runtime rỗng.
// Nguyên tắc: ưu tiên Tri thức nội bộ và mô hình On-Premise, On-Clouds chỉ khi được quyền và có khuyến cáo.
export const AUTO_MODEL = 'auto';
export const AUTO_KEY = `::${AUTO_MODEL}`;
export const AUTO_LABEL = '🔀 Tự động (AI Gateway chọn mô hình)';
export const AUTO_TITLE = 'AI Gateway chọn mô hình theo từng câu hỏi: ưu tiên Tri thức nội bộ và mô hình On-Premise; '
  + 'chỉ dùng mô hình On-Clouds khi vai trò được dùng và có khuyến cáo (câu hỏi cần tra Internet, tác vụ nặng).';
export const isAuto = (name) => String(name || '').toLowerCase() === AUTO_MODEL;

export const parseModelKey = (key) => {
  const [runtime, ...name] = String(key || '').split('::');
  return { runtime, name: name.join('::') };
};

export const modelLabel = (model) => {
  const known = window.TARA_CONFIG?.MODEL_LIST?.[model.name];
  const cloud = model.location === 'onclouds' ? '☁ On-Clouds' : null;
  const info = [model.parameter_size, cloud, model.loaded ? '● sẵn sàng' : null].filter(Boolean).join(' · ');
  return known ? `${known}${cloud ? ` · ${cloud}` : ''}${model.loaded ? ' · ● sẵn sàng' : ''}` : `${model.name}${info ? ` (${info})` : ''}`;
};

export const groupModels = (models) => models.reduce((groups, model) => {
  const group = groups.find(g => g.runtime === model.runtime);
  if (group) group.models.push(model);
  else groups.push({ runtime: model.runtime, name: model.runtime_name, models: [model] });
  return groups;
}, []);
