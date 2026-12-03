// Lưu trữ nhóm: các nhóm Trao đổi trực tuyến đã kết thúc, chỉ Quản trị viên Tổ chức (COMM_ARCHIVE_ROLES) xem được.
// CHỈ ĐỌC: không có nút gửi, sửa, xóa, đổi thành viên. Hiển thị nguyên trạng trong CSDL: nội dung tin đã xóa (đánh dấu),
// các bản trước khi sửa, người từng tham gia kể cả đã rời; xuất DOCX, tải tệp đính kèm. AI Platform ghi nhật ký mỗi lần xem / xuất.
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Archive, ArrowLeft, Bot, FileDown, FileText, History, Loader2, Lock, Pencil, Search, Trash2, Users } from 'lucide-react';
import { commAPI } from '../../services/api';
import Markdown from '../../components/Markdown';
import { PROSE } from '../../components/answerFormat';
import { Button, Notice, inputCls } from '../identity/shared';
import { Avatar } from './shared';
import { formatDay, formatShortTime, saveBlob } from './utils';

const fmt = (value) => {
  if (!value) return '';
  const d = new Date(value);
  return isNaN(d) ? '' : d.toLocaleString('vi-VN', { hour12: false });
};

function ArchiveMessage({ msg, convId, replied, onDownload }) {
  const [showVersions, setShowVersions] = useState(false);
  if (msg.sender_type === 'system') {
    return <div className="self-center max-w-[90%] text-center text-[12px] sm:text-[11px] text-fg-subtle italic px-3 py-1">{fmt(msg.created_at)} · {msg.content}</div>;
  }
  const assistant = msg.sender_type === 'assistant';
  const name = msg.sender_name || (assistant ? 'Trợ lý AI' : msg.sender_id);
  return (
    <div className="flex gap-2">
      <Avatar name={name} kind={assistant ? 'assistant' : undefined} size="sm" />
      <div className="flex-1 min-w-0">
        <div className="text-[12px] sm:text-[11px] text-fg-muted flex flex-wrap items-center gap-x-1.5">
          <span className="font-semibold text-fg-strong">{name}</span>
          {msg.sender_id && <span className="font-mono text-fg-subtle">#{msg.sender_id}</span>}
          <span>· {fmt(msg.created_at)}</span>
          {assistant && msg.metadata?.model && <span className="font-mono text-fg-subtle">· {msg.metadata.model}</span>}
          {msg.edited_at && <span className="inline-flex items-center gap-0.5 text-amber-700 dark:text-amber-400"><Pencil size={10} /> đã sửa {fmt(msg.edited_at)}</span>}
          {msg.deleted && <span className="inline-flex items-center gap-0.5 font-semibold text-red-600 dark:text-red-400"><Trash2 size={10} /> đã xóa {fmt(msg.deleted_at)}</span>}
        </div>
        {replied && (
          <div className="mt-0.5 text-[12px] sm:text-[10px] text-fg-subtle truncate border-l-2 border-line pl-2">
            ↪ {replied.sender_name || 'Trợ lý AI'}: {(replied.content || '').replace(/\s+/g, ' ').slice(0, 120)}
          </div>
        )}
        <div className={`mt-1 rounded-xl px-3 py-2 border max-w-full ${msg.deleted ? 'border-red-300 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/20' : 'border-line bg-card'}`}>
          {msg.deleted && <div className="text-[12px] sm:text-[10px] font-semibold text-red-600 dark:text-red-400 mb-1">Nội dung gốc của tin đã bị người gửi xóa (thành viên không còn thấy):</div>}
          {msg.content ? <div className={`${PROSE} dark:prose-invert`}><Markdown>{msg.content}</Markdown></div>
            : <span className="text-[14px] sm:text-xs text-fg-subtle italic">(không có nội dung chữ)</span>}
          {msg.attachments?.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {msg.attachments.map(att => (
                <button key={att.id} type="button" onClick={() => onDownload(convId, att)} title={`Tải ${att.name}`}
                  className="inline-flex items-center gap-1.5 sm:gap-1 max-w-full px-2.5 py-2 sm:px-2 sm:py-1 rounded-lg border border-line bg-elevated text-[13px] sm:text-[11px] text-fg hover:underline">
                  <FileText size={14} className="shrink-0 sm:w-3 sm:h-3" /> <span className="truncate">{att.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        {msg.versions?.length > 0 && (
          <div className="mt-1">
            <button type="button" onClick={() => setShowVersions(v => !v)} className="inline-flex items-center gap-1 py-1.5 sm:py-0 text-[12px] sm:text-[10px] font-semibold text-fg-muted hover:text-fg-strong">
              <History size={13} className="sm:w-[11px] sm:h-[11px]" /> {showVersions ? 'Ẩn' : 'Xem'} {msg.versions.length} bản trước khi sửa
            </button>
            {showVersions && msg.versions.map((v, i) => (
              <div key={i} className="mt-1 rounded-lg border border-dashed border-line px-3 py-1.5 bg-elevated">
                <div className="text-[12px] sm:text-[10px] text-fg-subtle">Bản {i + 1}: viết {fmt(v.written_at)}, thay {fmt(v.replaced_at)}</div>
                <div className={`${PROSE} dark:prose-invert`}><Markdown>{v.content || ''}</Markdown></div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function ArchiveManager() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeId = Number(searchParams.get('c')) || null;
  const [list, setList] = useState(null);
  const [detail, setDetail] = useState(null);
  const [notice, setNotice] = useState(null);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    commAPI.listArchive().then(res => {
      if (res?.status === 'SUCCESS') setList(res.conversations);
      else { setList([]); setNotice({ type: 'error', text: res?.detail || 'Không tải được Lưu trữ nhóm.' }); }
    });
  }, []);

  useEffect(() => {
    setDetail(null);
    if (!activeId) return;
    commAPI.getArchive(activeId).then(res => {
      if (res?.status === 'SUCCESS') setDetail(res);
      else setNotice({ type: 'error', text: res?.detail || 'Không mở được nhóm đã kết thúc.' });
    });
  }, [activeId]);

  const byId = useMemo(() => new Map((detail?.messages || []).map(m => [m.id, m])), [detail]);
  const term = filter.trim().toLowerCase();
  const visible = (list || []).filter(c => !term || (c.title || '').toLowerCase().includes(term) || String(c.id) === term);

  const download = async (convId, att) => {
    const res = await commAPI.downloadArchiveAttachment(convId, att.id);
    if (res?.status === 'SUCCESS') saveBlob(res.blob, att.name || res.filename);
    else setNotice({ type: 'error', text: res?.detail || 'Không tải được tệp.' });
  };
  const exportDocx = async () => {
    setBusy(true);
    const res = await commAPI.exportArchive(activeId);
    setBusy(false);
    if (res?.status === 'SUCCESS') saveBlob(res.blob, res.filename);
    else setNotice({ type: 'error', text: res?.detail || 'Không xuất được DOCX.' });
  };

  const conv = detail?.conversation;
  const stats = detail ? {
    deleted: detail.messages.filter(m => m.deleted).length,
    edited: detail.messages.filter(m => m.versions?.length).length,
  } : null;

  return (
    <div className="w-screen h-app flex flex-col bg-app text-fg font-sans antialiased overflow-hidden pb-safe px-safe">
      <header className="h-header border-b border-line bg-panel px-3 sm:px-6 flex items-center gap-3 shrink-0">
        <button onClick={() => navigate('/comm')} aria-label="Về Trao đổi trực tuyến" className="p-2.5 -ml-1 sm:p-1.5 sm:ml-0 rounded-lg hover:bg-hover text-fg-muted hover:text-fg-strong transition-all">
          <ArrowLeft size={18} className="sm:w-4 sm:h-4" />
        </button>
        <Archive size={16} className="shrink-0 text-fg-muted" />
        <span className="text-base font-semibold text-fg-strong sm:text-sm sm:font-bold sm:uppercase sm:tracking-wider sm:text-fg truncate">Lưu trữ nhóm</span>
        <span className="hidden md:inline-flex items-center gap-1 text-xs text-fg-muted truncate"><Lock size={11} /> Nhóm đã kết thúc · chỉ đọc · chỉ Quản trị viên</span>
      </header>
      {notice && <div className="px-3 sm:px-4 pt-3"><Notice notice={notice} onClose={() => setNotice(null)} /></div>}

      <div className="flex-1 flex min-h-0">
        <aside className={`${activeId ? 'hidden md:flex' : 'flex'} w-full md:w-80 shrink-0 flex-col border-r border-line bg-panel`}>
          <div className="p-3 border-b border-line relative">
            <Search size={13} className="absolute left-6 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Tìm theo tên nhóm hoặc mã..." aria-label="Tìm nhóm đã kết thúc" className={`${inputCls} pl-8`} />
          </div>
          <ul className="flex-1 overflow-y-auto">
            {list === null ? (
              <li className="p-4 text-[14px] sm:text-xs text-fg-subtle flex items-center gap-2"><Loader2 size={13} className="animate-spin" /> Đang tải...</li>
            ) : visible.length === 0 ? (
              <li className="p-6 text-center text-[14px] sm:text-xs text-fg-subtle">{term ? 'Không có nhóm phù hợp.' : 'Chưa có nhóm nào kết thúc.'}</li>
            ) : visible.map(c => (
              <li key={c.id}>
                <button onClick={() => setSearchParams({ c: String(c.id) })} aria-current={c.id === activeId ? 'true' : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-3 sm:py-2.5 text-left transition-colors ${c.id === activeId ? 'bg-active' : 'hover:bg-hover'}`}>
                  <Avatar name={c.title || 'Nhóm'} kind="group" />
                  <span className="flex-1 min-w-0">
                    <span className="block truncate text-[15px] sm:text-xs font-semibold text-fg-strong">{c.title || `Nhóm ${c.id}`}</span>
                    <span className="block truncate text-[12px] sm:text-[11px] text-fg-subtle">
                      Kết thúc {formatShortTime(c.ended_at)} · {c.member_count} người · {c.message_count} tin
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section className={`${activeId ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 flex-col`}>
          {!activeId ? (
            <div className="m-auto flex flex-col items-center gap-2 text-[14px] sm:text-xs text-fg-subtle p-6 text-center max-w-sm">
              <Archive size={28} className="opacity-40" />
              Chọn một nhóm đã kết thúc để xem lại toàn bộ lịch sử trao đổi. Dữ liệu được lưu nguyên trạng trong CSDL và chỉ xem được, không sửa hay xóa.
            </div>
          ) : !detail ? (
            <div className="m-auto text-[14px] sm:text-xs text-fg-subtle flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Đang mở...</div>
          ) : (
            <>
              <div className="shrink-0 border-b border-line bg-panel px-3 sm:px-4 py-2.5 flex flex-wrap items-center gap-2 sm:gap-3">
                <button onClick={() => setSearchParams({})} aria-label="Danh sách nhóm" className="md:hidden p-2.5 -ml-1 rounded-lg hover:bg-hover text-fg-muted"><ArrowLeft size={18} /></button>
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] sm:text-sm font-bold text-fg-strong truncate">{conv.title || `Nhóm ${conv.id}`}</div>
                  <div className="text-[12px] sm:text-[11px] text-fg-muted">
                    Tạo {fmt(conv.created_at)} · kết thúc {fmt(conv.ended_at)} bởi {conv.ended_by_name}
                    {conv.ldap_unit ? ` · OpenLDAP ${conv.ldap_unit}` : ''} · {detail.messages.length} tin
                    {stats.deleted ? ` · ${stats.deleted} tin đã xóa` : ''}{stats.edited ? ` · ${stats.edited} tin đã sửa` : ''}
                  </div>
                </div>
                <Button variant="primary" icon={FileDown} busy={busy} onClick={exportDocx} title="Xuất toàn bộ lịch sử nguyên trạng ra tệp Word (.docx)">Xuất DOCX</Button>
              </div>
              <div className="flex-1 overflow-y-auto px-3 sm:px-4 py-3 flex flex-col gap-3">
                <div className="rounded-xl border border-line bg-panel p-3">
                  <div className="flex items-center gap-1.5 text-[13px] sm:text-[11px] font-semibold text-fg-muted mb-1.5"><Users size={14} className="sm:w-3 sm:h-3" /> Người từng tham gia ({detail.members.length})</div>
                  <ul className="grid sm:grid-cols-2 gap-x-4 gap-y-1">
                    {detail.members.map(m => (
                      <li key={m.user_id} className="text-[13px] sm:text-[11px] text-fg break-words sm:truncate">
                        <span className="font-semibold">{m.user_name}</span> <span className="font-mono text-fg-subtle">#{m.user_id}</span>
                        {m.member_role === 'owner' && <span className="text-amber-600"> · quản lý</span>}
                        <span className="text-fg-subtle"> · vào {fmt(m.joined_at)}{m.left_at ? ` · rời ${fmt(m.left_at)}` : ''}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="flex items-center gap-1.5 text-[12px] sm:text-[11px] text-fg-subtle"><Lock size={11} className="shrink-0" /> Chỉ đọc: không gửi, sửa, xóa được. Mỗi lần xem, xuất được ghi nhật ký.</div>
                {detail.messages.map((m, i) => {
                  const prev = detail.messages[i - 1];
                  const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
                  return (
                    <React.Fragment key={m.id}>
                      {newDay && <div className="self-center text-[12px] sm:text-[10px] font-semibold text-fg-subtle sm:uppercase sm:tracking-wider py-1">{formatDay(m.created_at)}</div>}
                      <ArchiveMessage msg={m} convId={conv.id} replied={m.reply_to ? byId.get(m.reply_to) : null} onDownload={download} />
                    </React.Fragment>
                  );
                })}
                {detail.messages.length === 0 && <div className="m-auto text-[14px] sm:text-xs text-fg-subtle flex items-center gap-1"><Bot size={12} /> Nhóm không có tin nhắn.</div>}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
