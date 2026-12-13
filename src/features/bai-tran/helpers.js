/** Hàm thuần cho /taotran và /themvideo (dễ test). */
const DEFAULT_TEAM = 'THIÊN THƯ MÔN';
const THREAD_NAME_MAX = 100;

const clip = (text, max) => (text.length <= max ? text : text.slice(0, max - 1) + '…');
const squash = (text) => String(text || '').replace(/\s+/g, ' ').trim();

/** "5/3/2026" hoặc "05/03/2026" -> "05/03/2026"; ngày không có thật hoặc sai dạng -> null. */
function parseDate(input) {
    const m = squash(input).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!m) return null;
    const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
    return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

/** <DD/MM/YYYY> <BANG CHIẾN|SCRIM> <ĐỐI 1> VS <ĐỐI 2> */
function buildTitle({ date, kind, team1, team2 }) {
    const a = squash(team1) || DEFAULT_TEAM;
    return clip(`${date} ${kind} ${a} VS ${squash(team2)}`, THREAD_NAME_MAX);
}

/** Link YouTube hợp lệ (watch, youtu.be, shorts, live, embed) -> link chuẩn https; không phải -> null. */
function parseYoutube(input) {
    let url;
    try { url = new URL(squash(input)); } catch { return null; }
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
    let id = null;
    if (host === 'youtu.be') id = url.pathname.split('/')[1];
    else if (host === 'youtube.com') {
        const [, kind, second] = url.pathname.split('/');
        if (kind === 'watch') id = url.searchParams.get('v');
        else if (['shorts', 'live', 'embed', 'v'].includes(kind)) id = second;
    }
    if (!id || !/^[\w-]{6,20}$/.test(id)) return null;
    const list = url.searchParams.get('list');
    const t = url.searchParams.get('t') || url.searchParams.get('start');
    const base = `https://www.youtube.com/watch?v=${id}`;
    return base + (list ? `&list=${encodeURIComponent(list)}` : '') + (t && /^\d+s?$/.test(t) ? `&t=${t}` : '');
}

module.exports = { DEFAULT_TEAM, THREAD_NAME_MAX, clip, squash, parseDate, buildTitle, parseYoutube };
