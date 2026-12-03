// Khung mã nguồn trong câu trả lời của Trợ lý AI (AI Chat/Work, Trao đổi trực tuyến) và mọi nơi hiển thị Markdown: thanh tiêu
// đề ghi ngôn ngữ và số dòng; Sao chép đúng nội dung gốc; Tải về thành tệp (CSV kèm BOM để Excel đọc đúng tiếng Việt); bật / tắt
// xuống dòng; CSV, TSV xem được dạng bảng; tô màu cú pháp, số dòng; khung dài thu gọn, bấm Xem toàn bộ để mở hết.
import { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, CircleAlert, Code2, Copy, Download, FileText, Table2, WrapText } from 'lucide-react';
import { copyText } from './clipboard';
import { codeLanguage, highlightHtml } from './codeLanguages';

const COLLAPSE_LINES = 30;
// Biểu tượng to hơn trên điện thoại, từ sm: về 12px như cũ
const ICON = 'sm:w-3 sm:h-3';

const saveText = (text, filename, mime) => {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};

// Điện thoại: chỉ hiện biểu tượng (nhãn đưa vào aria-label), vùng chạm 40×40px; từ sm: giữ nút nhỏ có nhãn như cũ
function ToolButton({ onClick, active, title, icon, label, pressed }) {
  return (
    <button type="button" onClick={onClick} title={title} aria-label={label} aria-pressed={pressed}
      className={`inline-flex items-center justify-center gap-1 min-w-10 min-h-10 px-2 sm:min-w-0 sm:min-h-0 sm:px-1.5 sm:py-0.5 rounded-md text-[11px] font-semibold transition-colors ${
        active ? 'bg-blue-600/15 text-blue-700 dark:text-blue-300' : 'text-[var(--code-muted)] hover:text-[var(--code-fg)] hover:bg-[var(--code-hover)]'}`}>
      {icon}<span className="hidden sm:inline">{label}</span>
    </button>
  );
}

export default function CodeBlock({ language, text }) {
  const lang = useMemo(() => codeLanguage(language, text), [language, text]);
  const html = useMemo(() => highlightHtml(text, lang.hl), [text, lang.hl]);
  const lines = useMemo(() => text.split('\n').length, [text]);
  const [copied, setCopied] = useState(null);       // null | 'ok' | 'fail'
  const [wrap, setWrap] = useState(false);
  // null: tự động (CSV / TSV hợp lệ thì xem dạng bảng); người dùng bấm thì giữ lựa chọn. Không lấy giá trị đầu khi câu trả lời
  // còn đang về dần (lúc đó bảng chưa đủ dòng)
  const [tableChoice, setTableChoice] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const showTable = (tableChoice ?? true) && lang.table;
  const tall = lines > COLLAPSE_LINES || (showTable && lang.table.length > COLLAPSE_LINES);

  const copy = async () => {
    const ok = await copyText(text);
    setCopied(ok ? 'ok' : 'fail');
    setTimeout(() => setCopied(null), 1800);
  };
  const download = () => {
    const csv = lang.ext === 'csv' || lang.ext === 'tsv';
    const name = lang.ext === 'Dockerfile' ? 'Dockerfile' : `iThunder_${(lang.key || 'van_ban').replace(/[^a-z0-9]+/gi, '_')}_${stamp()}.${lang.ext}`;
    saveText(csv ? `\uFEFF${text}` : text, name, csv ? 'text/csv' : 'text/plain');
  };

  return (
    <div className="not-prose my-2 rounded-lg border border-[var(--code-border)] bg-[var(--code-bg)] text-[var(--code-fg)] overflow-hidden max-w-full"
      data-code-raw={text}>
      <div className="flex items-center gap-1 pl-2.5 pr-0.5 py-0.5 sm:px-2 sm:py-1 border-b border-[var(--code-border)] bg-[var(--code-bar)]" data-copy-skip="">
        <Code2 size={14} className="shrink-0 text-[var(--code-muted)] sm:w-3 sm:h-3" />
        <span className="shrink-0 text-[13px] sm:text-[11px] font-semibold font-mono">{lang.label}</span>
        <span className="min-w-0 text-[12px] sm:text-[10px] text-[var(--code-muted)] truncate">
          · {showTable ? `${lang.table.length - 1} dòng dữ liệu · ${lang.table[0].length} cột` : `${lines} dòng`}
        </span>
        <span className="ml-auto flex items-center gap-0.5 shrink-0">
          {lang.table && (
            <ToolButton onClick={() => setTableChoice(!showTable)} active={false} pressed={Boolean(showTable)} icon={showTable ? <FileText size={18} className={ICON} /> : <Table2 size={18} className={ICON} />}
              label={showTable ? 'Văn bản' : 'Bảng'} title={showTable ? 'Xem văn bản gốc' : 'Xem dạng bảng'} />
          )}
          {!showTable && (
            <ToolButton onClick={() => setWrap(v => !v)} active={wrap} pressed={wrap} icon={<WrapText size={18} className={ICON} />} label="Xuống dòng"
              title={wrap ? 'Tắt xuống dòng (cuộn ngang)' : 'Xuống dòng cho dòng dài'} />
          )}
          <ToolButton onClick={download} icon={<Download size={18} className={ICON} />} label="Tải về" title={`Tải về thành tệp .${lang.ext}`} />
          <ToolButton onClick={copy} icon={copied === 'ok' ? <Check size={18} className={ICON} /> : copied === 'fail' ? <CircleAlert size={18} className={ICON} /> : <Copy size={18} className={ICON} />}
            label={copied === 'ok' ? 'Đã chép' : copied === 'fail' ? 'Lỗi' : 'Sao chép'} title="Sao chép đúng nội dung gốc" />
        </span>
      </div>

      <div className={`overflow-auto ${tall && !expanded ? 'max-h-[28rem]' : ''}`}>
        {showTable ? (
          <table className="w-full text-[13px] sm:text-[12px] border-collapse">
            <thead className="sticky top-0 bg-[var(--code-bar)]">
              <tr>{lang.table[0].map((h, i) => <th key={i} className="px-2 py-1 text-left font-semibold border-b border-[var(--code-border)] whitespace-nowrap">{h}</th>)}</tr>
            </thead>
            <tbody>
              {lang.table.slice(1).map((row, r) => (
                <tr key={r} className="odd:bg-transparent even:bg-[var(--code-hover)]">
                  {row.map((cell, i) => <td key={i} className="px-2 py-0.5 border-b border-[var(--code-border)] align-top whitespace-pre-wrap">{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="flex min-w-0 font-mono text-[13px] sm:text-[12px] leading-[1.6]">
            {!wrap && lines > 1 && (
              <pre aria-hidden="true" data-copy-skip="" className="m-0 py-2 pl-2 pr-2 text-right select-none text-[var(--code-muted)] border-r border-[var(--code-border)] shrink-0">
                {Array.from({ length: lines }, (_, i) => i + 1).join('\n')}
              </pre>
            )}
            <pre className={`m-0 p-2 flex-1 min-w-0 bg-transparent ${wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}`}>
              {html ? <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text}</code>}
            </pre>
          </div>
        )}
      </div>
      {tall && (
        <button type="button" onClick={() => setExpanded(v => !v)} data-copy-skip=""
          className="w-full flex items-center justify-center gap-1 py-2.5 sm:py-1 text-[13px] sm:text-[11px] font-semibold border-t border-[var(--code-border)] text-[var(--code-muted)] hover:text-[var(--code-fg)] hover:bg-[var(--code-hover)]">
          {expanded ? <><ChevronUp size={14} className={ICON} /> Thu gọn</> : <><ChevronDown size={14} className={ICON} /> Xem toàn bộ ({showTable ? `${lang.table.length - 1} dòng dữ liệu` : `${lines} dòng`})</>}
        </button>
      )}
    </div>
  );
}
