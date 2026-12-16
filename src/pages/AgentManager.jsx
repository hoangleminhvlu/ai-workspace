/**
 * TARA AI Workspace - Trợ lý AI lập trình (V6.12.11)
 * Khóa Trợ lý AI cho OpenCode, Qwen Code, Claude Code... gọi mô hình của Tổ chức qua AI Gateway.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Bot, Check, Copy, Gauge, KeyRound, Plus, Search, ShieldCheck, Terminal, Trash2 } from 'lucide-react';
import { agentAPI } from '../services/api';
import { Button, Field, Modal, Notice, Section, controlCls, inputCls } from './identity/shared';
import { formatDateTime } from './identity/utils';
import { CLIENT_APP } from '../auth/gatewayUtils';
import { loadGatewayFeatures } from '../auth/useGatewayFeatures';

// Trang Trợ lý AI lập trình:
// - Mọi vai trò được dùng (AGENT_API_ROLES): tạo / thu hồi khóa của mình, xem hạn mức hôm nay, chép cấu hình mẫu
// - Quản trị viên (AGENT_ADMIN_ROLES): xem, thu hồi khóa của mọi người trong Tổ chức
// Khóa gốc chỉ hiện MỘT LẦN khi tạo (Backend chỉ lưu băm). Backend vẫn kiểm tra quyền ở từng API.

const KEY_PLACEHOLDER = '<KHOA_TRO_LY_AI>';
const GATEWAY_PLACEHOLDER = '<DIA_CHI_AI_GATEWAY>';
const SCOPE_LABELS = {
  models: 'Gọi mô hình',
  mcp: 'Kho Tri thức, Kho Dữ liệu qua MCP',
  onclouds: 'Mô hình On-Clouds',
};
const STATE_LABELS = {
  active: ['Còn hiệu lực', 'text-emerald-600 dark:text-emerald-400'],
  expired: ['Hết hạn', 'text-fg-subtle'],
  revoked: ['Đã thu hồi', 'text-fg-subtle'],
};

const fmt = (n) => (n ?? 0).toLocaleString('vi-VN');

const useCopy = () => {
  const [copied, setCopied] = useState('');
  const copy = async (key, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(c => (c === key ? '' : c)), 1500);
    } catch { setCopied(''); }
  };
  return [copied, copy];
};

const CodeBlock = ({ id, text, copied, onCopy, secret }) => (
  <div className="relative">
    <pre className="bg-elevated border border-line rounded-lg p-3 pr-24 text-[11px] font-mono text-fg overflow-x-auto whitespace-pre">{text}</pre>
    <div className="absolute top-2 right-2 flex gap-1">
      <button onClick={() => onCopy(id, text)} title="Sao chép (khóa để trống)" aria-label="Sao chép"
        className="p-1.5 rounded-md bg-panel border border-line text-fg-muted hover:text-fg-strong">
        {copied === id ? <Check size={12} /> : <Copy size={12} />}
      </button>
      {secret && (
        <button onClick={() => onCopy(`${id}-key`, text.replaceAll(KEY_PLACEHOLDER, secret))} title="Sao chép kèm khóa vừa tạo"
          className="px-1.5 rounded-md bg-panel border border-line text-[10px] font-semibold text-fg-muted hover:text-fg-strong">
          {copied === `${id}-key` ? <Check size={12} /> : '+ khóa'}
        </button>
      )}
    </div>
  </div>
);

const ScopeChips = ({ scopes }) => (
  <div className="flex flex-wrap gap-1">
    {(scopes || []).map(s => (
      <span key={s} className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${s === 'onclouds'
        ? 'border-amber-300 text-amber-700 dark:border-amber-800 dark:text-amber-400' : 'border-line text-fg-muted'}`}>
        {SCOPE_LABELS[s] || s}
      </span>
    ))}
  </div>
);

function UsageSection({ refreshKey }) {
  const [usage, setUsage] = useState(null);
  useEffect(() => {
    agentAPI.getUsage().then(res => setUsage(res?.status === 'SUCCESS' ? res : { error: res?.detail }));
  }, [refreshKey]);

  if (!usage) return null;
  if (usage.error) return <Notice notice={{ type: 'error', text: usage.error }} />;
  const limited = !!usage.tokens_limit;
  const percent = Math.min(100, usage.percent || 0);
  return (
    <Section title="Hạn mức hôm nay" icon={Gauge}>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
          <span className="text-fg-strong font-semibold">
            {fmt(usage.tokens_used)} AI Tokens{limited ? ` / ${fmt(usage.tokens_limit)}` : ' (vai trò của bạn không giới hạn)'}
          </span>
          <span className="text-fg-muted">
            Làm mới lúc {formatDateTime(usage.resets_at)} · Đang chạy {usage.active_requests} / tối đa {usage.max_concurrent} lượt cùng lúc
          </span>
        </div>
        {limited && (
          <div className="h-2 rounded-full bg-elevated border border-line overflow-hidden" role="progressbar"
            aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Tỷ lệ hạn mức đã dùng">
            <div className={`h-full ${usage.warning ? 'bg-amber-500' : 'bg-blue-600'}`} style={{ width: `${percent}%` }} />
          </div>
        )}
        {usage.warning && (
          <span className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
            <AlertTriangle size={12} /> Đã dùng {(usage.percent || 0).toLocaleString('vi-VN')}% hạn mức. Hết hạn mức thì Trợ lý AI nhận lỗi 429 tới giờ làm mới.
          </span>
        )}
      </div>
    </Section>
  );
}

function CreateKeyDialog({ config, onClose, onCreated }) {
  const [name, setName] = useState('');
  const [days, setDays] = useState(config.default_days);
  const [scopes, setScopes] = useState(['models', 'mcp']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const optional = (config.scopes || []).filter(s => s !== 'models');
  const toggle = (s) => setScopes(cur => (cur.includes(s) ? cur.filter(x => x !== s) : [...cur, s]));

  const submit = async () => {
    setBusy(true); setError('');
    const res = await agentAPI.createKey({ name: name.trim(), days: Number(days), scopes });
    setBusy(false);
    if (res?.status === 'SUCCESS') onCreated(res);
    else setError(res?.detail || 'Không tạo được khóa.');
  };

  return (
    <Modal title="Tạo khóa Trợ lý AI" onClose={onClose}>
      <Field label="Tên khóa" hint="Đặt theo máy / phần mềm để dễ thu hồi, ví dụ: OpenCode laptop, Claude Code máy bàn.">
        <input className={inputCls} value={name} maxLength={100} onChange={e => setName(e.target.value)} autoFocus />
      </Field>
      <Field label="Hạn dùng (ngày)" hint={`Từ 1 đến ${config.max_days} ngày. Hết hạn thì tạo khóa mới.`}>
        <input type="number" min={1} max={config.max_days} className={inputCls} value={days} onChange={e => setDays(e.target.value)} />
      </Field>
      <div className="flex flex-col gap-1.5 text-[11px] font-medium text-fg-muted">
        <span>Phạm vi</span>
        <label className="flex items-center gap-2 text-xs text-fg"><input type="checkbox" checked disabled /> {SCOPE_LABELS.models} (On-Premise)</label>
        {optional.map(s => (
          <label key={s} className="flex items-center gap-2 text-xs text-fg">
            <input type="checkbox" checked={scopes.includes(s)} onChange={() => toggle(s)} /> {SCOPE_LABELS[s] || s}
          </label>
        ))}
        {scopes.includes('onclouds') && (
          <Notice notice={{ type: 'warning', text: 'Khuyến cáo: với phạm vi On-Clouds, mã nguồn và tệp mà Trợ lý AI đọc sẽ được gửi tới nhà cung cấp AI bên ngoài Tổ chức và tính phí vào khóa API của Tổ chức. Chỉ chọn khi thật cần.' }} />
        )}
      </div>
      {error && <Notice notice={{ type: 'error', text: error }} />}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Hủy</Button>
        <Button variant="primary" icon={KeyRound} busy={busy} disabled={!name.trim()} onClick={submit}>Tạo khóa</Button>
      </div>
    </Modal>
  );
}

function NewKeyDialog({ created, onClose }) {
  const [copied, copy] = useCopy();
  return (
    <Modal title={`Khóa mới: ${created.record.name}`} onClose={onClose}>
      <Notice notice={{ type: 'warning', text: 'Hãy sao chép khóa ngay: AI Gateway chỉ lưu bản băm và không hiện lại khóa này. Không chia sẻ khóa; mất khóa thì thu hồi và tạo khóa mới.' }} />
      <div className="flex items-center gap-2">
        <code className={`${controlCls} flex-1 font-mono break-all select-all`}>{created.key}</code>
        <Button icon={copied === 'key' ? Check : Copy} onClick={() => copy('key', created.key)}>Sao chép</Button>
      </div>
      <span className="text-[11px] text-fg-muted">
        Hết hạn {formatDateTime(created.record.expires_at)}. Trong lúc trang này còn mở, nút "+ khóa" ở mục Cấu hình mẫu chép cấu hình kèm khóa này.
      </span>
      <div className="flex justify-end"><Button variant="primary" onClick={onClose}>Đã sao chép</Button></div>
    </Modal>
  );
}

function KeysTable({ keys, onRevoke, showOwner }) {
  if (!keys.length) return <span className="text-xs text-fg-subtle">Chưa có khóa nào.</span>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead className="text-[10px] uppercase tracking-wider text-fg-subtle text-left">
          <tr>
            {showOwner && <th className="py-2 pr-3">Người dùng</th>}
            <th className="py-2 pr-3">Khóa</th><th className="py-2 pr-3">Phạm vi</th><th className="py-2 pr-3">Hạn dùng</th>
            <th className="py-2 pr-3">Lần dùng gần nhất</th><th className="py-2 text-right">Thao tác</th>
          </tr>
        </thead>
        <tbody>
          {keys.map(k => {
            const [label, cls] = STATE_LABELS[k.state] || [k.state, 'text-fg-muted'];
            return (
              <tr key={k.id} className="border-t border-line align-top">
                {showOwner && <td className="py-2.5 pr-3"><div className="font-semibold text-fg-strong">{k.user_name || k.user_id}</div>
                  <div className="text-[10px] text-fg-subtle">{k.user_id} · {k.role_at_issue}</div></td>}
                <td className="py-2.5 pr-3 min-w-[10rem]">
                  <div className="font-semibold text-fg-strong">{k.name}</div>
                  <div className="font-mono text-[11px] text-fg-muted">{k.prefix}…</div>
                  <div className={`text-[10px] font-semibold ${cls}`}>{label}</div>
                </td>
                <td className="py-2.5 pr-3"><ScopeChips scopes={k.scopes} /></td>
                <td className="py-2.5 pr-3 text-[11px] text-fg-muted">
                  <div>Tạo {formatDateTime(k.created_at)}</div>
                  <div>{k.state === 'revoked' ? `Thu hồi ${formatDateTime(k.revoked_at)}` : `Hết hạn ${formatDateTime(k.expires_at)}`}</div>
                </td>
                <td className="py-2.5 pr-3 text-[11px] text-fg-muted">
                  {k.last_used_at ? <><div>{formatDateTime(k.last_used_at)}</div><div className="font-mono text-[10px]">{k.last_client || '—'}</div></>
                    : <span className="text-fg-subtle">Chưa dùng</span>}
                </td>
                <td className="py-2.5 text-right">
                  {k.state === 'active' && <Button variant="ghostDanger" icon={Trash2} onClick={() => onRevoke(k)}>Thu hồi</Button>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function MyKeysSection({ config, secretRef, onChanged }) {
  const [keys, setKeys] = useState(null);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(null);
  const [notice, setNotice] = useState(null);

  const load = useCallback(() => {
    agentAPI.listKeys().then(res => {
      if (res?.status === 'SUCCESS') setKeys(res.keys);
      else setNotice({ type: 'error', text: res?.detail || 'Không tải được danh sách khóa.' });
    });
  }, []);
  useEffect(load, [load]);

  const revoke = async (k) => {
    if (!window.confirm(`Thu hồi khóa "${k.name}" (${k.prefix}…)? Trợ lý AI đang dùng khóa này sẽ bị từ chối ngay.`)) return;
    const res = await agentAPI.revokeKey(k.id);
    setNotice(res?.status === 'SUCCESS' ? { type: 'success', text: res.message } : { type: 'error', text: res?.detail || 'Không thu hồi được khóa.' });
    load(); onChanged();
  };

  return (
    <Section title="Khóa Trợ lý AI của bạn" icon={KeyRound}
      actions={config.can_create && <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>Tạo khóa</Button>}>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {!config.can_create && <Notice notice={{ type: 'info', text: 'Vai trò của bạn chưa được tạo khóa Trợ lý AI lập trình. Liên hệ Quản trị viên Tổ chức nếu cần.' }} />}
      {keys ? <KeysTable keys={keys} onRevoke={revoke} /> : <span className="text-xs text-fg-subtle">Đang tải...</span>}
      {creating && <CreateKeyDialog config={config} onClose={() => setCreating(false)}
        onCreated={(res) => { setCreating(false); setCreated(res); secretRef(res.key); load(); onChanged(); }} />}
      {created && <NewKeyDialog created={created} onClose={() => setCreated(null)} />}
    </Section>
  );
}

function SnippetsSection({ config, secret }) {
  const [copied, copy] = useCopy();
  const strip = (url) => (CLIENT_APP ? url.replace(/^https?:\/\/[^/]+/, GATEWAY_PLACEHOLDER) : url);
  const openai = strip(config.openai_base_url);
  const anthropic = strip(config.anthropic_base_url);
  const mcp = strip(config.mcp_url);
  const snippets = {
    claude: `export ANTHROPIC_BASE_URL=${anthropic}\nexport ANTHROPIC_AUTH_TOKEN=${KEY_PLACEHOLDER}\nclaude --model auto`,
    claudeMcp: `claude mcp add --transport http ithunder ${mcp} \\\n  --header "Authorization: Bearer ${KEY_PLACEHOLDER}"`,
    opencode: JSON.stringify({
      $schema: 'https://opencode.ai/config.json',
      provider: { ithunder: { npm: '@ai-sdk/openai-compatible', name: 'iThunder AI Gateway',
        options: { baseURL: openai, apiKey: KEY_PLACEHOLDER }, models: { auto: { name: 'Tự động (On-Premise)' } } } },
    }, null, 2),
    openai: `export OPENAI_BASE_URL=${openai}\nexport OPENAI_API_KEY=${KEY_PLACEHOLDER}\n# Qwen Code, Cline, Continue, Aider: chọn mô hình "auto" hoặc tên mô hình On-Premise`,
  };
  const blocks = [
    ['claude', 'Claude Code (API Anthropic)'],
    ['claudeMcp', 'Claude Code: Kho Tri thức qua MCP (khóa có phạm vi MCP)'],
    ['opencode', 'OpenCode (opencode.json)'],
    ['openai', 'Phần mềm dùng API tương thích OpenAI'],
  ];

  return (
    <Section title="Cấu hình mẫu" icon={Terminal}>
      <p className="text-xs text-fg-muted">
        Trợ lý AI lập trình chạy trên máy của bạn gọi mô hình On-Premise của Tổ chức qua AI Gateway. Mô hình <code className="font-mono">auto</code> để
        AI Gateway tự chọn mô hình lập trình gọi được công cụ. Ứng dụng điều phối như Orca chạy các phần mềm này với cùng biến môi trường.
      </p>
      {CLIENT_APP && <Notice notice={{ type: 'info', text: `Thay ${GATEWAY_PLACEHOLDER} bằng địa chỉ AI Gateway bạn đã nhập khi đăng nhập ứng dụng.` }} />}
      <Notice notice={{ type: 'warning', text: 'Giữ chế độ hỏi quyền của Trợ lý AI trước khi sửa tệp, chạy lệnh; không dùng các cờ bỏ qua quyền. Thư mục làm việc riêng không ngăn được Trợ lý AI truy cập mạng, cơ sở dữ liệu hay khóa bí mật trên máy.' }} />
      <div className="grid gap-3 lg:grid-cols-2">
        {blocks.map(([id, label]) => (
          <div key={id} className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold text-fg-muted">{label}</span>
            <CodeBlock id={id} text={snippets[id]} copied={copied} onCopy={copy} secret={secret} />
          </div>
        ))}
      </div>
    </Section>
  );
}

function AdminSection({ onChanged, refreshKey }) {
  const [keys, setKeys] = useState(null);
  const [userId, setUserId] = useState('');
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState(null);

  const load = useCallback(() => {
    agentAPI.listAllKeys(query).then(res => {
      if (res?.status === 'SUCCESS') setKeys(res.keys);
      else setNotice({ type: 'error', text: res?.detail || 'Không tải được danh sách khóa.' });
    });
  }, [query]);
  useEffect(load, [load, refreshKey]);

  const revoke = async (k) => {
    if (!window.confirm(`Thu hồi khóa "${k.name}" của ${k.user_name || k.user_id}?`)) return;
    const res = await agentAPI.revokeAnyKey(k.id);
    setNotice(res?.status === 'SUCCESS' ? { type: 'success', text: res.message } : { type: 'error', text: res?.detail || 'Không thu hồi được khóa.' });
    load(); onChanged();
  };

  return (
    <Section title="Khóa Trợ lý AI của Tổ chức (Quản trị)" icon={ShieldCheck}>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setQuery(userId.trim()); }}>
        <input className={`${controlCls} w-48`} placeholder="Mã người dùng (uidNumber)" value={userId} onChange={e => setUserId(e.target.value)} aria-label="Lọc theo mã người dùng" />
        <Button icon={Search} type="submit">Lọc</Button>
      </form>
      {keys ? <KeysTable keys={keys} onRevoke={revoke} showOwner /> : <span className="text-xs text-fg-subtle">Đang tải...</span>}
    </Section>
  );
}

export default function AgentManager() {
  const navigate = useNavigate();
  const [config, setConfig] = useState(null);
  const [notice, setNotice] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [secret, setSecret] = useState('');     // khóa vừa tạo, chỉ giữ trong bộ nhớ khi trang còn mở
  const [absent, setAbsent] = useState(false);   // AI Platform của Tổ chức không có chức năng này (bản Doanh nghiệp 6.12.x)

  useEffect(() => {
    let alive = true;
    loadGatewayFeatures().then(f => {
      if (!alive) return;
      if (f.agent === 'absent') { setAbsent(true); return; }
      agentAPI.getConfig().then(res => {
        if (!alive) return;
        if (res?.status === 'SUCCESS') setConfig(res);
        else if (res?.httpStatus === 404) setAbsent(true);
        else setNotice({ type: 'error', text: res?.detail || 'Không tải được cấu hình Trợ lý AI lập trình.' });
      });
    });
    return () => { alive = false; };
  }, []);
  const changed = () => setRefreshKey(k => k + 1);

  return (
    <div className="w-screen h-app flex flex-col bg-app text-fg font-sans antialiased overflow-hidden">
      <header className="h-14 border-b border-line bg-panel px-6 flex items-center gap-3 shrink-0">
        <button onClick={() => navigate('/')} aria-label="Về AI Workspace" className="p-1.5 rounded-lg hover:bg-hover text-fg-muted hover:text-fg-strong transition-all">
          <ArrowLeft size={16} />
        </button>
        <Bot size={16} className="text-fg-muted" />
        <span className="text-sm font-bold uppercase tracking-wider text-fg truncate">Trợ lý AI lập trình</span>
        <span className="hidden md:inline text-xs text-fg-muted truncate">Khóa Trợ lý AI · OpenCode, Qwen Code, Claude Code</span>
      </header>
      <main className="flex-1 overflow-y-auto p-6 flex flex-col gap-4">
        <Notice notice={notice} onClose={() => setNotice(null)} />
        {absent && (
          <Notice notice={{ type: 'info', text: 'AI Gateway của Tổ chức chưa có chức năng Trợ lý AI lập trình (chỉ có ở AI Platform bản Giáo dục). Liên hệ Quản trị viên Tổ chức nếu cần.' }} />
        )}
        {config && !config.enabled && (
          <Notice notice={{ type: 'info', text: 'Tổ chức chưa bật AI Gateway cho Trợ lý AI lập trình (AGENT_API_ENABLED). Liên hệ Quản trị viên Tổ chức.' }} />
        )}
        {config?.enabled && <UsageSection refreshKey={refreshKey} />}
        {config?.enabled && <MyKeysSection config={config} secretRef={setSecret} onChanged={changed} />}
        {config?.enabled && <SnippetsSection config={config} secret={secret} />}
        {config?.is_admin && <AdminSection onChanged={changed} refreshKey={refreshKey} />}
      </main>
    </div>
  );
}
