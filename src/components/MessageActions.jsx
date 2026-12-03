/**
 * Hàng nút dưới câu hỏi và câu trả lời của Trợ lý AI, DÙNG CHUNG cho khung AI Chat/Work và Trao đổi trực tuyến (@ai, hội thoại
 * với Trợ lý AI): câu hỏi có "Sao chép"; câu trả lời có "Sao chép" (giữ định dạng khi dán vào Word) và "Lưu DOCX".
 * Cùng nút, cùng nhãn, cùng cách sao chép và cùng API tạo DOCX ở mọi nơi.
 */
import React, { useState } from 'react';
import { Copy, Check, FileDown, Loader2, CircleAlert } from 'lucide-react';
import iThunderAPI from '../services/api';
import { copyText } from './clipboard';

// Tên văn bản lấy từ dòng đầu của Prompt đã sinh ra câu trả lời
const titleFrom = (prompt) => (prompt || '').split('\n')[0].replace(/[#*_`>]/g, '').trim().slice(0, 80);

const saveBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

/**
 * @param content    Nội dung Markdown của tin nhắn
 * @param isAsst     true: câu trả lời của Trợ lý AI (có thêm nút Lưu DOCX); false: câu hỏi (Prompt)
 * @param prompt     Câu hỏi ngay trước câu trả lời (đặt tên tập tin DOCX)
 * @param getHtml    Hàm trả HTML đã dựng của tin nhắn (để dán vào Word giữ định dạng)
 * @param onAccent   Câu hỏi nằm trong bong bóng nền xanh (của chính người dùng); false: bong bóng nền sáng (câu hỏi @ai của
 *                   thành viên khác trong nhóm). Mặc định: câu hỏi nền xanh.
 */
export default function MessageActions({ content, isAsst, prompt, getHtml, onAccent = !isAsst }) {
  const [copied, setCopied] = useState(null);     // null | 'ok' | 'fail'
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const copy = async () => {
    const ok = await copyText(content, getHtml?.());
    setCopied(ok ? 'ok' : 'fail');
    setTimeout(() => setCopied(null), 1800);
  };

  const saveDocx = async () => {
    if (saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const res = await iThunderAPI.exportChatDocx(content, titleFrom(prompt));
      if (res?.status === 'SUCCESS') saveBlob(res.blob, res.filename);
      else setSaveError(res?.detail || 'Không tạo được tập tin DOCX.');
    } catch {
      setSaveError('Mất kết nối tới AI Gateway khi tạo tập tin DOCX.');
    } finally {
      setSaving(false);
    }
  };

  const button = `inline-flex items-center gap-1.5 sm:gap-1 px-2.5 py-2 sm:px-2 sm:py-1 rounded-lg text-[13px] sm:text-[11px] font-semibold transition-colors disabled:opacity-60 ${
    onAccent ? 'text-blue-100 hover:text-white hover:bg-white/15' : 'text-fg-muted hover:text-fg-strong hover:bg-hover'}`;

  return (
    <div className={`mt-1.5 sm:mt-2 -mx-1 sm:mx-0 flex flex-wrap items-center gap-1 ${onAccent ? 'justify-end' : ''}`}>
      <button type="button" onClick={copy} className={button}
        title={isAsst ? 'Sao chép câu trả lời (dán vào Word vẫn giữ định dạng)' : 'Sao chép câu hỏi (Prompt)'}>
        {copied === 'ok' ? <Check size={13} /> : copied === 'fail' ? <CircleAlert size={13} /> : <Copy size={13} />}
        <span aria-live="polite">{copied === 'ok' ? 'Đã sao chép' : copied === 'fail' ? 'Không sao chép được' : 'Sao chép'}</span>
      </button>
      {isAsst && (
        <button type="button" onClick={saveDocx} disabled={saving} className={button} title="Lưu câu trả lời thành tập tin Word (.docx)">
          {saving ? <Loader2 size={13} className="animate-spin" /> : <FileDown size={13} />}
          <span>{saving ? 'Đang tạo...' : 'Lưu DOCX'}</span>
        </button>
      )}
      {saveError && <span role="alert" className="text-[11px] text-red-600 dark:text-red-400">{saveError}</span>}
    </div>
  );
}
