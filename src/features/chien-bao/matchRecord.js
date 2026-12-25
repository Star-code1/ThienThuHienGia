/** Lưu bài Chiến Báo vào trang "Dữ Liệu Trận Đấu" trên web. */
const MatchAnalysis = require('./models/MatchAnalysis');

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const RESULT_LINE_RE = /^.*\[\[\s*(?:KQ|KẾT QUẢ)[^\]]*\]\].*$/gimu;

/** Tách dòng máy đọc "[[KQ: THẮNG, THUA]]" khỏi bài; không có thì dựa vào icon 🟢/🔴 đầu dòng từng trận. */
function extractResult(raw) {
    const text = String(raw || '');
    const marker = (text.match(RESULT_LINE_RE) || []).join(' ').toUpperCase();
    let results = (marker.match(/THẮNG|THUA/gu) || []).map((w) => (w === 'THẮNG' ? 'thang' : 'thua'));
    const clean = text.replace(RESULT_LINE_RE, '').trim();
    if (!results.length) {
        results = (clean.match(/^\s*(?:🟢|🔴)/gmu) || []).map((s) => (s.includes('🟢') ? 'thang' : 'thua'));
    }
    const wins = results.filter((r) => r === 'thang').length;
    const losses = results.length - wins;
    // Không đọc được thì ghi "chưa rõ", quản trị chỉnh trên web
    const result = !results.length ? 'chua-ro' : wins === losses ? 'hoa' : wins > losses ? 'thang' : 'thua';
    return { text: clean, result };
}

/** "19/12" hoặc "19/12/2026" -> 00:00Z của ngày đó (năm gần nhất không ở tương lai). Không đọc được thì là hôm nay. */
function parseMatchDate(input, now = new Date()) {
    const today = new Date(now.getTime() + VN_OFFSET_MS);
    const fallback = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    const m = String(input || '').match(/(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{4}|\d{2}))?/);
    if (!m) return fallback;
    const [day, month] = [Number(m[1]), Number(m[2])];
    const make = (y) => new Date(Date.UTC(y, month - 1, day));
    let year = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : today.getUTCFullYear();
    if (!m[3] && make(year).getTime() > fallback.getTime() + DAY_MS) year -= 1;
    const date = make(year);
    return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : fallback;
}

async function saveMatchRecord({ title, body, url, result, date, author }) {
    return MatchAnalysis.create({
        source: 'chienbao',
        matchTitle: title,
        eventDate: parseMatchDate(date),
        result,
        report: body,
        reportUrl: url,
        author,
    });
}

module.exports = { extractResult, parseMatchDate, saveMatchRecord };
