/** Ảnh đính kèm cho câu hỏi Hiền Giả + nhận diện tag bot. */
const MAX_IMAGES = 3;
const MAX_BYTES = 8 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 10000;
const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

const typeOf = (a) => String(a?.contentType || '').split(';')[0];
const isImage = (a) => Boolean(EXTENSIONS[typeOf(a)]) && (a.size || 0) <= MAX_BYTES;

/** Lấy tối đa MAX_IMAGES ảnh từ các tin nhắn (theo thứ tự truyền vào). */
function pickImages(...messages) {
    return messages.flatMap((m) => [...(m?.attachments?.values?.() || [])]).filter(isImage).slice(0, MAX_IMAGES);
}

/**
 * Tải ảnh về: dataUrl để gửi cho AI (DeepSeek không tự tải được link Discord ổn định),
 * buffer để đính kèm lại vào tin của bot (link Discord gốc có hạn dùng).
 */
async function loadImages(attachments) {
    const out = [];
    for (const [i, a] of attachments.slice(0, MAX_IMAGES).entries()) {
        const res = await fetch(a.url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
        if (!res.ok) throw new Error(`Không tải được ảnh (${res.status})`);
        const buffer = Buffer.from(await res.arrayBuffer());
        if (buffer.length > MAX_BYTES) throw new Error('Ảnh quá lớn');
        const type = typeOf(a);
        out.push({ buffer, fileName: `anh${i + 1}.${EXTENSIONS[type]}`, dataUrl: `data:${type};base64,${buffer.toString('base64')}` });
    }
    return out;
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
