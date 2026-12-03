/**
 * TARA AI Workspace - Main iThunder AI OS Entry Point (V6.09.27)
 * Tập tin tạo lập môi trường trao đổi thông tin Text/Voice/Video Chat cho người dùng.
 */

import React, { useState } from 'react';
import { Crown, FileDown, Flag, LogOut, Save, UserMinus, UserPlus } from 'lucide-react';
import { commAPI } from '../../services/api';
import { Button, Field, Modal, Notice, inputCls } from '../identity/shared';
import { Avatar, UserPicker } from './shared';
import { conversationTitle, saveBlob } from './utils';

// Thông tin hội thoại: thành viên (online, quyền quản lý), thêm/bớt thành viên, đổi tên/kho Trợ lý AI, xuất lịch sử ra DOCX,
// kết thúc nhóm (người quản lý nhóm), rời hội thoại.
// Backend kiểm tra lại mọi quyền; nhóm gắn OpenLDAP chỉ đồng bộ thành viên theo memberUid.

export default function MembersDialog({ conversation, me, storages, onClose, onLeft, onChanged, onEnded }) {
  const isOwner = conversation.member_role === 'owner';
  const editable = conversation.kind !== 'direct';
  const manualMembers = editable && !conversation.ldap_unit;
  const [title, setTitle] = useState(conversation.title || '');
  const [domain, setDomain] = useState(conversation.metadata?.domain || conversation.ldap_unit || 'Public');
  // Hội thoại gắn phân vùng: thêm Kho Tri thức của phân vùng vào danh sách kho
  const domainOptions = conversation.ldap_unit ? [conversation.ldap_unit, ...storages] : storages;
  const [adding, setAdding] = useState([]);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null);

  const run = async (key, action, success) => {
    setBusy(key);
    const res = await action();
    setBusy('');
    if (res?.status === 'SUCCESS') {
      setNotice(success ? { type: 'success', text: success } : null);
      onChanged();
      return true;
    }
    setNotice({ type: 'error', text: res?.detail || 'Thao tác không thành công.' });
    return false;
  };

  const save = () => run('save', () => commAPI.updateConversation(conversation.id, { title: title.trim() || undefined, domain }), 'Đã lưu thông tin hội thoại.');
  const add = async () => {
    if (await run('add', () => commAPI.addMembers(conversation.id, adding.map(u => u.user_id)), 'Đã thêm thành viên.')) setAdding([]);
  };
  const remove = (m) => {
    if (!window.confirm(`Mời ${m.user_name} ra khỏi hội thoại?`)) return;
    run(`rm-${m.user_id}`, () => commAPI.removeMember(conversation.id, m.user_id), `Đã mời ${m.user_name} ra khỏi hội thoại.`);
  };
  const exportDocx = async () => {
    setBusy('export');
    const res = await commAPI.exportConversation(conversation.id);
    setBusy('');
    if (res?.status === 'SUCCESS') { saveBlob(res.blob, res.filename); setNotice({ type: 'success', text: `Đã xuất ${res.filename}.` }); }
    else setNotice({ type: 'error', text: res?.detail || 'Không xuất được lịch sử hội thoại.' });
  };
  const endGroup = async () => {
    if (!window.confirm('Kết thúc nhóm này?\n\n- Mọi thành viên (kể cả bạn) sẽ không còn thấy nhóm, không gửi, sửa, xóa được tin nhắn.\n'
      + '- Toàn bộ lịch sử trao đổi được lưu nguyên trạng trong CSDL; chỉ Quản trị viên Tổ chức xem được.\n'
      + '- Không mở lại được nhóm. Nếu cần, hãy bấm Xuất DOCX trước khi kết thúc.')) return;
    setBusy('end');
    const res = await commAPI.endConversation(conversation.id);
    setBusy('');
    if (res?.status === 'SUCCESS') onEnded();
    else setNotice({ type: 'error', text: res?.detail || 'Không kết thúc được nhóm.' });
  };
  const leave = async () => {
    if (!window.confirm('Rời hội thoại này? Bạn sẽ không đọc được tin nhắn mới.')) return;
    setBusy('leave');
    const res = await commAPI.removeMember(conversation.id, me);
    setBusy('');
    if (res?.status === 'SUCCESS') onLeft();
    else setNotice({ type: 'error', text: res?.detail || 'Không rời được hội thoại.' });
  };

  return (
    <Modal title={conversationTitle(conversation, me)} onClose={onClose}>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {conversation.ldap_unit && (
        <Notice notice={{ type: 'info', text: `Nhóm gắn posixGroup "${conversation.ldap_unit}" trên OpenLDAP: thành viên đồng bộ theo memberUid của nhóm.` }} />
      )}

      {editable && isOwner && (
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] items-end">
          <Field label="Tên hội thoại">
            <input value={title} onChange={e => setTitle(e.target.value)} maxLength={255} className={inputCls} />
          </Field>
          <Field label="Kho Tri thức (@ai)">
            <select value={domain} onChange={e => setDomain(e.target.value)} className={inputCls}>
              {domainOptions.map(s => <option key={s} value={s}>{s === conversation.ldap_unit ? `Kho của phân vùng ${s}` : s}</option>)}
            </select>
          </Field>
          <Button icon={Save} busy={busy === 'save'} onClick={save}>Lưu</Button>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] sm:text-[11px] font-semibold text-fg-muted">Thành viên ({conversation.members.length})</span>
        <ul className="border border-line rounded-lg divide-y divide-line max-h-72 overflow-y-auto">
          {conversation.members.map(m => (
            <li key={m.user_id} className="min-h-[52px] sm:min-h-0 flex items-center gap-2.5 px-3 py-2">
              <Avatar name={m.user_name} online={m.online} size="sm" />
              <span className="flex-1 min-w-0">
                <span className="block text-[14px] sm:text-xs font-semibold text-fg-strong truncate">
                  {m.user_name}{m.user_id === me && <span className="font-normal text-fg-subtle"> (bạn)</span>}
                </span>
                <span className="block text-[12px] sm:text-[10px] text-fg-subtle">{m.online ? 'Đang trực tuyến' : 'Ngoại tuyến'} · #{m.user_id}</span>
              </span>
              {m.member_role === 'owner' && <span title="Quản lý nhóm" className="text-amber-500"><Crown size={13} /></span>}
              {manualMembers && isOwner && m.user_id !== me && (
                <Button variant="ghostDanger" icon={UserMinus} busy={busy === `rm-${m.user_id}`} onClick={() => remove(m)} aria-label={`Mời ${m.user_name} ra khỏi nhóm`} />
              )}
            </li>
          ))}
        </ul>
      </div>

      {manualMembers && isOwner && (
        <Field label="Thêm thành viên">
          <UserPicker selected={adding} onChange={setAdding} exclude={conversation.members.map(m => m.user_id)} />
          {adding.length > 0 && <div><Button icon={UserPlus} variant="primary" busy={busy === 'add'} onClick={add}>Thêm {adding.length} người</Button></div>}
        </Field>
      )}

      {/* Điện thoại: các nút xếp dọc, chiếm hết chiều ngang (dễ chạm); màn hình rộng: một hàng như cũ */}
      <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:justify-between sm:items-center pt-3 sm:pt-1 border-t border-line">
        <Button icon={FileDown} busy={busy === 'export'} onClick={exportDocx} title="Tải lịch sử trao đổi về máy thành tệp Word (.docx)">Xuất DOCX</Button>
        {editable && (
          <span className="flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            {isOwner && conversation.kind === 'group' && (
              <Button variant="ghostDanger" icon={Flag} busy={busy === 'end'} onClick={endGroup}
                title="Đóng nhóm: lịch sử lưu nguyên trạng, chỉ Quản trị viên Tổ chức xem được">Kết thúc nhóm</Button>
            )}
            <Button variant="ghostDanger" icon={LogOut} busy={busy === 'leave'} onClick={leave}>Rời hội thoại</Button>
          </span>
        )}
      </div>
      {editable && isOwner && (
        <span className="text-[12px] sm:text-[10px] text-fg-subtle">
          {conversation.members.length > 1 ? 'Khi bạn rời, quyền quản lý chuyển cho thành viên khác. ' : ''}
          {conversation.kind === 'group' ? 'Kết thúc nhóm: lịch sử giữ nguyên trong CSDL, chỉ Quản trị viên Tổ chức xem được, không ai sửa hay xóa được.' : ''}
        </span>
      )}
    </Modal>
  );
}
