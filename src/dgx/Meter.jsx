// Thanh đo phần trăm (GPU, bộ nhớ, ổ đĩa): nhỏ ở thanh quản trị, lớn ở trang Quản trị
export default function Meter({ label, percent, detail = '', large = false }) {
  const color = percent >= 90 ? 'bg-red-500' : percent >= 75 ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <div title={large ? undefined : detail}>
      <div className={`flex items-baseline justify-between text-fg-muted ${large ? 'gap-2 text-sm' : 'text-[10px]'}`}>
        <span className={large ? 'truncate' : 'whitespace-nowrap'}>{label}</span>
        <span className="shrink-0 tabular-nums">
          {large && detail && <span className="mr-3">{detail}</span>}
          <span className={large ? 'font-semibold text-fg-strong' : ''}>{percent == null ? '--' : `${percent}%`}</span>
        </span>
      </div>
      <div className={`rounded-full bg-elevated overflow-hidden ${large ? 'mt-1.5 h-2' : 'mt-0.5 h-1'}`}><div className={`h-full ${color}`} style={{ width: `${percent ?? 0}%` }} /></div>
    </div>
  );
}
