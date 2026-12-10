/** Ảnh đính kèm cho câu hỏi Hiền Giả + nhận diện tag bot. */
const MAX_IMAGES = 10; // giới hạn một khung ảnh của Discord
const MAX_BYTES = 8 * 1024 * 1024;
// DeepSeek nhận được ~24MB ảnh mỗi lần (đo 12/2026), 48MB thì lỗi
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
// Discord giới hạn ~10MB tệp mỗi tin: ảnh vượt mức vẫn được AI đọc nhưng không đăng lại
const MAX_UPLOAD_BYTES = 9.5 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 10000;
const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

const typeOf = (a) => String(a?.contentType || '').split(';')[0];
const isImage = (a) => Boolean(EXTENSIONS[typeOf(a)]) && (a.size || 0) <= MAX_BYTES;

/** Lấy ảnh từ các tin nhắn (theo thứ tự truyền vào): tối đa MAX_IMAGES, tổng không quá MAX_TOTAL_BYTES. */
function pickImages(...messages) {
    let total = 0;
    return messages
        .flatMap((m) => [...(m?.attachments?.values?.() || [])])
        .filter(isImage)
        .filter((a) => (total + (a.size || 0) <= MAX_TOTAL_BYTES ? ((total += a.size || 0), true) : false))
        .slice(0, MAX_IMAGES);
}

/**
 * Tải ảnh về: dataUrl để gửi cho AI (DeepSeek không tự tải được link Discord ổn định),
 * buffer để đính kèm lại vào tin của bot (link Discord gốc có hạn dùng).
 */
async function loadImages(attachments) {
    // Tải song song cho nhanh
    const loaded = await Promise.all(attachments.slice(0, MAX_IMAGES).map(async (a, i) => {
        const res = await fetch(a.url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
        if (!res.ok) throw new Error(`Không tải được ảnh (${res.status})`);
        const buffer = Buffer.from(await res.arrayBuffer());
        if (buffer.length > MAX_BYTES) throw new Error('Ảnh quá lớn');
        const type = typeOf(a);
        return { buffer, fileName: `anh${i + 1}.${EXTENSIONS[type]}`, dataUrl: `data:${type};base64,${buffer.toString('base64')}` };
    }));

    let uploaded = 0;
    return loaded.map((img) => {
        const show = uploaded + img.buffer.length <= MAX_UPLOAD_BYTES;
        if (show) uploaded += img.buffer.length;
        return { ...img, show };
    });
}

/** Tin có tag bot (hoặc role riêng của bot) không; trả kèm phần chữ còn lại. */
function readMention(content, botId, botRoleId) {
    const ids = [`<@!?${botId}>`, ...(botRoleId ? [`<@&${botRoleId}>`] : [])];
    const re = new RegExp(ids.join('|'), 'g');
    const text = String(content || '');
    const mentioned = re.test(text);
    return { mentioned, text: mentioned ? text.replace(re, '').trim() : text };
}

module.exports = { MAX_IMAGES, pickImages, loadImages, readMention };
