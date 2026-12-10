// Loại tệp trong Kho Dữ liệu: cách xem trực tiếp trong khung AI Chat/Work và biểu tượng ở thanh bên phải.
import { FileText, File, FileImage, FileAudio, FileVideo, FileArchive, FileSpreadsheet } from 'lucide-react';

const IMAGE = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.tif', '.tiff', '.svg', '.heic'];
const AUDIO = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.oga', '.flac', '.opus'];
const VIDEO = ['.mp4', '.m4v', '.webm', '.mov', '.mkv', '.avi'];
const ARCHIVE = ['.zip', '.7z', '.rar', '.tar', '.gz'];
const SHEET = ['.xls', '.xlsx', '.ods', '.csv'];
const TEXT = ['.txt', '.md', '.docx'];

// 'pdf' | 'image' | 'audio' | 'video' : xem bản gốc (AI Platform chỉ trả inline các định dạng an toàn, file.inline)
// 'text' : xem văn bản đã bóc tách;  'none' : chỉ tải về
export const viewKind = (file) => {
  const ext = String(file?.ext || '').toLowerCase();
  if (TEXT.includes(ext)) return 'text';
  if (file?.inline === false) return 'none';
  if (ext === '.pdf') return 'pdf';
  if (IMAGE.includes(ext)) return 'image';
  if (AUDIO.includes(ext)) return 'audio';
  if (VIDEO.includes(ext)) return 'video';
  return 'none';
};

export const fileIcon = (ext) => {
  ext = String(ext || '').toLowerCase();
  if (IMAGE.includes(ext)) return FileImage;
  if (AUDIO.includes(ext)) return FileAudio;
  if (VIDEO.includes(ext)) return FileVideo;
  if (ARCHIVE.includes(ext)) return FileArchive;
  if (SHEET.includes(ext)) return FileSpreadsheet;
  if (ext === '.pdf' || TEXT.includes(ext) || ['.doc', '.odt', '.rtf'].includes(ext)) return FileText;
  return File;
};

export const formatDuration = (seconds) => {
  const s = Math.round(Number(seconds) || 0);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
};
