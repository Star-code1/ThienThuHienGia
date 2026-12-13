/**
 * Bước rà soát cuối: đảm bảo bài Chiến Báo chỉ có tiếng Việt (model đôi khi chèn chữ Trung/Nhật/Hàn).
 * Dò bằng code (chắc chắn, không tốn tiền); có lỗi mới nhờ AI viết lại, còn sót thì xóa thẳng.
 */
const { callMultiProviderAI } = require('../../services/aiProviders');

const FOREIGN_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const FOREIGN_ALL_RE = new RegExp(FOREIGN_RE.source, 'gu');

// Dấu câu toàn chiều rộng của chữ Trung/Nhật -> dấu ASCII
const PUNCTUATION = {
    '，': ', ', '、': ', ', '。': '. ', '：': ': ', '；': '; ', '！': '! ', '？': '? ',
    '（': ' (', '）': ') ', '「': '"', '」': '"', '『': '"', '』': '"', '《': '"', '》': '"',
    '【': '[', '】': ']', '～': '~', '·': '·',
};

const REVIEW_PROMPT = `Bạn là biên tập viên kiểm tra ngôn ngữ cho bài Chiến Báo của bang hội game Thiên Thư Môn.
Nhiệm vụ: nhận một bài viết tiếng Việt (Discord Markdown) có lẫn chữ Trung/Nhật/Hàn (ví dụ 帮, 战, 的) và trả về bản đã sửa để TOÀN BỘ là tiếng Việt.
Quy tắc:
- Mỗi cụm chữ Trung/Nhật/Hàn: dịch/diễn đạt lại bằng tiếng Việt (có thể phiên âm Hán Việt) cho đúng ý câu; nếu là tên riêng thì ghi phiên âm Hán Việt hoặc chữ Latin. Không để sót một ký tự Trung/Nhật/Hàn nào.
- Giữ NGUYÊN mọi thứ khác: cấu trúc, tiêu đề (dòng "# ..."), icon, in đậm, gạch đầu dòng, dấu ---, mọi con số, tên nhân vật viết bằng chữ Latin, độ dài. Không thêm bớt ý, không giải thích.
- Chỉ trả về bài đã sửa, không lời dẫn, không bọc khối code.`;

const hasForeignScript = (text) => FOREIGN_RE.test(String(text || ''));

function normalizePunctuation(text) {
    return String(text).replace(/[，、。：；！？（）「」『』《》【】～]/g, (c) => PUNCTUATION[c]).replace(/[ \t]{2,}/g, ' ').replace(/ +\n/g, '\n');
}

/** Xóa thẳng ký tự Trung/Nhật/Hàn còn sót, dọn ngoặc rỗng và khoảng trắng thừa. */
function stripForeignScript(text) {
    return String(text)
        .replace(FOREIGN_ALL_RE, '')
        .replace(/\(\s*\)|\[\s*\]|"\s*"/g, '')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/ +\n/g, '\n')
        .replace(/ +([,.!?:;])/g, '$1');
}

async function ensureVietnamese(text, { callAI = callMultiProviderAI } = {}) {
    const clean = normalizePunctuation(text);
    if (!hasForeignScript(clean)) return clean;

    console.warn('[ChienBao] Phát hiện chữ Trung/Nhật/Hàn trong bài, nhờ AI viết lại thuần Việt');
    try {
        const fixed = normalizePunctuation(await callAI({
            systemPrompt: REVIEW_PROMPT,
            userPrompt: clean,
            temperature: 0.2,
            maxTokens: 4000,
            deadlineMs: 120000,
            requestTimeoutMs: 100000,
            hedgeDelayMs: 80000,
        }));
        // Bản AI trả về phải còn nguyên khung bài (không bị rút ngắn, còn tiêu đề)
        const intact = fixed.length >= clean.length * 0.7 && /^#\s/m.test(fixed);
        if (intact) return hasForeignScript(fixed) ? stripForeignScript(fixed) : fixed;
        console.warn('[ChienBao] Bản AI rà soát không hợp lệ, xóa thẳng ký tự lạ');
    } catch (err) {
        console.warn('[ChienBao] Rà soát bằng AI lỗi, xóa thẳng ký tự lạ:', err.message);
    }
    return stripForeignScript(clean);
}

module.exports = { ensureVietnamese, hasForeignScript, normalizePunctuation, stripForeignScript };
