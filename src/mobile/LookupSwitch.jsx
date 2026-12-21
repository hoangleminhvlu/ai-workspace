// Tab "Tra cứu" của giao diện gọn: chuyển giữa Lịch sử Làm việc và Kho Dữ liệu (xem và tải lên) ngay trên thanh tiêu đề.
import { useNavigate } from 'react-router-dom';

const ITEMS = [
  { key: 'history', label: 'Lịch sử', to: '/history' },
  { key: 'data', label: 'Kho Dữ liệu', to: '/data' },
];

export default function LookupSwitch({ active, dataPath = '/data' }) {
  const navigate = useNavigate();
  return (
    <div role="tablist" aria-label="Tra cứu" className="flex-1 min-w-0 flex bg-elevated rounded-lg p-0.5 text-xs font-semibold">
      {ITEMS.map(i => (
        <button key={i.key} role="tab" aria-selected={active === i.key}
          onClick={() => active !== i.key && navigate(i.key === 'data' ? dataPath : i.to)}
          className={`flex-1 px-3 py-1.5 rounded-md transition-colors ${active === i.key ? 'bg-panel text-fg-strong shadow-sm' : 'text-fg-muted'}`}>
          {i.label}
        </button>
      ))}
    </div>
  );
}
