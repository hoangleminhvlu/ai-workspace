// Tốt nghiệp theo Học kỳ: SV đề xuất đề tài + GVHD, đăng ký Bảo vệ giữa kỳ, nộp hồ sơ, xem kết quả đã công bố; GVHD duyệt
// và chấm; thành viên Hội đồng chấm theo tiêu chí; người quản lý (Quản trị đào tạo, Trưởng BM, giám sát môn, GV lớp Tốt
// nghiệp) phân công GVHD, Hội đồng, cấu hình học kỳ, công bố kết quả, tải CSV. AI Platform kiểm tra quyền ở từng API.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, Download, Eye, EyeOff, FileText, Pencil, Plus, Save, Settings2, Trash2, Upload, Users, X } from 'lucide-react';
import { eduAPI } from '../../services/api';
import { Button, Field, Notice, Section, controlCls, inputCls } from '../identity/shared';
import { CouncilModal, SettingsModal, ThesisModal } from './GraduationModals';
import {
  COUNCIL_ROLE_LABEL, MENTOR_STATUS_CLS, MENTOR_STATUS_LABEL, fileSize, fmtScore, formatDateTime, personText,
} from './utils';

const Badge = ({ status }) => (
  <span className={`shrink-0 px-2 py-0.5 rounded-md border text-[12px] sm:text-[10px] font-semibold ${MENTOR_STATUS_CLS[status || '']}`}>{MENTOR_STATUS_LABEL[status || '']}</span>
);

function Files({ t, canEdit, onChanged, setNotice }) {
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(0);
  const download = (f) => eduAPI.download(`/theses/${t.id}/files/${encodeURIComponent(f.name)}`, f.name);
  const upload = async (files) => {
    if (!files.length) return;
    setBusy(true);
    const res = await eduAPI.thesisFiles(t.id, files);
    setBusy(false);
    setKey(k => k + 1);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không tải tệp lên được.' }); return; }
    onChanged();
  };
  const remove = async (f) => {
    if (!window.confirm(`Xóa tệp ${f.name}?`)) return;
    const res = await eduAPI.removeThesisFile(t.id, f.name);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không xóa được.' }); return; }
    onChanged();
  };
  return (
    <div className="flex flex-col gap-1">
      {(t.files || []).map(f => (
        <span key={f.name} className="flex items-center gap-2 text-[13px] sm:text-[11px]">
          <button onClick={() => download(f)} className="flex items-center gap-1 max-sm:min-w-0 py-1.5 sm:py-0 max-sm:text-left max-sm:break-all text-blue-600 dark:text-blue-400 hover:underline"><Download size={11} className="shrink-0" />{f.name}</button>
          <span className="shrink-0 text-fg-subtle">{fileSize(f.size)}</span>
          {canEdit && <button onClick={() => remove(f)} aria-label={`Xóa ${f.name}`} className="shrink-0 p-2 -my-1 sm:p-0 sm:my-0 text-red-600 dark:text-red-400"><Trash2 size={16} className="sm:w-[11px] sm:h-[11px]" /></button>}
        </span>
      ))}
      {!t.files?.length && <span className="text-[13px] sm:text-[11px] text-fg-subtle">Chưa có tệp hồ sơ.</span>}
      {canEdit && (
        <label className="flex items-center gap-2 text-[13px] sm:text-[11px] text-fg-muted">
          <Upload size={12} className={`shrink-0 ${busy ? 'animate-pulse' : ''}`} />
          <input key={key} type="file" multiple onChange={e => upload([...e.target.files])} aria-label="Tải tệp hồ sơ" className="max-sm:min-w-0 text-[14px] sm:text-xs" />
        </label>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ SV
function StudentView({ term, data, onChanged }) {
  const { settings, names } = data;
  const t = data.student.thesis;
  const [editing, setEditing] = useState(!t);
  const [f, setF] = useState({ spec: t?.spec || settings.specs[0]?.code || '', title: t?.title || '', summary: t?.summary || '',
    mentor_id: t?.mentor_id || '', co_mentor_id: t?.co_mentor_id || '' });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }));
  const propose = async () => {
    setBusy(true);
    const res = await eduAPI.proposeThesis(term, { ...f, mentor_id: f.mentor_id.trim(), co_mentor_id: f.co_mentor_id.trim() });
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không gửi được đề xuất.' }); return; }
    setNotice({ type: 'success', text: res.thesis.mentor_status === 'accepted' ? 'Đã lưu đề tài.' : 'Đã gửi đề xuất, chờ GVHD duyệt.' });
    setEditing(false);
    onChanged();
  };
  const slot = async (value) => {
    const res = await eduAPI.chooseMidterm(t.id, value);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không đăng ký được.' }); return; }
    onChanged();
  };
  const canPropose = data.reg_open;

  return (
    <Section title="Khóa luận / Đồ án Tốt nghiệp của tôi">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {t && !editing && (
        <article className="border border-line rounded-xl bg-card p-3.5 sm:p-4 flex flex-col gap-2">
          <header className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h4 className="text-[15px] sm:text-sm font-bold text-fg-strong">{t.title || 'Chưa có tên đề tài'}</h4>
              <p className="text-[13px] sm:text-[11px] text-fg-muted">
                {t.spec && <>Chuyên ngành {t.spec} · </>}GVHD {personText(names, t.mentor_id)}
                {t.co_mentor_id && <> · đồng hướng dẫn {personText(names, t.co_mentor_id)}</>} · lớp <span className="font-mono">{t.class_code}</span>
              </p>
            </div>
            <Badge status={t.mentor_status} />
          </header>
          {t.summary && <p className="text-[14px] sm:text-xs text-fg whitespace-pre-wrap">{t.summary}</p>}
          {t.mentor_note && <p className="text-[13px] sm:text-[11px] text-fg-muted border-l-2 border-line pl-2">GVHD: {t.mentor_note}</p>}
          {t.mentor_status === 'accepted' && settings.midterm_slots.length > 0 && (
            <label className="flex flex-wrap items-center gap-2 text-[13px] sm:text-[11px] text-fg-muted">
              Bảo vệ giữa kỳ:
              <select value={t.midterm_slot} onChange={e => slot(e.target.value)} className={`${controlCls} py-1 max-sm:py-2.5 w-auto max-sm:w-full`} aria-label="Khung giờ Bảo vệ giữa kỳ">
                <option value="">Chưa đăng ký</option>
                {settings.midterm_slots.map(s => (
                  <option key={s.id} value={s.id}>{s.id} · {formatDateTime(s.start_at)}{s.room ? ` · ${s.room}` : ''}{s.capacity ? ` (${s.capacity} chỗ)` : ''}</option>
                ))}
              </select>
            </label>
          )}
          {t.council && (
            <p className="text-[13px] sm:text-[11px] text-fg-muted flex flex-wrap items-center gap-1"><Users size={12} />Hội đồng <b className="text-fg">{t.council.code}</b> {t.council.name}
              {t.council.start_at && <> · {formatDateTime(t.council.start_at)}</>}{t.council.room && <> · {t.council.room}</>}</p>
          )}
          <Files t={t} canEdit onChanged={onChanged} setNotice={setNotice} />
          {t.published ? (
            <div className="grid grid-cols-3 gap-2 border-t border-line pt-2 text-center text-[14px] sm:text-xs">
              <div><span className="block text-[12px] sm:text-[10px] text-fg-muted">GVHD</span><b>{fmtScore(t.mentor_score)}</b></div>
              <div><span className="block text-[12px] sm:text-[10px] text-fg-muted">Hội đồng</span><b>{fmtScore(t.council_score)}</b></div>
              <div><span className="block text-[12px] sm:text-[10px] text-fg-muted">Điểm Tốt nghiệp</span><b className="text-emerald-700 dark:text-emerald-300 text-[15px] sm:text-sm">{fmtScore(t.final_score)}</b></div>
              {t.mentor_comment && <p className="col-span-3 text-left text-[13px] sm:text-[11px] text-fg-muted">Nhận xét GVHD: {t.mentor_comment}</p>}
            </div>
          ) : <p className="text-[13px] sm:text-[11px] text-fg-subtle">Kết quả hiển thị khi học kỳ Công bố kết quả Tốt nghiệp.</p>}
          {canPropose && <Button icon={Pencil} onClick={() => setEditing(true)} className="self-stretch sm:self-start">Sửa đề xuất</Button>}
        </article>
      )}
      {editing && (canPropose ? (
        <div className="border border-line rounded-xl bg-card p-3.5 sm:p-4 flex flex-col gap-2">
          <p className="text-[13px] sm:text-[11px] text-fg-muted">Lớp Tốt nghiệp: <span className="font-mono">{data.student.classes.join(', ')}</span>. Đề xuất gửi tới GVHD duyệt; đã được nhận thì muốn đổi GVHD hãy liên hệ người quản lý.</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="Chuyên ngành">
              <select value={f.spec} onChange={set('spec')} className={controlCls}>
                <option value="">–</option>
                {settings.specs.map(s => <option key={s.code} value={s.code}>{s.code} – {s.name}</option>)}
              </select>
            </Field>
            <Field label="Mã GVHD"><input value={f.mentor_id} onChange={set('mentor_id')} placeholder="2001100116" className={`${inputCls} font-mono`} /></Field>
            <Field label="Mã GV đồng hướng dẫn (nếu có)"><input value={f.co_mentor_id} onChange={set('co_mentor_id')} className={`${inputCls} font-mono`} /></Field>
          </div>
          <Field label="Tên đề tài"><input value={f.title} onChange={set('title')} maxLength={400} className={inputCls} /></Field>
          <Field label="Tóm tắt (mục tiêu, công nghệ, kết quả dự kiến)"><textarea rows={4} value={f.summary} onChange={set('summary')} className={inputCls} /></Field>
          <div className="flex gap-2 max-sm:[&>*]:flex-1">
            <Button variant="primary" icon={Save} busy={busy} disabled={!f.title.trim() || !f.mentor_id.trim()} onClick={propose}>Gửi đề xuất</Button>
            {t && <Button onClick={() => setEditing(false)}>Hủy</Button>}
          </div>
        </div>
      ) : <p className="text-[14px] sm:text-xs text-fg-muted">Ngoài thời hạn đề xuất đề tài Tốt nghiệp của học kỳ.</p>)}
    </Section>
  );
}

// ------------------------------------------------------------------------------------------------ GVHD
function MentorRow({ t, names, me, onChanged, setNotice }) {
  const [note, setNote] = useState('');
  const [score, setScore] = useState(t.mentor_score ?? '');
  const [comment, setComment] = useState(t.mentor_comment || '');
  const [busy, setBusy] = useState(false);
  const act = async (fn, ok) => {
    setBusy(true);
    const res = await fn();
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Thao tác không thành công.' }); return; }
    setNotice({ type: 'success', text: ok });
    onChanged();
  };
  const primary = t.mentor_id === me;
  return (
    <article className="border border-line rounded-xl bg-card p-3.5 sm:p-4 flex flex-col gap-2">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-[15px] sm:text-sm font-bold text-fg-strong">{t.title || '—'}</h4>
          <p className="text-[13px] sm:text-[11px] text-fg-muted">{personText(names, t.owner_id)} · <span className="font-mono">{t.class_code}</span>{t.spec && <> · {t.spec}</>}
            {!primary && ' · bạn là GV đồng hướng dẫn'}{t.midterm_slot && <> · giữa kỳ {t.midterm_slot}</>}{t.council && <> · HĐ {t.council.code}</>}</p>
        </div>
        <Badge status={t.mentor_status} />
      </header>
      {t.summary && <p className="text-[14px] sm:text-xs text-fg whitespace-pre-wrap">{t.summary}</p>}
      <Files t={t} onChanged={onChanged} setNotice={setNotice} />
      {primary && t.mentor_status === 'proposed' && (
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
          <input value={note} onChange={e => setNote(e.target.value)} placeholder="Ghi chú cho SV (không bắt buộc)" className={`${inputCls} flex-1 min-w-[12rem] max-sm:basis-full py-1 max-sm:py-2.5`} />
          <Button variant="primary" icon={Check} busy={busy} onClick={() => act(() => eduAPI.mentorDecision(t.id, true, note), 'Đã nhận hướng dẫn.')} className="max-sm:flex-1">Nhận hướng dẫn</Button>
          <Button icon={X} busy={busy} onClick={() => act(() => eduAPI.mentorDecision(t.id, false, note), 'Đã từ chối; SV có thể đề xuất GVHD khác.')} className="max-sm:flex-1">Từ chối</Button>
        </div>
      )}
      {primary && t.mentor_status === 'accepted' && (
        <div className="flex flex-wrap items-end gap-2 border-t border-line pt-2">
          <Field label="Điểm GVHD (0–10)"><input type="number" min="0" max="10" step="0.25" value={score} onChange={e => setScore(e.target.value)} className={`${inputCls} w-24 py-1 max-sm:py-2.5`} /></Field>
          <Field label="Nhận xét (SV thấy khi công bố)"><input value={comment} onChange={e => setComment(e.target.value)} className={`${inputCls} py-1 max-sm:py-2.5 min-w-[16rem] max-sm:min-w-0 max-sm:w-full`} /></Field>
          <Button icon={Save} busy={busy} onClick={() => act(() => eduAPI.mentorScore(t.id, score === '' ? null : Number(score), comment), 'Đã lưu điểm GVHD.')} className="max-sm:basis-full">Lưu điểm</Button>
        </div>
      )}
    </article>
  );
}

// ------------------------------------------------------------------------------------------------ thành viên Hội đồng
function MarkRow({ t, criteria, names, me, onChanged, setNotice }) {
  const mine = t.marks?.[me];
  const [vals, setVals] = useState(() => Object.fromEntries(criteria.map(c => [c.key, mine?.criteria?.[c.key] ?? ''])));
  const [note, setNote] = useState(mine?.note || '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const res = await eduAPI.councilMark(t.id, Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, v === '' ? null : Number(v)])), note);
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không lưu được điểm.' }); return; }
    setNotice({ type: 'success', text: `Đã lưu điểm ${t.owner_id}: ${fmtScore(res.thesis.marks?.[me]?.score)}.` });
    onChanged();
  };
  return (
    // Điện thoại: dòng hiển thị thành thẻ (tiêu đề cột ẩn, mỗi ô có nhãn riêng); giữ một dòng để không tách trạng thái nhập điểm
    <tr className="border-t border-line align-top max-sm:flex max-sm:flex-wrap max-sm:items-end max-sm:gap-x-3 max-sm:gap-y-2 max-sm:p-3">
      <td className="p-2 max-sm:p-0 max-sm:basis-full"><span className="font-mono">{t.owner_id}</span><span className="block text-fg-muted">{names?.[t.owner_id]}</span></td>
      <td className="p-2 max-w-[16rem] max-sm:p-0 max-sm:basis-full max-sm:max-w-none"><span className="block break-words">{t.title}</span><span className="text-[12px] sm:text-[10px] text-fg-subtle">GVHD {personText(names, t.mentor_id)}</span>
        <Files t={t} onChanged={onChanged} setNotice={setNotice} /></td>
      {criteria.map(c => (
        <td key={c.key} className="p-2 max-sm:p-0">
          <span className="sm:hidden block text-[12px] text-fg-subtle mb-1">{c.label}</span>
          <input type="number" min="0" max="10" step="0.25" value={vals[c.key]} onChange={e => setVals(v => ({ ...v, [c.key]: e.target.value }))}
            aria-label={`${c.label} ${t.owner_id}`} className="w-16 max-sm:w-20 bg-elevated border border-line rounded-md px-2 py-1 max-sm:py-2 text-[14px] sm:text-xs" />
        </td>
      ))}
      <td className="p-2 max-sm:p-0 max-sm:basis-full">
        <span className="sm:hidden block text-[12px] text-fg-subtle mb-1">Ghi chú</span>
        <input value={note} onChange={e => setNote(e.target.value)} aria-label={`Ghi chú ${t.owner_id}`} className="w-40 max-sm:w-full bg-elevated border border-line rounded-md px-2 py-1 max-sm:py-2 text-[14px] sm:text-xs" />
      </td>
      <td className="p-2 whitespace-nowrap max-sm:p-0 max-sm:self-center"><span className="sm:hidden text-fg-muted">Điểm </span><b>{fmtScore(mine?.score)}</b></td>
      <td className="p-2 max-sm:p-0 max-sm:ml-auto"><Button icon={Save} busy={busy} onClick={save} aria-label={`Lưu điểm ${t.owner_id}`} className="sm:!px-2 sm:!py-1" /></td>
    </tr>
  );
}

function CouncilMemberView({ data, me, onChanged, setNotice }) {
  const { criteria } = data.settings;
  return data.councils_member.map(c => (
    <Section key={c.id} title={`Hội đồng ${c.code} – ${c.name}`}>
      <p className="text-[13px] sm:text-[11px] text-fg-muted">
        {c.start_at && <>{formatDateTime(c.start_at)} · </>}{c.room && <>{c.room} · </>}
        {c.members.map(m => `${COUNCIL_ROLE_LABEL[m.role]} ${m.title ? `${m.title} ` : ''}${data.names?.[m.owner_id] || m.owner_id}`).join(' · ')}
      </p>
      <p className="text-[13px] sm:text-[11px] text-fg-muted">Chấm thang 10 theo tiêu chí: {criteria.map(x => `${x.label} ${x.weight}%`).join(' · ')}. Bạn chỉ thấy điểm của mình.</p>
      <div className="border border-line rounded-lg overflow-x-auto">
        <table className="w-full text-[14px] sm:text-xs max-sm:block">
          <thead className="bg-elevated text-fg-muted text-left max-sm:hidden">
            <tr><th className="p-2">SV</th><th className="p-2">Đề tài, hồ sơ</th>{criteria.map(x => <th key={x.key} className="p-2">{x.label}</th>)}<th className="p-2">Ghi chú</th><th className="p-2">Điểm</th><th /></tr>
          </thead>
          <tbody className="max-sm:block">
            {c.theses.map(t => <MarkRow key={`${t.id}-${t.marks?.[me]?.score}`} t={t} criteria={criteria} names={data.names} me={me} onChanged={onChanged} setNotice={setNotice} />)}
            {!c.theses.length && <tr className="max-sm:block"><td colSpan={criteria.length + 5} className="p-3 text-center text-fg-muted max-sm:block">Hội đồng chưa có hồ sơ.</td></tr>}
          </tbody>
        </table>
      </div>
    </Section>
  ));
}

// ------------------------------------------------------------------------------------------------ người quản lý
function ManagerView({ term, data, onChanged, setNotice }) {
  const { settings, names } = data;
  const m = data.managed;
  const [modal, setModal] = useState(null);   // { kind: settings | council | thesis, item }
  const [busy, setBusy] = useState(false);
  const without = m.candidates.filter(c => !m.theses.some(t => t.owner_id === c.owner_id));
  const publish = async (value) => {
    setBusy(true);
    const res = await eduAPI.gradSettings(term, { results_published: value });
    setBusy(false);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không cập nhật được.' }); return; }
    setNotice({ type: 'success', text: value ? 'Đã công bố kết quả Tốt nghiệp cho SV.' : 'Đã ẩn kết quả Tốt nghiệp.' });
    onChanged();
  };
  const removeCouncil = async (c) => {
    if (!window.confirm(`Xóa Hội đồng ${c.code}?`)) return;
    const res = await eduAPI.deleteCouncil(c.id);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không xóa được.' }); return; }
    onChanged();
  };
  const close = () => { setModal(null); onChanged(); };

  return (
    <Section title={m.classes ? `Quản lý lớp Tốt nghiệp ${m.classes.join(', ')}` : 'Quản lý Tốt nghiệp của học kỳ'}>
      <div className="flex flex-wrap items-center gap-2 [&>*]:grow sm:[&>*]:grow-0">
        <Button variant="primary" icon={Plus} disabled={!without.length} onClick={() => setModal({ kind: 'thesis' })}>Tạo hồ sơ ({without.length} SV chưa có)</Button>
        {data.manage && <>
          <Button icon={Settings2} onClick={() => setModal({ kind: 'settings' })}>Cấu hình học kỳ</Button>
          <Button icon={Users} onClick={() => setModal({ kind: 'council' })}>Tạo Hội đồng</Button>
          {settings.results_published
            ? <Button icon={EyeOff} busy={busy} onClick={() => publish(false)}>Ẩn kết quả</Button>
            : <Button icon={Eye} busy={busy} onClick={() => publish(true)}>Công bố kết quả</Button>}
          <Button icon={Download} onClick={() => eduAPI.download(`/graduation/${term}/results.csv`, `TotNghiep_HK${term}.csv`)}>Tải CSV</Button>
        </>}
      </div>
      <p className="text-[13px] sm:text-[11px] text-fg-muted">
        Điểm Tốt nghiệp = Hội đồng {fmtScore(settings.council_weight)} + GVHD {fmtScore(settings.mentor_weight)} (trọng số); điểm Hội đồng = trung bình
        các thành viên ({settings.criteria.map(c => `${c.label} ${c.weight}`).join(', ')}). {settings.results_published ? 'Đang công bố kết quả.' : 'Chưa công bố kết quả.'}
        {!data.manage && ' Cấu hình, Hội đồng do Quản trị đào tạo / Trưởng BM / người giám sát môn quản lý.'}
      </p>
      {m.councils.length > 0 && (
        <div className="flex flex-col gap-1">
          {m.councils.map(c => (
            <div key={c.id} className="flex flex-wrap items-center gap-2 text-[13px] sm:text-[11px] text-fg-muted">
              <b className="text-fg font-mono">{c.code}</b>{c.name}
              {c.start_at && <span>· {formatDateTime(c.start_at)}</span>}{c.room && <span>· {c.room}</span>}
              <span>· {c.members.length} thành viên · {c.theses} hồ sơ</span>
              {data.manage && <>
                <button onClick={() => setModal({ kind: 'council', item: c })} className="px-2 py-2 -my-1 sm:p-0 sm:my-0 text-blue-600 dark:text-blue-400 hover:underline">Sửa</button>
                <button onClick={() => removeCouncil(c)} aria-label={`Xóa ${c.code}`} className="p-2 -my-1 sm:p-0 sm:my-0 text-red-600 dark:text-red-400"><Trash2 size={16} className="sm:w-[11px] sm:h-[11px]" /></button>
              </>}
            </div>
          ))}
        </div>
      )}
      {/* Điện thoại: thẻ thay cho bảng 9 cột */}
      <ul className="sm:hidden border border-line rounded-lg divide-y divide-line">
        {m.theses.map(t => (
          <li key={t.id} className="p-3 flex flex-col gap-1.5 text-[14px]">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-fg-strong break-words">{names?.[t.owner_id] || t.owner_id}</div>
                <div className="text-[12px] text-fg-subtle font-mono break-all">{t.owner_id} · {t.class_code.split('_').pop()}{t.spec ? ` · ${t.spec}` : ''}{t.eligibility?.gpa ? ` · ĐTB ${t.eligibility.gpa}` : ''}</div>
              </div>
              <Button icon={Pencil} onClick={() => setModal({ kind: 'thesis', item: t })} aria-label={`Sửa hồ sơ ${t.owner_id}`} className="shrink-0" />
            </div>
            <div className="break-words">{t.title || <span className="text-fg-subtle">—</span>}{t.files?.length > 0 && <span className="text-[12px] text-fg-subtle"> · <FileText size={12} className="inline" /> {t.files.length} tệp</span>}</div>
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-fg-muted">GVHD {personText(names, t.mentor_id)} <Badge status={t.mentor_status} /></div>
            <div className="text-[13px] text-fg-muted">Giữa kỳ <span className="font-mono">{t.midterm_slot || '–'}</span> · Hội đồng <span className="font-mono">{t.council?.code || '–'}</span></div>
            <div className="grid grid-cols-3 gap-2 border-t border-line pt-1.5 text-center">
              <div><span className="block text-[12px] text-fg-muted">GVHD</span>{fmtScore(t.mentor_score)}</div>
              <div><span className="block text-[12px] text-fg-muted">HĐ ({Object.keys(t.marks || {}).length}/{t.council?.members?.length || 0})</span>{fmtScore(t.council_score)}</div>
              <div><span className="block text-[12px] text-fg-muted">Tốt nghiệp</span><b className="text-fg-strong">{fmtScore(t.final_score)}</b></div>
            </div>
          </li>
        ))}
        {!m.theses.length && <li className="p-4 text-center text-fg-muted text-[14px]">Chưa có hồ sơ Tốt nghiệp.</li>}
      </ul>
      <div className="hidden sm:block border border-line rounded-lg overflow-x-auto">
        <table className="w-full text-[14px] sm:text-xs">
          <thead className="bg-elevated text-fg-muted text-left">
            <tr><th className="p-2">SV</th><th className="p-2">Đề tài</th><th className="p-2">GVHD</th><th className="p-2">Giữa kỳ</th><th className="p-2">Hội đồng</th>
              <th className="p-2 text-center">GVHD</th><th className="p-2 text-center">HĐ</th><th className="p-2 text-center">Tốt nghiệp</th><th /></tr>
          </thead>
          <tbody>
            {m.theses.map(t => (
              <tr key={t.id} className="border-t border-line align-top">
                <td className="p-2 whitespace-nowrap"><span className="font-mono">{t.owner_id}</span><span className="block text-fg-muted">{names?.[t.owner_id]}</span>
                  <span className="text-[12px] sm:text-[10px] text-fg-subtle">{t.class_code.split('_').pop()}{t.spec ? ` · ${t.spec}` : ''}{t.eligibility?.gpa ? ` · ĐTB ${t.eligibility.gpa}` : ''}</span></td>
                <td className="p-2 max-w-[18rem]">{t.title || <span className="text-fg-subtle">—</span>}{t.files?.length > 0 && <span className="block text-[12px] sm:text-[10px] text-fg-subtle"><FileText size={10} className="inline" /> {t.files.length} tệp</span>}</td>
                <td className="p-2"><span className="block">{personText(names, t.mentor_id)}</span><Badge status={t.mentor_status} /></td>
                <td className="p-2 font-mono">{t.midterm_slot || '–'}</td>
                <td className="p-2 font-mono">{t.council?.code || '–'}</td>
                <td className="p-2 text-center">{fmtScore(t.mentor_score)}</td>
                <td className="p-2 text-center" title={Object.entries(t.marks || {}).map(([o, v]) => `${names?.[o] || o}: ${fmtScore(v.score)}`).join('\n')}>
                  {fmtScore(t.council_score)}<span className="block text-[12px] sm:text-[10px] text-fg-subtle">{Object.keys(t.marks || {}).length}/{t.council?.members?.length || 0}</span></td>
                <td className="p-2 text-center font-bold text-fg-strong">{fmtScore(t.final_score)}</td>
                <td className="p-2"><Button icon={Pencil} onClick={() => setModal({ kind: 'thesis', item: t })} aria-label={`Sửa hồ sơ ${t.owner_id}`} className="sm:!px-2 sm:!py-1" /></td>
              </tr>
            ))}
            {!m.theses.length && <tr><td colSpan={9} className="p-3 text-center text-fg-muted">Chưa có hồ sơ Tốt nghiệp.</td></tr>}
          </tbody>
        </table>
      </div>
      {modal?.kind === 'settings' && <SettingsModal term={term} settings={settings} onClose={close} />}
      {modal?.kind === 'council' && <CouncilModal term={term} council={modal.item} specs={settings.specs} names={names} onClose={close} />}
      {modal?.kind === 'thesis' && <ThesisModal term={term} thesis={modal.item} candidates={without} settings={settings} councils={m.councils} names={names} onClose={close} />}
    </Section>
  );
}

export default function GraduationPanel({ term, me }) {
  const [data, setData] = useState(null);
  const [notice, setNotice] = useState(null);
  const load = useCallback(async () => {
    const res = await eduAPI.graduation(term);
    if (res?.status === 'SUCCESS') setData(res); else setNotice({ type: 'error', text: res?.detail || 'Không tải được dữ liệu Tốt nghiệp.' });
  }, [term]);
  useEffect(() => { setData(null); if (term) load(); }, [term, load]);
  if (!data) return <><Notice notice={notice} onClose={() => setNotice(null)} /><p className="text-[14px] sm:text-xs text-fg-muted">Đang tải…</p></>;
  const empty = !data.student && !data.mentoring.length && !data.councils_member.length && !data.managed;
  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {empty && <p className="text-[14px] sm:text-xs text-fg-muted">Bạn không có hồ sơ, hướng dẫn hay Hội đồng Tốt nghiệp nào trong học kỳ này.</p>}
      {data.student && <StudentView key={data.student.thesis?.updated_at || 'new'} term={term} data={data} onChanged={load} />}
      {data.mentoring.length > 0 && (
        <Section title={`Hướng dẫn Tốt nghiệp (${data.mentoring.length})`}>
          <div className="grid gap-3 lg:grid-cols-2">
            {data.mentoring.map(t => <MentorRow key={`${t.id}-${t.updated_at}`} t={t} names={data.names} me={me} onChanged={load} setNotice={setNotice} />)}
          </div>
        </Section>
      )}
      {data.councils_member.length > 0 && <CouncilMemberView data={data} me={me} onChanged={load} setNotice={setNotice} />}
      {data.managed && <ManagerView term={term} data={data} onChanged={load} setNotice={setNotice} />}
    </div>
  );
}
