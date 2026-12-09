// DevOps Lab theo Học kỳ: mỗi người một DevOps (Code-Server + JupyterLab trong Docker) trên máy chủ Lab đã gán cho môn mình
// học / dạy; người quản lý môn gán máy chủ và xây / xóa DevOps cho SV; Quản trị đào tạo quản lý máy chủ và dọn DevOps của HK
// đã kết thúc. Mật khẩu Code-Server / JupyterLab là PassCode đăng nhập (AI Platform không bao giờ gửi PassCode về máy trạm).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, ExternalLink, Hammer, Pencil, Plus, RefreshCw, Save, Server, Trash2, Wrench } from 'lucide-react';
import { eduAPI } from '../../services/api';
import { Button, Field, FieldGroup, Modal, Notice, Section, controlCls, inputCls } from '../identity/shared';
import { DEVOPS_STATUS_CLS, DEVOPS_STATUS_LABEL, formatDateTime, personText } from './utils';

const Badge = ({ status }) => (
  <span className={`shrink-0 px-2 py-0.5 rounded-md border text-[12px] sm:text-[10px] font-semibold ${DEVOPS_STATUS_CLS[status] || DEVOPS_STATUS_CLS.stopped}`}>
    {DEVOPS_STATUS_LABEL[status] || status}
  </span>
);

const Links = ({ k }) => (k.status === 'running' && (k.coder_url || k.jupyter_url) ? (
  <span className="flex flex-wrap gap-x-4 gap-y-0 sm:gap-3 text-[13px] sm:text-[11px]">
    {k.coder_url && <a href={k.coder_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 py-1.5 sm:py-0 text-blue-600 dark:text-blue-400 hover:underline"><ExternalLink size={11} />Code-Server</a>}
    {k.jupyter_url && <a href={k.jupyter_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 py-1.5 sm:py-0 text-blue-600 dark:text-blue-400 hover:underline"><ExternalLink size={11} />JupyterLab</a>}
  </span>
) : null);

const detail = (k) => [
  k.ip && `IP ${k.ip}`,
  k.status === 'running' && (k.mounted ? 'đã gắn Kho cá nhân' : 'chưa gắn Kho cá nhân'),
  k.created && `tạo ${k.created}`,
  k.checked_at && `kiểm tra ${formatDateTime(k.checked_at)}`,
].filter(Boolean).join(' · ');

// ------------------------------------------------------------------------------------------------ DevOps của tôi
function MyServer({ term, option, server, k, ended, busy, act }) {
  const label = server?.name && server.name !== server.server_id ? `${server.server_id} – ${server.name}` : (server?.server_id || k?.server_id);
  return (
    <article className="border border-line rounded-xl bg-card p-3 flex flex-col gap-1.5">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-[14px] sm:text-xs font-bold text-fg-strong flex items-center gap-1.5 break-all"><Server size={12} className="shrink-0 text-fg-muted" />{label}</h4>
          <p className="text-[12px] sm:text-[10px] text-fg-subtle">
            {server?.gpu ? 'Có GPU' : 'Không GPU'}{server?.capacity != null ? ` · ${server.active}/${server.capacity} DevOps` : ''}
          </p>
        </div>
        {k ? <Badge status={k.status} /> : <span className="text-[12px] sm:text-[10px] text-fg-subtle">Chưa có DevOps</span>}
      </header>
      {k && detail(k) && <p className="text-[12px] sm:text-[10px] text-fg-muted break-words">{detail(k)}</p>}
      {k?.status === 'error' && k.message && <p className="text-[13px] sm:text-[11px] text-red-600 dark:text-red-400 break-words">{k.message}</p>}
      {k && <Links k={k} />}
      <div className="flex flex-wrap gap-2 pt-1">
        {(!k || k.status !== 'building') && !ended && (
          <Button variant={k?.status === 'running' ? 'secondary' : 'primary'} icon={Hammer} busy={busy}
            onClick={() => act('build', { server_id: server.server_id, term_id: term, course_id: option.course_id }, k)}>
            {k && k.status !== 'removed' ? 'Xây lại' : 'Xây DevOps'}
          </Button>
        )}
        {k && k.status !== 'building' && <Button icon={RefreshCw} onClick={() => act('refresh', k.id)}>Kiểm tra</Button>}
        {k && k.status !== 'building' && <Button icon={Trash2} onClick={() => act('remove', k.id, k)}>Xóa</Button>}
      </div>
    </article>
  );
}

function MyDevops({ term, data, onChanged, setNotice }) {
  const [busy, setBusy] = useState('');
  const servers = useMemo(() => Object.fromEntries(data.servers.map(s => [s.server_id, s])), [data.servers]);
  const byServer = useMemo(() => Object.fromEntries(data.containers.map(k => [k.server_id, k])), [data.containers]);
  const shown = new Set(data.options.flatMap(o => o.servers));
  const others = data.containers.filter(k => !shown.has(k.server_id));

  const act = async (kind, arg, k) => {
    if (kind === 'build' && k && k.status === 'running'
      && !window.confirm(`Xây lại DevOps trên ${arg.server_id}? Mọi thứ cài trong DevOps (ngoài Kho cá nhân) sẽ mất; mất vài phút.`)) return;
    if (kind === 'remove' && !window.confirm(`Xóa DevOps của bạn trên ${k.server_id}? Dữ liệu trong Kho cá nhân không bị xóa.`)) return;
    setBusy(kind === 'build' ? arg.server_id : '');
    const res = kind === 'build' ? await eduAPI.buildDevops(arg) : kind === 'refresh' ? await eduAPI.refreshDevops(arg) : await eduAPI.removeDevops(arg);
    setBusy('');
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không thực hiện được.' }); return; }
    if (kind === 'build') setNotice({ type: 'success', text: `Đang xây DevOps trên ${arg.server_id}; thường mất vài phút, trang tự cập nhật.` });
    if (kind === 'remove') setNotice({ type: 'success', text: 'Đã xóa DevOps.' });
    onChanged();
  };

  return (
    <Section title="DevOps của tôi" icon={Server}>
      <p className="text-[13px] sm:text-[11px] text-fg-muted">
        Mỗi DevOps gồm Code-Server và JupyterLab, gắn Kho cá nhân (iDragonCloud). {data.passcode_hint}
        {data.ended && ' Học kỳ đã kết thúc: không xây DevOps mới.'}
      </p>
      {!data.options.length && !data.containers.length && (
        <p className="text-[14px] sm:text-xs text-fg-muted">Chưa có môn nào của bạn trong học kỳ này được gán máy chủ DevOps Lab.</p>
      )}
      {data.options.map(o => (
        <div key={o.course_id || 'admin'} className="flex flex-col gap-2">
          <h4 className="text-[13px] sm:text-[11px] font-semibold text-fg">{o.course_id ? <><span className="font-mono">{o.course_id}</span> {o.course_name}</> : o.course_name}</h4>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {o.servers.map(sid => (
              <MyServer key={sid} term={term} option={o} server={servers[sid] || { server_id: sid }} k={byServer[sid]}
                ended={data.ended && Boolean(o.course_id)} busy={busy === sid} act={act} />
            ))}
          </div>
        </div>
      ))}
      {others.length > 0 && (
        <div className="flex flex-col gap-2">
          <h4 className="text-[13px] sm:text-[11px] font-semibold text-fg">DevOps khác của bạn</h4>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {others.map(k => <MyServer key={k.id} term={term} option={{ course_id: k.course_id }} server={servers[k.server_id] || { server_id: k.server_id }}
              k={k} ended busy={false} act={act} />)}
          </div>
        </div>
      )}
    </Section>
  );
}

// ------------------------------------------------------------------------------------------------ người quản lý môn
function CourseDevops({ term, courses, setNotice, onChanged }) {
  const [course, setCourse] = useState(courses[0]?.course_id || '');
  const [view, setView] = useState(null);
  const [assigned, setAssigned] = useState([]);
  const [server, setServer] = useState('');
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState('');

  const load = useCallback(async (refresh = false) => {
    if (!course) return;
    if (refresh) setBusy('refresh');
    const res = await eduAPI.devopsCourse(term, course, refresh);
    setBusy('');
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không tải được DevOps của môn.' }); return; }
    setView(res);
    setAssigned(res.servers);
    setServer(s => (res.servers.includes(s) ? s : res.servers[0] || ''));
    if (res.warnings?.length) setNotice({ type: 'error', text: res.warnings.join(' ') });
  }, [term, course, setNotice]);
  useEffect(() => { setView(null); setPicked([]); load(); }, [load]);
  const building = view?.students.some(s => s.containers.some(k => k.status === 'building'));
  useEffect(() => {
    if (!building) return undefined;
    const t = setInterval(() => load(), 4000);
    return () => clearInterval(t);
  }, [building, load]);

  const saveServers = async () => {
    setBusy('assign');
    const res = await eduAPI.devopsAssign(term, course, assigned);
    setBusy('');
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không gán được máy chủ.' }); return; }
    setNotice({ type: 'success', text: res.servers.length ? `Đã gán máy chủ ${res.servers.join(', ')} cho môn ${course}.` : `Đã bỏ máy chủ của môn ${course}.` });
    load();
    onChanged();
  };
  const on = (s) => s.containers.find(k => k.server_id === server);
  const bulk = async (kind) => {
    const ids = picked.length ? picked : view.students.filter(s => (kind === 'build' ? !on(s) || !['running', 'building'].includes(on(s).status) : on(s))).map(s => s.owner_id);
    if (!ids.length) { setNotice({ type: 'info', text: 'Không có SV nào cần xử lý.' }); return; }
    if (!window.confirm(`${kind === 'build' ? 'Xây' : 'Xóa'} DevOps của ${ids.length} SV trên ${server}?`)) return;
    setBusy(kind);
    const res = kind === 'build' ? await eduAPI.devopsBulkBuild(term, course, server, ids) : await eduAPI.devopsBulkRemove(term, course, server, ids);
    setBusy('');
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không thực hiện được.' }); return; }
    const n = (res.started || res.removed || []).length;
    setNotice({ type: res.errors.length ? 'error' : 'success', text: `${kind === 'build' ? 'Bắt đầu xây' : 'Đã xóa'} ${n} DevOps.${res.errors.length ? ` Lỗi: ${res.errors.join('; ')}` : ''}` });
    setPicked([]);
    load();
    onChanged();
  };
  const toggle = (o) => setPicked(p => (p.includes(o) ? p.filter(x => x !== o) : [...p, o]));

  return (
    <Section title="DevOps Lab của môn (người quản lý)" icon={Wrench}
      actions={view && <Button icon={RefreshCw} busy={busy === 'refresh'} onClick={() => load(true)}>Kiểm tra trên máy chủ</Button>}>
      <div className="flex flex-wrap items-end gap-3 max-sm:block">
        <Field label="Môn học">
          <select value={course} onChange={e => setCourse(e.target.value)} className={`${controlCls} max-w-md max-sm:max-w-full max-sm:min-w-0`}>
            {courses.map(c => <option key={c.course_id} value={c.course_id}>{c.course_id} – {c.course_name}</option>)}
          </select>
        </Field>
      </div>
      {view && (
        <>
          <FieldGroup label="Máy chủ Lab của môn" hint="SV của môn chỉ xây DevOps trên các máy chủ được chọn.">
            <div className="flex flex-wrap items-center gap-3">
              {view.all_servers.map(s => (
                <label key={s.server_id} className="flex items-center gap-2 sm:gap-1.5 min-h-11 sm:min-h-0 text-[14px] sm:text-xs text-fg">
                  <input type="checkbox" className="w-5 h-5 shrink-0 sm:w-auto sm:h-auto" checked={assigned.includes(s.server_id)}
                    onChange={e => setAssigned(a => (e.target.checked ? [...a, s.server_id] : a.filter(x => x !== s.server_id)))} />
                  <span className="font-mono">{s.server_id}</span>
                  <span className="text-fg-subtle">{s.gpu ? 'GPU' : ''}{s.capacity != null ? ` ${s.active}/${s.capacity}` : ''}{s.enabled ? '' : ' (tắt)'}</span>
                </label>
              ))}
              {!view.all_servers.length && <span className="text-[14px] sm:text-xs text-fg-muted">Chưa có máy chủ Lab nào (Quản trị đào tạo thêm ở mục Máy chủ Lab).</span>}
              <Button icon={Save} busy={busy === 'assign'} onClick={saveServers} className="max-sm:basis-full">Lưu máy chủ</Button>
            </div>
          </FieldGroup>
          {view.servers.length > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-2 max-sm:[&>button]:grow">
                <select value={server} onChange={e => { setServer(e.target.value); setPicked([]); }} className={`${controlCls} max-sm:w-full`} aria-label="Máy chủ đang xem">
                  {view.servers.map(sid => <option key={sid} value={sid}>{sid}</option>)}
                </select>
                {!view.ended && <Button variant="primary" icon={Hammer} busy={busy === 'build'} onClick={() => bulk('build')}>
                  {picked.length ? `Xây cho ${picked.length} SV đã chọn` : 'Xây cho SV chưa có'}
                </Button>}
                <Button icon={Trash2} busy={busy === 'remove'} onClick={() => bulk('remove')}>
                  {picked.length ? `Xóa của ${picked.length} SV đã chọn` : 'Xóa tất cả trên máy chủ'}
                </Button>
                <span className="text-[13px] sm:text-[11px] text-fg-muted max-sm:basis-full">
                  {view.students.filter(s => on(s)?.status === 'running').length}/{view.students.length} SV có DevOps đang chạy
                  {building ? ' · đang xây, tự cập nhật' : ''}
                </span>
              </div>
              {/* Điện thoại: thẻ thay cho bảng SV */}
              <ul className="sm:hidden border border-line rounded-lg divide-y divide-line">
                {view.students.length > 0 && (
                  <li className="px-3 py-1 bg-elevated">
                    <label className="flex items-center gap-3 min-h-11 text-[14px] text-fg-muted">
                      <input type="checkbox" className="w-5 h-5" checked={picked.length > 0 && picked.length === view.students.length}
                        onChange={e => setPicked(e.target.checked ? view.students.map(s => s.owner_id) : [])} />
                      Chọn tất cả ({view.students.length} SV)
                    </label>
                  </li>
                )}
                {view.students.map(s => {
                  const k = on(s);
                  return (
                    <li key={s.owner_id}>
                      <label className="flex items-start gap-3 px-3 py-3 text-[14px]">
                        <input type="checkbox" className="w-5 h-5 mt-0.5 shrink-0" checked={picked.includes(s.owner_id)} onChange={() => toggle(s.owner_id)} aria-label={`Chọn ${s.owner_id}`} />
                        <span className="min-w-0 flex-1 flex flex-col gap-1">
                          <span className="flex items-start justify-between gap-2">
                            <span className="min-w-0">
                              <span className="block font-mono text-fg-strong break-all">{s.owner_id}</span>
                              <span className="block text-[13px] text-fg-muted break-words">{view.names?.[s.owner_id] || ''}</span>
                            </span>
                            {k ? <Badge status={k.status} /> : <span className="shrink-0 text-fg-subtle">–</span>}
                          </span>
                          <span className="font-mono text-[12px] text-fg-muted break-all">{s.class_code}</span>
                          {k && detail(k) && <span className="text-[12px] text-fg-muted break-words">{detail(k)}</span>}
                          {k?.status === 'error' && k.message && <span className="text-[13px] text-red-600 dark:text-red-400 break-words">{k.message}</span>}
                        </span>
                      </label>
                    </li>
                  );
                })}
                {!view.students.length && <li className="px-3 py-4 text-[14px] text-fg-muted">Môn chưa có SV.</li>}
              </ul>
              <div className="hidden sm:block overflow-x-auto border border-line rounded-lg">
                <table className="w-full text-[14px] sm:text-xs">
                  <thead className="bg-elevated text-fg-muted text-[13px] sm:text-[11px]">
                    <tr>
                      <th className="px-2 py-2 w-8"><input type="checkbox" aria-label="Chọn tất cả SV" checked={picked.length > 0 && picked.length === view.students.length}
                        onChange={e => setPicked(e.target.checked ? view.students.map(s => s.owner_id) : [])} /></th>
                      <th className="px-2 py-2 text-left">SV</th><th className="px-2 py-2 text-left">Lớp</th>
                      <th className="px-2 py-2 text-left">DevOps trên {server}</th><th className="px-2 py-2 text-left">Chi tiết</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.students.map(s => {
                      const k = on(s);
                      return (
                        <tr key={s.owner_id} className="border-t border-line align-top">
                          <td className="px-2 py-2"><input type="checkbox" checked={picked.includes(s.owner_id)} onChange={() => toggle(s.owner_id)} aria-label={`Chọn ${s.owner_id}`} /></td>
                          <td className="px-2 py-2"><span className="font-mono">{s.owner_id}</span><br /><span className="text-fg-muted">{view.names?.[s.owner_id] || ''}</span></td>
                          <td className="px-2 py-2 font-mono text-[13px] sm:text-[11px] text-fg-muted">{s.class_code}</td>
                          <td className="px-2 py-2">{k ? <Badge status={k.status} /> : <span className="text-fg-subtle">–</span>}</td>
                          <td className="px-2 py-2 text-[13px] sm:text-[11px] text-fg-muted">
                            {k && detail(k)}{k?.status === 'error' && k.message && <span className="block text-red-600 dark:text-red-400">{k.message}</span>}
                          </td>
                        </tr>
                      );
                    })}
                    {!view.students.length && <tr><td colSpan={5} className="px-2 py-3 text-fg-muted">Môn chưa có SV.</td></tr>}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </Section>
  );
}

// ------------------------------------------------------------------------------------------------ Quản trị đào tạo
const EMPTY_SERVER = { server_id: '', name: '', host: '', port: 22, ssh_user: 'local', gpu: false, capacity: '', coder_url: '', jupyter_url: '', enabled: true, note: '' };

function ServerModal({ server, onClose, onSaved }) {
  const editing = Boolean(server);
  const [form, setForm] = useState(() => ({ ...EMPTY_SERVER, ...(server || {}), capacity: server?.capacity ?? '' }));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const save = async () => {
    const body = {
      name: form.name, host: form.host.trim(), port: Number(form.port), ssh_user: form.ssh_user.trim(), gpu: form.gpu,
      capacity: form.capacity === '' ? null : Number(form.capacity), coder_url: form.coder_url.trim(), jupyter_url: form.jupyter_url.trim(),
      enabled: form.enabled, note: form.note,
    };
    setBusy(true);
    const res = editing ? await eduAPI.updateDevopsServer(server.server_id, body) : await eduAPI.createDevopsServer(form.server_id.trim(), body);
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không lưu được máy chủ.' }); return; }
    onSaved();
  };
  return (
    <Modal title={editing ? `Sửa máy chủ ${server.server_id}` : 'Thêm máy chủ Lab'} onClose={onClose} width="max-w-2xl">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Mã máy chủ"><input value={form.server_id} onChange={set('server_id')} disabled={editing} maxLength={40} className={inputCls} placeholder="FITLAB-03" /></Field>
        <Field label="Tên hiển thị"><input value={form.name} onChange={set('name')} maxLength={200} className={inputCls} /></Field>
        <Field label="Địa chỉ (IP / tên miền)"><input value={form.host} onChange={set('host')} className={inputCls} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Cổng SSH"><input type="number" min="1" max="65535" value={form.port} onChange={set('port')} className={inputCls} /></Field>
          <Field label="Tài khoản SSH"><input value={form.ssh_user} onChange={set('ssh_user')} className={inputCls} /></Field>
        </div>
        <Field label="Sức chứa (số DevOps, trống: không giới hạn)"><input type="number" min="0" value={form.capacity} onChange={set('capacity')} className={inputCls} /></Field>
        <div className="flex items-end gap-4 sm:pb-2 text-[14px] sm:text-xs text-fg-muted">
          <label className="flex items-center gap-2 sm:gap-1.5 min-h-11 sm:min-h-0"><input type="checkbox" className="w-5 h-5 sm:w-auto sm:h-auto" checked={form.gpu} onChange={set('gpu')} />Có GPU</label>
          <label className="flex items-center gap-2 sm:gap-1.5 min-h-11 sm:min-h-0"><input type="checkbox" className="w-5 h-5 sm:w-auto sm:h-auto" checked={form.enabled} onChange={set('enabled')} />Đang bật</label>
        </div>
      </div>
      <Field label="Mẫu địa chỉ Code-Server" hint="{owner}: mã định danh, {server}: mã máy chủ viết thường. Trống: dùng mẫu mặc định của AI Platform.">
        <input value={form.coder_url} onChange={set('coder_url')} className={inputCls} placeholder="https://coder-{owner}.{server}.is-tech.vn" />
      </Field>
      <Field label="Mẫu địa chỉ JupyterLab"><input value={form.jupyter_url} onChange={set('jupyter_url')} className={inputCls} placeholder="https://jupyter-{owner}.{server}.is-tech.vn" /></Field>
      <Field label="Ghi chú"><textarea value={form.note} onChange={set('note')} rows={2} className={inputCls} /></Field>
      <div className="flex justify-end gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
        <Button onClick={onClose}>Hủy</Button>
        <Button variant="primary" icon={Save} busy={busy} onClick={save}>Lưu</Button>
      </div>
    </Modal>
  );
}

function AdminDevops({ setNotice, onChanged }) {
  const [data, setData] = useState(null);
  const [stale, setStale] = useState(null);
  const [modal, setModal] = useState(null);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => {
    const [s, st] = await Promise.all([eduAPI.devopsServers(), eduAPI.devopsStale()]);
    if (s?.status === 'SUCCESS') setData(s); else setNotice({ type: 'error', text: s?.detail || 'Không tải được máy chủ Lab.' });
    if (st?.status === 'SUCCESS') { setStale(st); setPicked([]); }
  }, [setNotice]);
  useEffect(() => { load(); }, [load]);

  const run = async (key, fn, ok) => {
    setBusy(key);
    const res = await fn();
    setBusy('');
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không thực hiện được.' }); return; }
    setNotice({ type: res.ok === false || res.errors?.length ? 'error' : 'success', text: ok(res) });
    load();
    onChanged();
  };
  const remove = (s) => window.confirm(`Xóa máy chủ ${s.server_id} khỏi danh sách? (DevOps trên máy chủ không bị xóa.)`)
    && run(`del-${s.server_id}`, () => eduAPI.deleteDevopsServer(s.server_id), () => `Đã xóa máy chủ ${s.server_id}.`);
  const removeStale = () => {
    const ids = picked.length ? picked : stale.containers.map(k => k.id);
    if (!ids.length || !window.confirm(`Xóa ${ids.length} DevOps của học kỳ đã kết thúc?`)) return;
    run('stale', () => eduAPI.removeStaleDevops(ids), r => `Đã xóa ${r.removed.length} DevOps.${r.errors.length ? ` Lỗi: ${r.errors.join('; ')}` : ''}`);
  };

  if (!data) return null;
  return (
    <>
      <Section title="Máy chủ Lab (Quản trị đào tạo)" icon={Server}
        actions={<Button icon={Plus} onClick={() => setModal({})}>Thêm máy chủ</Button>}>
        <p className="text-[13px] sm:text-[11px] text-fg-muted">
          AI Platform SSH bằng khóa riêng và chạy <span className="font-mono">{data.script}</span> trên máy chủ.
          {data.runner === 'fake' && <b className="text-amber-700 dark:text-amber-300"> Đang dùng máy chủ GIẢ LẬP (EDU_DEVOPS_RUNNER=fake).</b>}
          {!data.ssh_key_ready && <b className="text-red-600 dark:text-red-400"> Chưa cấu hình khóa SSH (EDU_DEVOPS_SSH_KEY).</b>}
        </p>
        {/* Điện thoại: thẻ thay cho bảng máy chủ */}
        <ul className="sm:hidden border border-line rounded-lg divide-y divide-line">
          {data.servers.map(s => (
            <li key={s.server_id} className="p-3 flex flex-col gap-1.5 text-[14px]">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono font-semibold break-all">{s.server_id}</span>{s.name !== s.server_id && <span className="text-fg-muted"> {s.name}</span>}
                  <span className="block text-[12px] text-fg-subtle">{s.gpu ? 'GPU · ' : ''}{s.enabled ? 'đang bật' : 'đang tắt'}</span>
                </div>
                <span className="shrink-0 text-[13px] text-fg-muted">{s.active}{s.capacity != null ? `/${s.capacity}` : ''} DevOps</span>
              </div>
              <div className="font-mono text-[12px] text-fg-muted break-all">{s.ssh_user}@{s.host}:{s.port}</div>
              <div className="text-[12px] text-fg-muted break-words">Kiểm tra gần nhất: {s.checked_at ? `${formatDateTime(s.checked_at)} · ${s.check_info}` : '–'}</div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button icon={Activity} busy={busy === `chk-${s.server_id}`} className="flex-1"
                  onClick={() => run(`chk-${s.server_id}`, () => eduAPI.checkDevopsServer(s.server_id), r => `${s.server_id}: ${r.ok ? 'kết nối được' : 'LỖI'} – ${r.info}`)}>Kiểm tra</Button>
                <Button icon={RefreshCw} busy={busy === `ref-${s.server_id}`} className="flex-1"
                  onClick={() => run(`ref-${s.server_id}`, () => eduAPI.refreshDevopsServer(s.server_id), r => `${s.server_id}: cập nhật ${r.changed} DevOps.`)}>DevOps</Button>
                <Button icon={Pencil} onClick={() => setModal({ server: s })} aria-label={`Sửa ${s.server_id}`} />
                <Button icon={Trash2} busy={busy === `del-${s.server_id}`} onClick={() => remove(s)} aria-label={`Xóa máy chủ ${s.server_id}`} />
              </div>
            </li>
          ))}
          {!data.servers.length && <li className="p-3 text-[14px] text-fg-muted">Chưa có máy chủ Lab. Có thể nhập SERVER_LIST của AI-LMS bằng scripts/edu/import_devops.py.</li>}
        </ul>
        <div className="hidden sm:block overflow-x-auto border border-line rounded-lg">
          <table className="w-full text-[14px] sm:text-xs">
            <thead className="bg-elevated text-fg-muted text-[13px] sm:text-[11px]">
              <tr><th className="px-2 py-2 text-left">Máy chủ</th><th className="px-2 py-2 text-left">SSH</th><th className="px-2 py-2 text-left">DevOps</th>
                <th className="px-2 py-2 text-left">Kiểm tra gần nhất</th><th className="px-2 py-2" /></tr>
            </thead>
            <tbody>
              {data.servers.map(s => (
                <tr key={s.server_id} className="border-t border-line align-top">
                  <td className="px-2 py-2"><span className="font-mono font-semibold">{s.server_id}</span>{s.name !== s.server_id && <span className="text-fg-muted"> {s.name}</span>}
                    <br /><span className="text-[12px] sm:text-[10px] text-fg-subtle">{s.gpu ? 'GPU · ' : ''}{s.enabled ? 'đang bật' : 'đang tắt'}</span></td>
                  <td className="px-2 py-2 font-mono text-[13px] sm:text-[11px] text-fg-muted">{s.ssh_user}@{s.host}:{s.port}</td>
                  <td className="px-2 py-2">{s.active}{s.capacity != null ? `/${s.capacity}` : ''}</td>
                  <td className="px-2 py-2 text-[13px] sm:text-[11px] text-fg-muted max-w-xs break-words">{s.checked_at ? `${formatDateTime(s.checked_at)} · ${s.check_info}` : '–'}</td>
                  <td className="px-2 py-2">
                    <div className="flex flex-wrap justify-end gap-1">
                      <Button icon={Activity} busy={busy === `chk-${s.server_id}`} className="sm:!px-2 sm:!py-1"
                        onClick={() => run(`chk-${s.server_id}`, () => eduAPI.checkDevopsServer(s.server_id), r => `${s.server_id}: ${r.ok ? 'kết nối được' : 'LỖI'} – ${r.info}`)}>Kiểm tra</Button>
                      <Button icon={RefreshCw} busy={busy === `ref-${s.server_id}`} className="sm:!px-2 sm:!py-1"
                        onClick={() => run(`ref-${s.server_id}`, () => eduAPI.refreshDevopsServer(s.server_id), r => `${s.server_id}: cập nhật ${r.changed} DevOps.`)}>DevOps</Button>
                      <Button icon={Pencil} className="sm:!px-2 sm:!py-1" onClick={() => setModal({ server: s })} aria-label={`Sửa ${s.server_id}`} />
                      <Button icon={Trash2} busy={busy === `del-${s.server_id}`} className="sm:!px-2 sm:!py-1" onClick={() => remove(s)} aria-label={`Xóa máy chủ ${s.server_id}`} />
                    </div>
                  </td>
                </tr>
              ))}
              {!data.servers.length && <tr><td colSpan={5} className="px-2 py-3 text-fg-muted">Chưa có máy chủ Lab. Có thể nhập SERVER_LIST của AI-LMS bằng scripts/edu/import_devops.py.</td></tr>}
            </tbody>
          </table>
        </div>
      </Section>
      {stale && (
        <Section title={`DevOps của học kỳ đã kết thúc (${stale.containers.length})`} icon={Trash2}
          actions={stale.containers.length > 0 && <Button icon={Trash2} busy={busy === 'stale'} onClick={removeStale}>{picked.length ? `Xóa ${picked.length} đã chọn` : 'Xóa tất cả'}</Button>}>
          {!stale.containers.length ? <p className="text-[14px] sm:text-xs text-fg-muted">Không còn DevOps nào của học kỳ đã kết thúc.</p> : (
            <>
            {/* Điện thoại: thẻ thay cho bảng */}
            <ul className="sm:hidden border border-line rounded-lg divide-y divide-line">
              {stale.containers.map(k => (
                <li key={k.id}>
                  <label className="flex items-start gap-3 px-3 py-3 text-[14px]">
                    <input type="checkbox" className="w-5 h-5 mt-0.5 shrink-0" checked={picked.includes(k.id)} aria-label={`Chọn DevOps ${k.owner_id}`}
                      onChange={() => setPicked(p => (p.includes(k.id) ? p.filter(x => x !== k.id) : [...p, k.id]))} />
                    <span className="min-w-0 flex-1 flex flex-col gap-1">
                      <span className="flex items-start justify-between gap-2">
                        <span className="min-w-0 break-words">{personText(stale.names, k.owner_id)}</span>
                        <Badge status={k.status} />
                      </span>
                      <span className="font-mono text-[12px] text-fg-muted break-all">{k.server_id} · HK {k.term_id} · {k.course_id}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="hidden sm:block overflow-x-auto border border-line rounded-lg">
              <table className="w-full text-[14px] sm:text-xs">
                <thead className="bg-elevated text-fg-muted text-[13px] sm:text-[11px]">
                  <tr><th className="px-2 py-2 w-8" /><th className="px-2 py-2 text-left">Người dùng</th><th className="px-2 py-2 text-left">Máy chủ</th>
                    <th className="px-2 py-2 text-left">HK · Môn</th><th className="px-2 py-2 text-left">Trạng thái</th></tr>
                </thead>
                <tbody>
                  {stale.containers.map(k => (
                    <tr key={k.id} className="border-t border-line">
                      <td className="px-2 py-2"><input type="checkbox" checked={picked.includes(k.id)} aria-label={`Chọn DevOps ${k.owner_id}`}
                        onChange={() => setPicked(p => (p.includes(k.id) ? p.filter(x => x !== k.id) : [...p, k.id]))} /></td>
                      <td className="px-2 py-2">{personText(stale.names, k.owner_id)}</td>
                      <td className="px-2 py-2 font-mono">{k.server_id}</td>
                      <td className="px-2 py-2 font-mono text-[13px] sm:text-[11px]">{k.term_id} · {k.course_id}</td>
                      <td className="px-2 py-2"><Badge status={k.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </Section>
      )}
      {modal && <ServerModal server={modal.server} onClose={() => setModal(null)} onSaved={() => { setModal(null); load(); onChanged(); }} />}
    </>
  );
}

export default function DevOpsPanel({ term }) {
  const [data, setData] = useState(null);
  const [notice, setNotice] = useState(null);
  const load = useCallback(async () => {
    const res = await eduAPI.devops(term);
    if (res?.status === 'SUCCESS') setData(res); else setNotice({ type: 'error', text: res?.detail || 'Không tải được DevOps Lab.' });
  }, [term]);
  useEffect(() => { setData(null); if (term) load(); }, [term, load]);
  const building = data?.containers.some(k => k.status === 'building');
  useEffect(() => {
    if (!building) return undefined;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [building, load]);

  if (!data) return <><Notice notice={notice} onClose={() => setNotice(null)} /><p className="text-[14px] sm:text-xs text-fg-muted">Đang tải…</p></>;
  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <MyDevops term={term} data={data} onChanged={load} setNotice={setNotice} />
      {data.managed.length > 0 && <CourseDevops key={term} term={term} courses={data.managed} setNotice={setNotice} onChanged={load} />}
      {data.admin && <AdminDevops setNotice={setNotice} onChanged={load} />}
    </div>
  );
}
