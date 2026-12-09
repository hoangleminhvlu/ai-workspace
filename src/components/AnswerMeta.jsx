// Thông tin phiên trả lời của Trợ lý AI, dùng chung cho khung AI Chat/Work và Trao đổi trực tuyến:
// nhãn On-Premises / On-Clouds, dòng giờ bắt đầu → kết thúc · thời lượng · số token (đang trả lời: đồng hồ chạy).
import { useEffect, useState } from 'react';
import { Clock, Coins, Loader2, CircleAlert, Shuffle, Info } from 'lucide-react';
import { LOCATION, formatClock, formatCount, formatDuration, toDate } from './answerFormat';

export function LocationChip({ location }) {
  const loc = LOCATION[location];
  if (!loc) return null;
  return (
    <span className={`inline-flex items-center gap-1 px-1.5 py-px rounded-full border text-[11px] sm:text-[10px] font-semibold ${loc.cls}`} title={loc.title}>
      <loc.Icon size={10} /> {loc.label}
    </span>
  );
}

// Chế độ Tự động: ý định câu hỏi AI Gateway nhận ra, lý do chọn mô hình (meta.route do AI Platform gửi)
export function RouteChip({ route, pending }) {
  if (!route && !pending) return null;
  const label = route ? `Tự động · ${route.intent_label}` : 'Tự động';
  return (
    <span className="inline-flex items-center gap-1 px-1.5 py-px rounded-full border text-[11px] sm:text-[10px] font-semibold text-violet-700 dark:text-violet-300 bg-violet-500/10 border-violet-500/30"
      title={route ? `AI Gateway: ${route.reason}` : 'AI Gateway đang chọn mô hình cho câu hỏi'}>
      <Shuffle size={10} /> {label}
    </span>
  );
}

// Khuyến cáo của AI Gateway (mô hình On-Clouds phù hợp hơn nhưng không dùng, hoặc giữ On-Premise vì dữ liệu nội bộ)
export function RouteNote({ route, className = '' }) {
  if (!route?.note) return null;
  return (
    <div className={`flex items-start gap-1 px-1 mt-0.5 text-[12px] sm:text-[10px] text-fg-subtle ${className}`}>
      <Info size={12} className="mt-px shrink-0 sm:w-2.5 sm:h-2.5" /> <span className="min-w-0 break-words">{route.note}</span>
    </div>
  );
}

// Đồng hồ chạy trong lúc Trợ lý AI đang trả lời
function Elapsed({ since }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const start = toDate(since);
  return start ? <span>{formatDuration(Math.max(0, now - start.getTime()))}</span> : null;
}

/**
 * meta: { pending, started_at, finished_at, duration_ms, first_token_ms, usage, sources, status, runtime_name }
 * at: thời điểm dự phòng khi meta chưa có started_at; className: căn trái / phải theo bong bóng
 */
export function AnswerFooter({ meta, at, className = '' }) {
  const usage = meta.usage;
  const detail = [
    meta.runtime_name && `Máy chủ AI: ${meta.runtime_name}`,
    meta.first_token_ms != null && `Token đầu tiên sau ${formatDuration(meta.first_token_ms)}`,
    meta.sources != null && `${meta.sources} nguồn trích dẫn từ Kho Tri thức`,
    usage && `Token: ${formatCount(usage.input_tokens)} vào (Prompt + ngữ cảnh) · ${formatCount(usage.output_tokens)} ra (câu trả lời)`,
  ].filter(Boolean).join('\n');
  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 mt-0.5 text-[11px] sm:text-[10px] text-fg-subtle ${className}`} title={detail || undefined}>
      <span className="inline-flex items-center gap-1">
        <Clock size={10} />
        {formatClock(meta.started_at || at)}
        {meta.finished_at && !meta.pending && <> → {formatClock(meta.finished_at)}</>}
      </span>
      {meta.pending ? (
        <span className="inline-flex items-center gap-1"><Loader2 size={10} className="animate-spin" /> đang trả lời · <Elapsed since={meta.started_at || at} /></span>
      ) : (
        <>
          {meta.duration_ms != null && <span>· {formatDuration(meta.duration_ms)}</span>}
          {usage && (
            <span className="hidden sm:inline-flex items-center gap-1">· <Coins size={10} /> {formatCount(usage.total_tokens)} token
              <span className="hidden sm:inline">({formatCount(usage.input_tokens)} vào · {formatCount(usage.output_tokens)} ra)</span>
            </span>
          )}
          {meta.status === 'refused' && <span>· không gọi mô hình (Kho Tri thức chưa có thông tin)</span>}
          {meta.status === 'error' && <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">· <CircleAlert size={10} /> lỗi</span>}
        </>
      )}
    </div>
  );
}
