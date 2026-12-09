// Thời khóa biểu theo tuần (ISO) của các lớp trong học kỳ đang chọn; "Cả học kỳ" hiện mọi buổi kèm khoảng tuần
import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '../identity/shared';
import {
  WEEKDAYS, WEEKDAY_LABEL, courseColor, firstWeekOf, isoWeek, mondayOf, shiftWeek, slotInWeek, weeksText,
} from './utils';

export default function TimetablePanel({ classes }) {
  const today = isoWeek();
  const slots = useMemo(() => classes.flatMap(c => (c.schedule || []).map(s => ({ ...s, cls: c }))), [classes]);
  const hasThisWeek = slots.some(s => slotInWeek(s, today));
  const [week, setWeek] = useState(() => (hasThisWeek ? today : firstWeekOf(classes) || today));
  const [allWeeks, setAllWeeks] = useState(false);

  const visible = slots.filter(s => allWeeks || slotInWeek(s, week));
  const noSchedule = classes.filter(c => !(c.schedule || []).length);
  const monday = mondayOf(week);
  const dayDate = (i) => {
    const d = new Date(monday.getTime() + i * 86400000);
    return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  };

  if (!classes.length) return <p className="text-[14px] sm:text-xs text-fg-muted">Bạn chưa có Lớp Học phần nào trong học kỳ này.</p>;

  return (
    <div className="flex flex-col gap-3">
      {/* Điện thoại: hàng 1 là ‹ tuần ›, hàng 2 là "Tuần này" và "Cả học kỳ". Lưới giữ dạng danh sách theo ngày (1 cột), không cuộn ngang */}
      <div className="flex flex-wrap items-center gap-2">
        <Button icon={ChevronLeft} disabled={allWeeks} onClick={() => setWeek(w => shiftWeek(w, -1))} aria-label="Tuần trước" />
        <span className="text-[14px] sm:text-xs font-semibold text-fg-strong min-w-[11rem] max-sm:min-w-0 max-sm:flex-1 text-center">
          {allWeeks ? 'Cả học kỳ' : `Tuần ${week.week}/${week.year} (${dayDate(0)} – ${dayDate(6)})`}
        </span>
        <Button icon={ChevronRight} disabled={allWeeks} onClick={() => setWeek(w => shiftWeek(w, 1))} aria-label="Tuần sau" />
        <div className="basis-full sm:hidden" aria-hidden="true" />
        <Button disabled={allWeeks} className="max-sm:flex-1" onClick={() => setWeek(today)}>Tuần này</Button>
        <label className="flex items-center gap-1.5 min-h-11 sm:min-h-0 text-[14px] sm:text-xs text-fg-muted ml-1 max-sm:flex-1 max-sm:justify-center">
          <input type="checkbox" className="w-5 h-5 sm:w-auto sm:h-auto" checked={allWeeks} onChange={e => setAllWeeks(e.target.checked)} />Cả học kỳ
        </label>
      </div>
      <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 lg:grid-cols-7">
        {WEEKDAYS.map((d, i) => {
          const items = visible.filter(s => s.weekday === d).sort((a, b) => a.start.localeCompare(b.start));
          return (
            <section key={d} className="border border-line rounded-xl bg-card min-h-[4.5rem] sm:min-h-[6rem] flex flex-col">
              <header className="px-3 py-2 sm:py-1.5 border-b border-line text-[13px] sm:text-[11px] font-bold text-fg-strong flex justify-between">
                <span>{WEEKDAY_LABEL[d]}</span>{!allWeeks && <span className="font-normal text-fg-muted">{dayDate(i)}</span>}
              </header>
              <div className="p-2 flex flex-col gap-1.5">
                {items.map((s, k) => (
                  <div key={`${s.cls.class_code}-${k}`} className={`border rounded-lg px-2.5 sm:px-2 py-2 sm:py-1.5 text-[13px] sm:text-[11px] leading-snug ${courseColor(s.cls.course_id)}`}
                    title={`${s.cls.class_code} – ${s.cls.course_name}`}>
                    <b className="block">{s.start}–{s.end}</b>
                    <span className="block truncate">{s.cls.course_name || s.cls.course_id}</span>
                    <span className="block font-mono opacity-80">{s.cls.class_code.split('_').slice(2).join('_') || s.cls.class_code}{s.room ? ` · ${s.room}` : ''}</span>
                    {allWeeks && s.weeks?.length > 0 && <span className="block opacity-70">tuần {weeksText(s.weeks)}</span>}
                  </div>
                ))}
                {!items.length && <span className="text-[12px] sm:text-[10px] text-fg-subtle">—</span>}
              </div>
            </section>
          );
        })}
      </div>
      {noSchedule.length > 0 && (
        <p className="text-[13px] sm:text-[11px] text-fg-muted max-sm:break-words">Chưa có Thời khóa biểu: {noSchedule.map(c => c.class_code).join(', ')}.</p>
      )}
    </div>
  );
}
