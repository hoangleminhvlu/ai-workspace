// Lưu trữ AI-LMS (chỉ đọc): tệp đã di trú từ AI-LMS – thư mục SV (Sinh viên, Projects) theo môn, đề / bài thi, thực tập,
// tốt nghiệp. Người quản lý môn ở bất kỳ học kỳ nào xem được khu của môn mình; Tốt nghiệp: Quản trị đào tạo, Trưởng Bộ môn.
// Tài liệu giảng dạy của GV đã chép vào Kho Môn (thư mục AI-LMS), không nằm ở đây.
import React, { useCallback, useEffect, useState } from 'react';
import { Archive, ChevronRight, Download, Folder, FileText } from 'lucide-react';
import { eduAPI } from '../../services/api';
import { Notice, Section } from '../identity/shared';
import { fileSize, formatDateTime } from './utils';

function Browser({ root, setNotice }) {
  const [path, setPath] = useState(root.path);
  const [entries, setEntries] = useState(null);
  const load = useCallback(async (p) => {
    const res = await eduAPI.archiveList(root.area, p);
    if (res?.status !== 'SUCCESS') { setNotice({ type: 'error', text: res?.detail || 'Không mở được thư mục.' }); return; }
    setEntries(res.entries);
    setPath(p);
  }, [root.area, setNotice]);
  useEffect(() => { load(root.path); }, [load, root.path]);

  const rel = path.slice(root.path.length).split('/').filter(Boolean);
  const crumbs = [{ name: root.path || '/', path: root.path },
    ...rel.map((name, i) => ({ name, path: [root.path, ...rel.slice(0, i + 1)].filter(Boolean).join('/') }))];
  const join = (name) => (path ? `${path}/${name}` : name);
  return (
    <div className="flex flex-col gap-2">
      <nav className="flex flex-wrap items-center gap-1 text-[11px] text-fg-muted" aria-label="Đường dẫn">
        <span className="font-semibold text-fg">{root.label}</span>
        {crumbs.map((c, i) => (
          <React.Fragment key={c.path}>
            <ChevronRight size={11} />
            {i === crumbs.length - 1 ? <span className="font-mono text-fg">{c.name}</span>
              : <button onClick={() => load(c.path)} className="font-mono hover:underline">{c.name}</button>}
          </React.Fragment>
        ))}
      </nav>
      <div className="border border-line rounded-lg divide-y divide-line">
        {entries === null && <p className="px-3 py-2 text-xs text-fg-muted">Đang tải…</p>}
        {entries?.length === 0 && <p className="px-3 py-2 text-xs text-fg-muted">Thư mục trống.</p>}
        {entries?.map(e => (
          <div key={e.name} className="flex items-center gap-2 px-3 py-1.5 text-xs">
            {e.dir ? <Folder size={13} className="text-amber-600 shrink-0" /> : <FileText size={13} className="text-fg-muted shrink-0" />}
            {e.dir
              ? <button onClick={() => load(join(e.name))} className="text-left hover:underline truncate">{e.name}</button>
              : <span className="truncate">{e.name}</span>}
            <span className="ml-auto shrink-0 text-[10px] text-fg-subtle">{e.dir ? '' : `${fileSize(e.size)} · `}{formatDateTime(e.mtime)}</span>
            {!e.dir && (
              <button onClick={() => eduAPI.download(eduAPI.archiveFileUrl(root.area, join(e.name)), e.name)} aria-label={`Tải ${e.name}`}
                className="shrink-0 text-blue-600 dark:text-blue-400"><Download size={13} /></button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ArchivePanel() {
  const [data, setData] = useState(null);
  const [notice, setNotice] = useState(null);
  const [open, setOpen] = useState(null);
  useEffect(() => {
    eduAPI.archive().then(res => {
      if (res?.status === 'SUCCESS') setData(res); else setNotice({ type: 'error', text: res?.detail || 'Không tải được Lưu trữ AI-LMS.' });
    });
  }, []);
  if (!data) return <><Notice notice={notice} onClose={() => setNotice(null)} /><p className="text-xs text-fg-muted">Đang tải…</p></>;
  const key = (r) => `${r.area}:${r.path}`;
  const groups = data.roots.reduce((acc, r) => { (acc[r.course_id] ||= []).push(r); return acc; }, {});
  return (
    <div className="flex flex-col gap-4">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <Section title="Lưu trữ AI-LMS (chỉ đọc)" icon={Archive}>
        <p className="text-[11px] text-fg-muted">
          Tệp chuyển từ AI-LMS: bài làm và đồ án của SV theo môn (mọi học kỳ), đề / bài thi, thực tập, tốt nghiệp. Tài liệu giảng
          dạy của GV nằm trong Kho Môn, thư mục AI-LMS. Chỉ người quản lý môn xem được.
        </p>
        {!data.roots.length && <p className="text-xs text-fg-muted">Không có thư mục lưu trữ nào bạn được xem.</p>}
        {Object.entries(groups).map(([course, roots]) => (
          <div key={course || 'grad'} className="flex flex-col gap-1.5">
            <h4 className="text-[11px] font-semibold text-fg">{course ? <><span className="font-mono">{course}</span> {roots[0].course_name}</> : 'Toàn Khoa'}</h4>
            <div className="flex flex-wrap gap-2">
              {roots.map(r => (
                <button key={key(r)} onClick={() => setOpen(open && key(open) === key(r) ? null : r)}
                  className={`px-3 py-1.5 rounded-lg border text-xs ${open && key(open) === key(r) ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30 text-fg-strong' : 'border-line hover:bg-hover text-fg'}`}>
                  {r.label}
                </button>
              ))}
            </div>
            {open && roots.some(r => key(r) === key(open)) && <Browser key={key(open)} root={open} setNotice={setNotice} />}
          </div>
        ))}
      </Section>
    </div>
  );
}
