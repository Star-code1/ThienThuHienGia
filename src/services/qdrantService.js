const crypto = require('crypto');

const QDRANT_URL = process.env.QDRANT_URL ? process.env.QDRANT_URL.replace(/\/$/, '') : null;
const QDRANT_API_KEY = process.env.QDRANT_API_KEY || null;
// Bộ sưu tập riêng cho vector bge-m3 (bộ cũ 'discord_messages' là vector 1536 chiều, không so sánh được)
const COLLECTION_NAME = 'discord_messages_bge';
const VECTOR_SIZE = 1024; // Cloudflare Workers AI @cf/baai/bge-m3
const EMBED_MODEL = 'cf-bge-m3';
const EMBED_CF_MODEL = '@cf/baai/bge-m3';
const EMBED_TIMEOUT_MS = 5000; // đang chờ trả lời người dùng nên không chờ lâu
const QDRANT_TIMEOUT_MS = 10000;
// Kết nối Qdrant lỗi -> chờ bấy lâu rồi mới thử lại (không khóa vĩnh viễn tới khi restart)
const QDRANT_RETRY_AFTER_MS = 60 * 1000;
// Đồng bộ với TTL của ChatMessage (60 ngày) để ký ức vector không sống lâu hơn tin nhắn gốc
const VECTOR_RETENTION_DAYS = 60;

let isQdrantAvailable = null; // null = chưa kiểm tra
let nextQdrantRetryAt = 0;
let qdrantErrorLogged = false;
let embeddingErrorLogged = false;

function qdrantHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    if (QDRANT_API_KEY) headers['api-key'] = QDRANT_API_KEY;
    return headers;
}

function qdrantFetch(path, options = {}) {
    return fetch(`${QDRANT_URL}${path}`, {
        ...options,
        headers: qdrantHeaders(),
        signal: AbortSignal.timeout(QDRANT_TIMEOUT_MS)
    });
}

/**
 * Embedding nhiều đoạn một lần qua Cloudflare. Trả về mảng vector, ném lỗi nếu không được.
 */
async function embedTexts(texts, timeoutMs = EMBED_TIMEOUT_MS) {
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const token = process.env.CLOUDFLARE_API_TOKEN;
    if (!accountId || !token) throw new Error('Thiếu CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN');

    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${EMBED_CF_MODEL}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: texts.map(t => String(t || '').slice(0, 4000)) }),
        signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) throw new Error(`Cloudflare embed ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()).result?.data;
    if (!Array.isArray(data) || data.length !== texts.length || data.some(v => v?.length !== VECTOR_SIZE)) {
        throw new Error('Cloudflare trả về embedding không hợp lệ');
    }
    return data;
}

/**
 * Sinh embedding cho 1 đoạn. Trả về { vector, model } hoặc null.
 */
async function generateEmbedding(text) {
    try {
        const [vector] = await embedTexts([text]);
        return { vector, model: EMBED_MODEL };
    } catch (err) {
        if (!embeddingErrorLogged) {
            console.warn(`⚠️ Cảnh báo: Không thể sinh Vector Embedding (${err.message}). Hệ thống vẫn lưu MongoDB & Summary bình thường!`);
            embeddingErrorLogged = true;
        }
        return null;
    }
}

/**
 * Khởi tạo Collection trong Qdrant nếu chưa tồn tại
 */
/**
 * Qdrant chỉ cho lọc theo trường đã có payload index. Tạo idempotent (đã có thì Qdrant trả OK).
 */
const PAYLOAD_INDEXES = { createdAt: 'datetime', guildId: 'keyword', channelId: 'keyword' };

async function ensurePayloadIndexes() {
    for (const [field, schema] of Object.entries(PAYLOAD_INDEXES)) {
        try {
            const res = await qdrantFetch(`/collections/${COLLECTION_NAME}/index?wait=true`, {
                method: 'PUT',
                body: JSON.stringify({ field_name: field, field_schema: schema })
            });
            if (!res.ok) {
                console.warn(`⚠️ Không thể tạo payload index ${field}:`, res.status, (await res.text()).slice(0, 300));
            }
        } catch (e) {
            console.warn(`⚠️ Không thể tạo payload index ${field}:`, e.message);
        }
    }
}

async function ensureQdrantCollection() {
    try {
        const checkRes = await qdrantFetch(`/collections/${COLLECTION_NAME}`);
        if (checkRes.ok) {
            await ensurePayloadIndexes();
            return true;
        }

        const createRes = await qdrantFetch(`/collections/${COLLECTION_NAME}`, {
            method: 'PUT',
            body: JSON.stringify({ vectors: { size: VECTOR_SIZE, distance: 'Cosine' } })
        });

        if (createRes.ok) {
            console.log(`✅ Qdrant Collection "${COLLECTION_NAME}" (size: ${VECTOR_SIZE}) đã khởi tạo thành công.`);
            await ensurePayloadIndexes();
            return true;
        }
        console.warn('⚠️ Không thể khởi tạo Qdrant Collection:', (await createRes.text()).slice(0, 300));
    } catch (e) {
        if (!qdrantErrorLogged) {
            console.warn(`⚠️ Không thể kết nối Qdrant Server (${e.cause?.code || e.message}). Sẽ tự thử lại sau ${QDRANT_RETRY_AFTER_MS / 1000}s.`);
            qdrantErrorLogged = true;
        }
    }
    return false;
}

/**
 * Qdrant có sẵn sàng không. Nếu lần trước lỗi thì chỉ thử lại sau QDRANT_RETRY_AFTER_MS,
 * thay vì khóa vĩnh viễn tới khi restart bot.
 */
async function isQdrantReady() {
    if (!QDRANT_URL) return false;
    if (isQdrantAvailable === true) return true;
    if (Date.now() < nextQdrantRetryAt) return false;

    isQdrantAvailable = await ensureQdrantCollection();
    if (isQdrantAvailable) {
        if (qdrantErrorLogged) console.log('✅ Đã kết nối lại Qdrant.');
        qdrantErrorLogged = false;
    } else {
        nextQdrantRetryAt = Date.now() + QDRANT_RETRY_AFTER_MS;
    }
    return isQdrantAvailable;
}

/** Lỗi mạng giữa chừng -> đánh dấu chưa sẵn sàng để lần sau kiểm tra lại */
function markQdrantDown(err) {
    isQdrantAvailable = false;
    nextQdrantRetryAt = Date.now() + QDRANT_RETRY_AFTER_MS;
    if (!qdrantErrorLogged) {
        console.warn(`⚠️ Mất kết nối Qdrant (${err.cause?.code || err.message}). Sẽ tự thử lại sau ${QDRANT_RETRY_AFTER_MS / 1000}s.`);
        qdrantErrorLogged = true;
    }
}

/**
 * Point ID ổn định & không va chạm: UUID dẫn xuất từ messageId (md5, định dạng UUID v3).
 * (Bản cũ băm 32-bit nên trùng ID -> vector của tin này ghi đè tin khác.)
 */
function messageIdToPointId(messageId) {
    const hex = crypto.createHash('md5').update(String(messageId)).digest('hex').split('');
    hex[12] = '3'; // version 3
    hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16); // variant RFC 4122
    const h = hex.join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Lưu Vector vào Qdrant DB
 */
async function upsertMessageVector({ messageId, guildId, channelId, authorId, username, content, createdAt }) {
    if (!(await isQdrantReady())) return false;

    const embedding = await generateEmbedding(content);
    if (!embedding) return false;

    try {
        const res = await qdrantFetch(`/collections/${COLLECTION_NAME}/points`, {
            method: 'PUT',
            body: JSON.stringify({
                points: [{
                    id: messageIdToPointId(messageId),
                    vector: embedding.vector,
                    payload: {
                        messageId,
                        guildId,
                        channelId,
                        authorId,
                        username,
                        content,
                        embedModel: embedding.model,
                        createdAt: new Date(createdAt).toISOString()
                    }
                }]
            })
        });

        if (!res.ok) {
            console.warn('⚠️ Qdrant từ chối upsert:', res.status, (await res.text()).slice(0, 300));
        }
        return res.ok;
    } catch (err) {
        markQdrantDown(err);
        return false;
    }
}

/**
 * Tìm kiếm câu chat tương đồng nhất trong Qdrant
 */
async function searchSimilarMessages({ text, guildId, channelId, allowedChannelIds, topK = 5 }) {
    if (!(await isQdrantReady())) return [];

    const embedding = await generateEmbedding(text);
    if (!embedding) return [];

    try {
        const mustConditions = [];
        if (guildId) mustConditions.push({ key: 'guildId', match: { value: guildId } });

        if (Array.isArray(allowedChannelIds) && allowedChannelIds.length > 0) {
            mustConditions.push({ key: 'channelId', match: { any: allowedChannelIds } });
        } else if (channelId) {
            mustConditions.push({ key: 'channelId', match: { value: channelId } });
        }

        const res = await qdrantFetch(`/collections/${COLLECTION_NAME}/points/search`, {
            method: 'POST',
            body: JSON.stringify({
                vector: embedding.vector,
                limit: topK,
                with_payload: true,
                filter: { must: mustConditions }
            })
        });

        if (!res.ok) {
            console.warn('⚠️ Qdrant search lỗi:', res.status, (await res.text()).slice(0, 300));
            return [];
        }

        const data = await res.json();
        return (data.result || []).map(r => ({
            username: r.payload?.username || 'Thành viên',
            content: r.payload?.content || '',
            score: r.score,
            createdAt: r.payload?.createdAt
        }));
    } catch (err) {
        markQdrantDown(err);
        return [];
    }
}

/**
 * Xóa vector cũ hơn VECTOR_RETENTION_DAYS (khớp TTL 60 ngày của ChatMessage trong MongoDB).
 */
async function pruneOldVectors(days = VECTOR_RETENTION_DAYS) {
    if (!(await isQdrantReady())) return false;

    const cutoff = new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
    try {
        const res = await qdrantFetch(`/collections/${COLLECTION_NAME}/points/delete`, {
            method: 'POST',
            body: JSON.stringify({
                filter: { must: [{ key: 'createdAt', range: { lt: cutoff } }] }
            })
        });
        if (!res.ok) {
            console.warn('⚠️ Không thể dọn vector cũ:', res.status, (await res.text()).slice(0, 300));
            return false;
        }
        console.log(`🧹 [Qdrant] Đã dọn vector cũ hơn ${days} ngày (trước ${cutoff.slice(0, 10)}).`);
        return true;
    } catch (err) {
        markQdrantDown(err);
        return false;
    }
}

module.exports = {
    embedTexts,
    ensureQdrantCollection,
    COLLECTION_NAME,
    EMBED_MODEL,
    generateEmbedding,
    upsertMessageVector,
    searchSimilarMessages,
    pruneOldVectors,
    messageIdToPointId,
    VECTOR_RETENTION_DAYS
};
