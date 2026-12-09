// Lớp của tôi: Lớp HP của học kỳ đang chọn theo vai trò (SV / GV / giám sát), mở Nhóm Trao đổi trực tuyến và Kho của lớp
import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardCheck, ClipboardList, Clock, FolderOpen, MessagesSquare, Users } from 'lucide-react';
import { eduAPI, requestOpenDomain } from '../../services/api';
import { Button, Section } from '../identity/shared';
import { EXAM_PHASE_CLS, EXAM_PHASE_LABEL, KIND_LABEL, ROLE_CLS, ROLE_LABEL, examTimeText, scheduleText } from './utils';
import ExamRoomModal from './ExamRoomModal';
import RosterModal from './RosterModal';

const ORDER = { teacher: 0, coteacher: 1, supervisor: 2, student: 3 };

export function RoleBadge({ role }) {
  return (
    <span className={`inline-flex px-2 py-0.5 rounded-md border text-[12px] sm:text-[10px] font-semibold whitespace-nowrap ${ROLE_CLS[role] || 'bg-elevated text-fg-muted border-line'}`}>
      {ROLE_LABEL[role] || role}
    </span>
  );
}

function ClassCard({ c, navigate, onRoster }) {
  const openStore = () => { requestOpenDomain(`Classes/${c.cloud_gid}`); navigate('/'); };
  return (
    <article className="border border-line rounded-xl bg-card p-4 flex flex-col gap-2.5">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-[15px] sm:text-sm font-bold text-fg-strong truncate" title={c.course_name}>{c.course_name || c.course_id}</h4>
          <p className="text-[12px] sm:text-[11px] font-mono text-fg-muted max-sm:break-all">{c.class_code} · {KIND_LABEL[c.kind] || c.kind}</p>
        </div>
        <RoleBadge role={c.role} />
      </header>
      <p className="text-[13px] sm:text-[11px] text-fg-muted flex items-start gap-1.5"><Clock size={12} className="mt-0.5 shrink-0" />{scheduleText(c.schedule)}</p>
      {/* Điện thoại: các nút chia đều theo hàng, dễ chạm */}
      <div className="flex flex-wrap gap-2 pt-1 max-sm:[&>*]:flex-1 max-sm:[&>*]:basis-[40%]">
        <Button variant="primary" icon={ClipboardList} onClick={() => navigate(`/edu/class/${encodeURIComponent(c.class_code)}`)}>Bài tập, thi, điểm</Button>
        {c.conv_id && <Button icon={MessagesSquare} onClick={() => navigate(`/comm?c=${c.conv_id}`)}>Nhóm trao đổi</Button>}
        {c.cloud_gid && <Button icon={FolderOpen} onClick={openStore}>Kho Dữ liệu</Button>}
        {c.role !== 'student' && <Button icon={Users} onClick={() => onRoster(c)}>Danh sách lớp</Button>}
      </div>
    </article>
  );
}

export default function MyClassesPanel({ me, term, navigate }) {
  const [roster, setRoster] = useState(null);
  const [proctoring, setProctoring] = useState([]);
  const [room, setRoom] = useState(null);
  const staff = (me.classes || []).some(c => c.role !== 'student') || !(me.classes || []).length;
  const loadProctoring = () => eduAPI.proctoring().then(res => setProctoring(Array.isArray(res?.exams) ? res.exams : []));
  useEffect(() => { if (staff) loadProctoring(); }, [staff]);
  const classes = useMemo(() => (me.classes || [])
    .filter(c => c.term_id === term)
    .sort((a, b) => (ORDER[a.role] - ORDER[b.role]) || a.class_code.localeCompare(b.class_code)), [me, term]);
  const requests = (me.course_requests || []).filter(r => r.term_id === term && r.status === 'requested');
  const teach = (me.teach_requests || []).filter(r => r.class_code.startsWith(`${term}_`));
  const otherTerms = [...new Set((me.classes || []).map(c => c.term_id))].filter(t => t !== term).sort().reverse();

  return (
    <div className="flex flex-col gap-4">
      {classes.length === 0 ? (
        <p className="text-[14px] sm:text-xs text-fg-muted">
          Bạn chưa có Lớp Học phần nào trong học kỳ này.
          {otherTerms.length > 0 && ` Bạn có lớp ở học kỳ ${otherTerms.join(', ')} (chọn học kỳ ở góc trên).`}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {classes.map(c => <ClassCard key={c.class_code} c={c} navigate={navigate} onRoster={setRoster} />)}
        </div>
      )}
      {proctoring.length > 0 && (
        <Section title="Coi thi">
          {proctoring.map(e => (
            <div key={e.id} className="flex flex-wrap items-center gap-2 text-[14px] sm:text-xs max-sm:pb-3 max-sm:border-b max-sm:border-line max-sm:last:border-0 max-sm:last:pb-0">
              <span className={`px-2 py-0.5 rounded-md border text-[12px] sm:text-[10px] font-semibold ${EXAM_PHASE_CLS[e.phase]}`}>{EXAM_PHASE_LABEL[e.phase]}</span>
              <b className="text-fg">{e.title}</b>
              <span className="text-fg-muted max-sm:basis-full max-sm:break-words">{examTimeText(e)}{e.room ? ` · phòng ${e.room}` : ''} · <span className="font-mono max-sm:break-all">{e.class_codes.join(', ')}</span></span>
              <Button icon={ClipboardCheck} className="max-sm:basis-full" onClick={() => setRoom(e)}>Điểm danh</Button>
            </div>
          ))}
        </Section>
      )}
      {(requests.length > 0 || teach.length > 0) && (
        <Section title="Đang chờ xử lý">
          {requests.map(r => (
            <p key={r.course_id} className="text-[14px] sm:text-xs text-fg-muted">Đăng ký môn <b className="text-fg">{r.course_name || r.course_id}</b> ({r.course_id}) – chờ xếp lớp.</p>
          ))}
          {teach.map(r => (
            <p key={r.class_code} className="text-[14px] sm:text-xs text-fg-muted">Đăng ký giảng dạy lớp <b className="font-mono text-fg">{r.class_code}</b> – chờ phân công.</p>
          ))}
        </Section>
      )}
      {room && <ExamRoomModal exam={room} onClose={() => { setRoom(null); loadProctoring(); }} />}
      {roster && <RosterModal classCode={roster.class_code} title={`${roster.class_code} – ${roster.course_name}`} onClose={() => setRoster(null)} />}
    </div>
  );
}
