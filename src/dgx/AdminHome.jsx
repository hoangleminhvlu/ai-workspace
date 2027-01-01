// Trang Quản trị AI Platform trên DGX Spark (/admin): trang đầu tiên của Quản trị viên sau khi đăng nhập.
// Chỉ đọc và dẫn tới các trang quản trị dùng chung của mọi bản AI Workspace; quyền thật do AI Platform kiểm tra ở từng API.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, CircleAlert, CircleCheck, Loader2, RefreshCw } from 'lucide-react';
import { gatewayAPI, identityAPI, systemAPI } from '../services/api';
import { ACTION_LABELS, formatDateTime } from '../pages/identity/utils';
import { loadedModels, machineLoad } from './machineLoad';
import { accessMode, pendingIssues } from './accessMode';
import Meter from './Meter';

const REFRESH_MS = 30000;
const SERVICE_STATE = {
  ok: ['Hoạt động', 'bg-emerald-500'], warning: ['Cần xử lý', 'bg-amber-500'], error: ['Lỗi', 'bg-red-500'],
  disabled: ['Tắt', 'bg-slate-400'], unknown: ['Chưa gọi', 'bg-slate-400'],
};
const number = (value) => (Number.isFinite(value) ? value.toLocaleString('vi-VN') : '--');
const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function Panel({ title, action, onAction, children, className = '' }) {
  return (
    <section className={`bg-panel border border-line rounded-xl min-w-0 ${className}`}>
      <div className="flex items-center justify-between gap-3 px-5 pt-4">
        <h2 className="text-sm font-semibold text-fg-strong">{title}</h2>
        {action && (
          <button type="button" onClick={onAction} className="flex items-center gap-0.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline">
            {action}<ChevronRight size={14} />
          </button>
        )}
      </div>
      <div className="px-5 pt-3 pb-5">{children}</div>
    </section>
  );
}

const Row = ({ label, children }) => (
  <div className="flex items-baseline justify-between gap-4 py-2 border-b border-line last:border-0 text-sm">
    <span className="text-fg-muted shrink-0">{label}</span>
    <span className="text-fg-strong text-right break-words min-w-0">{children}</span>
  </div>
);
const Missing = ({ children }) => <p className="text-sm text-fg-muted">{children}</p>;

function Issues({ status, error, onOpen }) {
  if (!status) {
    return (
      <div role="status" className="flex items-center gap-3 rounded-xl border border-line bg-panel px-5 py-4 text-sm text-fg-muted">
        {error ? <CircleAlert size={20} className="text-red-500 shrink-0" /> : <Loader2 size={20} className="motion-safe:animate-spin shrink-0" />}
        {error || 'Đang kiểm tra các dịch vụ của AI Platform'}
      </div>
    );
  }
  const issues = pendingIssues(status);
  if (!issues.length) {
    return (
      <div role="status" className="flex items-center gap-3 rounded-xl border border-line bg-panel px-5 py-4">
        <CircleCheck size={20} className="text-emerald-500 shrink-0" />
        <p className="text-sm font-semibold text-fg-strong">AI Platform hoạt động bình thường</p>
      </div>
    );
  }
  return (
    <section role="status" className="rounded-xl border border-amber-500/50 bg-panel px-5 py-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-fg-strong">{issues.length} việc cần xử lý</h2>
        <button type="button" onClick={onOpen} className="flex items-center gap-0.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline">Xem chi tiết<ChevronRight size={14} /></button>
      </div>
      <ul className="mt-2 flex flex-col gap-2">
        {issues.map((issue, i) => (
          <li key={i} className="flex items-start gap-2 text-sm">
            <CircleAlert size={16} className={`mt-0.5 shrink-0 ${issue.level === 'warning' ? 'text-amber-500' : 'text-red-500'}`} />
            <span className="min-w-0 break-words text-fg"><b className="font-semibold text-fg-strong">{issue.title}:</b> {issue.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function AdminHome() {
  const navigate = useNavigate();
  const [data, setData] = useState({});
  const [loading, setLoading] = useState(false);
  const alive = useRef(true);

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    const now = new Date();
    const put = (key) => (res) => { if (alive.current) setData(d => ({ ...d, [key]: res })); };
    // Mỗi phần hiện ngay khi có dữ liệu: một dịch vụ chậm hoặc lỗi không làm trống cả trang
    await Promise.allSettled([
      systemAPI.getStatus(refresh).then(put('status')),
      systemAPI.getMetrics().then(put('metrics')),
      systemAPI.getAiUsage({ granularity: 'day', start: day(new Date(now.getFullYear(), now.getMonth(), 1)), end: day(now) }).then(put('usage')),
      identityAPI.getAccountPool().then(put('pool')),
      identityAPI.getMyPermissions().then(put('me')),
      identityAPI.listAudit({ limit: 6 }).then(put('audit')),
      gatewayAPI.getPolicy().then(put('policy')),
    ]);
    if (alive.current) setLoading(false);
  }, []);

  useEffect(() => {
    alive.current = true;
    load();
    const timer = setInterval(() => load(), REFRESH_MS);
    return () => { alive.current = false; clearInterval(timer); };
  }, [load]);

  const status = data.status?.status === 'SUCCESS' ? data.status : null;
  const metrics = data.metrics?.status === 'SUCCESS' ? data.metrics : null;
  const usage = data.usage?.status === 'SUCCESS' ? data.usage : null;
  const pool = typeof data.pool?.free === 'number' ? data.pool : null;
  const audit = Array.isArray(data.audit?.items) ? data.audit.items : null;
  const machine = machineLoad(metrics);
  const models = loadedModels(metrics);
  const platform = status?.platform;
  const canInvite = Boolean(data.me?.permissions?.includes('identity.channel.invite'));
  const mode = accessMode(data.policy);
  const wait = (res, text) => <Missing>{res === undefined ? 'Đang tải' : res?.detail || text}</Missing>;

  return (
    <div className="w-screen h-app flex flex-col bg-app text-fg antialiased overflow-hidden">
      <header className="h-14 shrink-0 border-b border-line bg-panel px-6 flex items-center justify-between gap-4">
        <div className="flex items-baseline gap-3 min-w-0">
          <h1 className="text-base font-semibold text-fg-strong whitespace-nowrap">Quản trị AI Platform</h1>
          {platform && <span className="text-sm text-fg-muted truncate">{platform.org_name}</span>}
        </div>
        <button type="button" onClick={() => load(true)} disabled={loading}
          className="shrink-0 flex items-center gap-1.5 rounded-lg border border-line bg-elevated px-3 py-1.5 text-xs font-medium text-fg hover:bg-hover disabled:opacity-60">
          <RefreshCw size={14} className={loading ? 'motion-safe:animate-spin' : ''} />Kiểm tra lại
        </button>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-6xl flex flex-col gap-5">
          <Issues status={status} error={data.status && !status ? data.status.detail || 'Không lấy được trạng thái AI Platform.' : ''} onOpen={() => navigate('/analytics?tab=platform')} />

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
            <div className="lg:col-span-3 flex flex-col gap-5 min-w-0">
              <Panel title="Máy chủ DGX Spark" action="Giám sát" onAction={() => navigate('/analytics')}>
                {machine ? (
                  <div className="flex flex-col gap-4">
                    <Meter large label={machine.gpuName || 'GPU'} percent={machine.gpu} detail={machine.temperature != null ? `${machine.temperature} °C` : ''} />
                    <Meter large label={machine.memoryLabel} percent={machine.memory} detail={machine.memoryText} />
                    {machine.disks.map(d => <Meter key={d.mount} large label={`Ổ đĩa ${d.mount}`} percent={d.percent} detail={d.text} />)}
                    <p className="text-sm text-fg-muted break-words">Mô hình đang chạy: <span className="text-fg-strong">{models.length ? models.join(', ') : 'chưa có'}</span></p>
                  </div>
                ) : wait(data.metrics, 'Chưa có số đo của máy. Khai báo nguồn giám sát trong ai_runtimes.json của AI Platform.')}
              </Panel>

              <Panel title="Dịch vụ" action="Chi tiết" onAction={() => navigate('/analytics?tab=platform')}>
                {status ? (
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-8">
                    {status.services.map(s => {
                      const [label, dot] = SERVICE_STATE[s.state] || SERVICE_STATE.unknown;
                      return (
                        <li key={s.id} className="flex items-center gap-2 py-2 border-b border-line text-sm min-w-0">
                          <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
                          <span className="truncate text-fg-strong" title={s.role}>{s.name}</span>
                          <span className="ml-auto shrink-0 text-xs text-fg-muted">{label}</span>
                        </li>
                      );
                    })}
                  </ul>
                ) : wait(data.status, 'Không lấy được trạng thái dịch vụ.')}
              </Panel>

              <Panel title="Thao tác quản trị gần đây" action="Nhật ký" onAction={() => navigate('/identity?tab=audit')}>
                {audit?.length ? (
                  <ul>
                    {audit.map(i => (
                      <li key={i.id} className="flex items-baseline gap-3 py-2 border-b border-line last:border-0 text-sm min-w-0">
                        <span className="min-w-0 truncate text-fg-strong">{ACTION_LABELS[i.action] || i.action}{!i.success && <span className="text-red-600 dark:text-red-400"> (không thành công)</span>}</span>
                        <span className="min-w-0 truncate text-fg-muted">{i.actor_name}</span>
                        <span className="ml-auto shrink-0 text-xs text-fg-muted tabular-nums">{formatDateTime(i.created_at)}</span>
                      </li>
                    ))}
                  </ul>
                ) : audit ? <Missing>Chưa có thao tác nào.</Missing> : wait(data.audit, 'Không tải được nhật ký.')}
              </Panel>
            </div>

            <div className="lg:col-span-2 flex flex-col gap-5 min-w-0">
              <Panel title="Kết nối vào máy chủ này" action={canInvite ? 'Tệp mời' : ''} onAction={() => navigate('/identity?tab=invites')}>
                <Row label="AI Gateway">{platform?.gateway_url || '--'}</Row>
                <Row label="Mạng nội bộ">http:// hoặc https://</Row>
                <Row label="Từ Internet">{mode.outside}</Row>
                <Row label="Chế độ truy cập">{mode.label}</Row>
                <Row label="Secure Contact Points">{data.me === undefined ? '--' : canInvite ? 'Đang bật' : 'Chưa bật'}</Row>
              </Panel>

              <Panel title="Tài khoản" action="Quản lý" onAction={() => navigate('/identity?tab=users')}>
                {pool ? (
                  <>
                    <Row label="Đang hoạt động">{number(pool.active)}</Row>
                    <Row label="Chưa có PassCode">{number(pool.inactive)}</Row>
                    <Row label="Tạm khóa">{number(pool.suspended)}</Row>
                    <Row label="Còn cấp được">{number(pool.free)}</Row>
                  </>
                ) : wait(data.pool, 'Không tải được số tài khoản.')}
              </Panel>

              <Panel title="AI Tokens tháng này" action="Thống kê" onAction={() => navigate('/analytics?tab=usage')}>
                {usage ? (
                  <>
                    <Row label="Chạy trên máy chủ này">{number(usage.locations?.onpremise?.total_tokens)}</Row>
                    <Row label="Dịch vụ AI On-Clouds">{number(usage.locations?.onclouds?.total_tokens)}</Row>
                    <Row label="Lượt hỏi">{number(usage.totals?.requests)}</Row>
                  </>
                ) : wait(data.usage, 'Không tải được số liệu AI Tokens.')}
              </Panel>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
