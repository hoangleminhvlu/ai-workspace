// Tiện ích dùng chung của trang Lớp Học phần (Bản Giáo dục)

export const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
export const WEEKDAY_LABEL = { T2: 'Thứ Hai', T3: 'Thứ Ba', T4: 'Thứ Tư', T5: 'Thứ Năm', T6: 'Thứ Sáu', T7: 'Thứ Bảy', CN: 'Chủ Nhật' };

export const ROLE_LABEL = {
  student: 'Sinh viên', teacher: 'GV phụ trách', coteacher: 'GV cùng dạy', supervisor: 'Giám sát học vụ',
};
export const ROLE_CLS = {
  student: 'bg-sky-50 dark:bg-sky-950/30 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-900/50',
  teacher: 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50',
  coteacher: 'bg-teal-50 dark:bg-teal-950/30 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-900/50',
  supervisor: 'bg-violet-50 dark:bg-violet-950/30 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-900/50',
};
export const KIND_LABEL = { lecture: 'Lý thuyết', lab: 'Nhóm TH', course: 'Lớp chung' };
export const TERM_STATUS_LABEL = {
  planning: 'Lập kế hoạch', open: 'Mở đăng ký', teaching: 'Đang dạy', closed: 'Đã kết thúc', archived: 'Lưu trữ',
};
export const CLASS_STATUS_LABEL = { open: 'Mở', closed: 'Đóng', cancelled: 'Hủy' };

// Vai trò được tự đăng ký Lớp HP (Backend vẫn kiểm tra khóa áp dụng, thời hạn, sĩ số)
export const STUDENT_ROLES = ['shared', 'intern'];
export const TEACHER_ROLES = ['admin', 'manager', 'active', 'idle', 'member', 'partner'];

export const termName = (term) => term?.name || (term?.term_id ? `Học kỳ ${term.term_id}` : '');

// "T3 07:00–09:25 · CS3.F.02.01 · tuần 36–52/2026"
export const weeksText = (weeks) => (weeks || []).map(w => (
  w.from_year === w.to_year
    ? `${w.from_week}–${w.to_week}/${w.to_year}`
    : `${w.from_week}/${w.from_year}–${w.to_week}/${w.to_year}`
)).join(', ');

export const slotText = (s) => [`${s.weekday} ${s.start}–${s.end}`, s.room, s.weeks?.length ? `tuần ${weeksText(s.weeks)}` : '']
  .filter(Boolean).join(' · ');

export const scheduleText = (schedule) => (schedule?.length ? schedule.map(slotText).join('; ') : 'Chưa có Thời khóa biểu');

// Tuần ISO 8601 của một ngày: { year, week }
export const isoWeek = (date = new Date()) => {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return { year: d.getUTCFullYear(), week: Math.ceil(((d - yearStart) / 86400000 + 1) / 7) };
};

// Ngày thứ Hai của tuần ISO
export const mondayOf = ({ year, week }) => {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() || 7) - 1) + (week - 1) * 7);
  return monday;
};

export const shiftWeek = ({ year, week }, delta) => isoWeek(new Date(mondayOf({ year, week }).getTime() + delta * 7 * 86400000 + 43200000));

const weekKey = (y, w) => y * 100 + w;

// Buổi học có diễn ra trong tuần không (buổi không ghi tuần = cả học kỳ)
export const slotInWeek = (slot, wk) => !slot.weeks?.length || slot.weeks.some(w => {
  const k = weekKey(wk.year, wk.week);
  return weekKey(w.from_year, w.from_week) <= k && k <= weekKey(w.to_year, w.to_week);
});

// Khoảng tuần của cả danh sách lớp (để gợi ý tuần đầu tiên có lịch)
export const firstWeekOf = (classes) => {
  let best = null;
  (classes || []).forEach(c => (c.schedule || []).forEach(s => (s.weeks || []).forEach(w => {
    const k = weekKey(w.from_year, w.from_week);
    if (!best || k < best.k) best = { k, year: w.from_year, week: w.from_week };
  })));
  return best && { year: best.year, week: best.week };
};

// Hai buổi trùng thứ, giao giờ, giao tuần (giống Backend, chỉ để cảnh báo trước khi gửi)
const ranges = (weeks) => (weeks || []).map(w => [weekKey(w.from_year, w.from_week), weekKey(w.to_year, w.to_week)]);
export const slotsClash = (a, b) => {
  if (a.weekday !== b.weekday || !(a.start < b.end && b.start < a.end)) return false;
  const ra = ranges(a.weeks); const rb = ranges(b.weeks);
  return !ra.length || !rb.length || ra.some(([x0, x1]) => rb.some(([y0, y1]) => x0 <= y1 && y0 <= x1));
};
export const classesClash = (a, b) => (a.schedule || []).some(x => (b.schedule || []).some(y => slotsClash(x, y)));

// Màu ổn định theo mã môn cho ô Thời khóa biểu
const PALETTE = [
  'bg-blue-50 border-blue-300 text-blue-900 dark:bg-blue-950/40 dark:border-blue-800 dark:text-blue-100',
  'bg-emerald-50 border-emerald-300 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-100',
  'bg-amber-50 border-amber-300 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-100',
  'bg-violet-50 border-violet-300 text-violet-900 dark:bg-violet-950/40 dark:border-violet-800 dark:text-violet-100',
  'bg-rose-50 border-rose-300 text-rose-900 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-100',
  'bg-cyan-50 border-cyan-300 text-cyan-900 dark:bg-cyan-950/40 dark:border-cyan-800 dark:text-cyan-100',
  'bg-lime-50 border-lime-300 text-lime-900 dark:bg-lime-950/40 dark:border-lime-800 dark:text-lime-100',
  'bg-fuchsia-50 border-fuchsia-300 text-fuchsia-900 dark:bg-fuchsia-950/40 dark:border-fuchsia-800 dark:text-fuchsia-100',
];
export const courseColor = (courseId) => {
  let h = 0;
  for (const ch of String(courseId || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
};

// <input type="datetime-local"> <-> ISO có múi giờ
export const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const fromLocalInput = (value) => (value ? new Date(value).toISOString() : null);
export const formatDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
};

export const splitOwnerIds = (text) => [...new Set(String(text || '').split(/[\s,;]+/).map(s => s.trim()).filter(Boolean))];

// Gom lớp lý thuyết với các nhóm TH của nó: [{ lecture, labs: [] }]
export const groupLectures = (classes) => {
  const lectures = (classes || []).filter(c => c.kind !== 'lab');
  return lectures.map(lec => ({
    lecture: lec,
    labs: (classes || []).filter(c => c.kind === 'lab' && c.course_id === lec.course_id && c.parent_section === lec.section),
  }));
};

export const seatsText = (c) => (c.capacity == null ? `${c.enrolled ?? 0} SV · chưa có sĩ số` : `${c.enrolled ?? 0}/${c.capacity} SV`);

// ---------------- Bài tập & bảng điểm (M5)
// Thành phần điểm theo trọng số môn (iAIP_edu_term_courses.weights, mặc định 30,20,20,30)
export const COMPONENT_LABEL = { th: 'Thực hành', gk: 'Giữa kỳ', bc: 'Báo cáo đồ án', ex: 'Thi cuối kỳ' };
export const ASSIGNMENT_STATUS_LABEL = { draft: 'Nháp', published: 'Đã giao', closed: 'Đã đóng' };
export const ASSIGNMENT_STATUS_CLS = {
  draft: 'bg-elevated text-fg-muted border-line',
  published: 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50',
  closed: 'bg-slate-100 dark:bg-slate-800/50 text-fg-muted border-line',
};
export const AI_STATUS_LABEL = { queued: 'Chờ chấm AI', running: 'Đang chấm AI', done: 'AI đã chấm', failed: 'Chấm AI lỗi' };
export const fmtScore = (v) => (v === null || v === undefined || v === '' ? '–' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 2 }));
export const fileSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);
export const isPast = (iso) => Boolean(iso) && new Date(iso).getTime() < Date.now();

// ---------------- Thi / Kiểm tra (M6)
export const EXAM_KIND_LABEL = { file: 'Tự luận / nộp tệp', quiz: 'Trắc nghiệm' };
export const EXAM_STATUS_LABEL = { draft: 'Nháp', scheduled: 'Đã xếp lịch', closed: 'Đã đóng' };
export const EXAM_PHASE_LABEL = { unscheduled: 'Chưa có giờ thi', before: 'Sắp thi', open: 'Đang thi', grace: 'Gia hạn nộp', after: 'Đã thi xong' };
export const EXAM_PHASE_CLS = {
  unscheduled: 'bg-elevated text-fg-muted border-line',
  before: 'bg-sky-50 dark:bg-sky-950/30 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-900/50',
  open: 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50',
  grace: 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-900/50',
  after: 'bg-slate-100 dark:bg-slate-800/50 text-fg-muted border-line',
};
export const examTimeText = (e) => {
  if (!e.start_at) return 'Chưa có giờ thi';
  const end = new Date(e.end_at);
  const sameDay = new Date(e.start_at).toDateString() === end.toDateString();
  return `${formatDateTime(e.start_at)} – ${sameDay ? end.toLocaleTimeString('vi-VN', { timeStyle: 'short' }) : formatDateTime(e.end_at)}`;
};

// ---------------- Tốt nghiệp & Thực tập (M7)
export const MENTOR_STATUS_LABEL = { '': 'Chưa có GVHD', proposed: 'Chờ GVHD duyệt', accepted: 'GVHD đã nhận', rejected: 'GVHD từ chối' };
export const MENTOR_STATUS_CLS = {
  '': 'bg-elevated text-fg-muted border-line',
  proposed: 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-900/50',
  accepted: 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50',
  rejected: 'bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-900/50',
};
export const COUNCIL_ROLE_LABEL = { chair: 'Chủ tịch', secretary: 'Thư ký', member: 'Thành viên' };
export const INTERN_STATUS_LABEL = { applied: 'Chờ duyệt', accepted: 'Đang thực tập', rejected: 'Bị từ chối', withdrawn: 'Đã rút' };
export const INTERN_STATUS_CLS = { ...MENTOR_STATUS_CLS, applied: MENTOR_STATUS_CLS.proposed, withdrawn: MENTOR_STATUS_CLS[''] };
export const DEVOPS_STATUS_LABEL = { building: 'Đang xây', running: 'Đang chạy', stopped: 'Không chạy', error: 'Lỗi', removed: 'Đã xóa' };
export const DEVOPS_STATUS_CLS = {
  building: MENTOR_STATUS_CLS.proposed, running: MENTOR_STATUS_CLS.accepted, stopped: MENTOR_STATUS_CLS[''],
  error: MENTOR_STATUS_CLS.rejected, removed: MENTOR_STATUS_CLS[''],
};
export const personText = (names, id) => (id ? `${names?.[id] || id}${names?.[id] ? ` (${id})` : ''}` : '–');
export const slotText2 = (s) => (s ? `${s.id} · ${s.start_at ? formatDateTime(s.start_at) : ''}${s.room ? ` · ${s.room}` : ''}` : '');
