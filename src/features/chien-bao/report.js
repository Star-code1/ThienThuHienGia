/** Xử lý ảnh đầu vào và văn bản đầu ra của Chiến Báo (hàm thuần, dễ test). */
const THREAD_NAME_MAX = 100;
const DEFAULT_TITLE = '🔥 CHIẾN BÁO THIÊN THƯ MÔN 🔥';
// Bảng tỷ số nằm ở nửa trái, bảng danh hiệu ở nửa phải; hai nửa gối nhau một đoạn để không cắt mất chữ
const LEFT_END = 0.45;
const RIGHT_START = 0.42;

/**
 * Cắt đôi ảnh tổng kết thành [nửa trái, nửa phải] (PNG) để DeepSeek không phải nén ảnh nguyên bản.
 * Không cắt được (thiếu sharp, ảnh hỏng) thì trả null -> dùng ảnh gốc.
 */
async function cropHalves(buffer) {
    try {
        const sharp = require('sharp');
        const { width, height } = await sharp(buffer).metadata();
        if (!width || !height) return null;
        const leftWidth = Math.round(width * LEFT_END);
        const rightLeft = Math.round(width * RIGHT_START);
        const cut = (left, w) => sharp(buffer).extract({ left, top: 0, width: w, height }).png().toBuffer();
        return await Promise.all([cut(0, leftWidth), cut(rightLeft, width - rightLeft)]);
    } catch (err) {
        console.warn('[ChienBao] Không cắt được ảnh, dùng ảnh gốc:', err.message);
        return null;
    }
}

const toDataUrl = (buffer, type = 'image/png') => `data:${type};base64,${buffer.toString('base64')}`;

/** Bỏ khối code bao ngoài nếu model lỡ bọc cả bài. */
function stripFence(text) {
    const m = String(text || '').trim().match(/^```[a-z]*\n([\s\S]*?)\n?```$/i);
    return (m ? m[1] : String(text || '')).trim();
}

/** Dòng "# ..." đầu tiên là tiêu đề, phần còn lại (từ câu dẫn dắt) là nội dung. */
function parseReport(raw) {
    const text = stripFence(raw);
    const lines = text.split('\n');
    const at = lines.findIndex((l) => /^#\s+\S/.test(l));
    if (at === -1) return { title: DEFAULT_TITLE, body: text, hasTitle: false };
    const title = lines[at].replace(/^#+\s*/, '').trim();
    const body = [...lines.slice(0, at), ...lines.slice(at + 1)].join('\n').trim();
    return { title, body, hasTitle: true };
}

/** Ép tiêu đề về dạng "🔥 [CHIẾN BÁO <ngày>] ..." (model hay bỏ dấu ngoặc vuông). */
function normalizeTitle(title, date = '') {
    const label = String(date || '').trim() || 'BANG CHIẾN';
    let rest = String(title).replace(/^🔥\s*/, '');
    const head = rest.match(/^(\[?)\s*CHIẾN BÁO\b/i);
    if (!head) return title;
    rest = rest.slice(head[0].length).trim();
    if (head[1]) {
        rest = rest.slice(rest.indexOf(']') + 1); // bỏ phần ngày (model có thể ghi sai) tới dấu ]
    } else if (rest.toUpperCase().startsWith(label.toUpperCase())) {
        rest = rest.slice(label.length);
    } else if (/^BANG CHIẾN\b/i.test(rest)) {
        rest = rest.slice('BANG CHIẾN'.length);
    }
    rest = rest.replace(/^[\s:\-–]+/, '').trim();
    return ('🔥 [CHIẾN BÁO ' + label + '] ' + rest).trim();
}

const clip = (text, max) => (text.length <= max ? text : text.slice(0, max - 1) + '…');

/** Chia thành các tin <= max ký tự: ưu tiên ngắt ở dấu ---, rồi đến ranh giới dòng. */
function splitChunks(text, max = 1900) {
    const pieces = [];
    for (const section of String(text).split(/\n-{3,}\n/)) {
        let current = '';
        for (const line of section.split('\n')) {
            const parts = line.length > max ? line.match(new RegExp(`[\\s\\S]{1,${max}}`, 'g')) : [line];
            for (const part of parts) {
                if (current && current.length + part.length + 1 > max) {
                    pieces.push(current.trim());
                    current = '';
                }
                current += (current ? '\n' : '') + part;
            }
        }
        if (current.trim()) pieces.push(current.trim());
    }
    // Gộp các mảnh liền nhau cho đến khi sắp đầy, nối lại bằng dấu ---
    const chunks = [];
    for (const piece of pieces) {
        const last = chunks[chunks.length - 1];
        if (last && last.length + piece.length + 7 <= max) chunks[chunks.length - 1] = `${last}\n\n---\n\n${piece}`;
        else chunks.push(piece);
    }
    return chunks;
}

module.exports = { normalizeTitle, cropHalves, toDataUrl, parseReport, splitChunks, stripFence, clip, THREAD_NAME_MAX, DEFAULT_TITLE };
