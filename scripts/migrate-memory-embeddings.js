/**
 * Chép ký ức chat từ bộ cũ 'discord_messages' sang bộ mới (embedding bge-m3).
 * Chạy lại bao nhiêu lần cũng được: point trùng id sẽ ghi đè. KHÔNG xoá bộ cũ.
 *   node scripts/migrate-memory-embeddings.js
 */
require('dotenv').config({ quiet: true });
const { embedTexts, ensureQdrantCollection, COLLECTION_NAME, EMBED_MODEL, VECTOR_RETENTION_DAYS } = require('../src/services/qdrantService');

const OLD_COLLECTION = 'discord_messages';
const BATCH = 50;
const base = (process.env.QDRANT_URL || '').replace(/\/$/, '');
const headers = { 'Content-Type': 'application/json', ...(process.env.QDRANT_API_KEY ? { 'api-key': process.env.QDRANT_API_KEY } : {}) };

async function qdrant(path, method, body) {
    const res = await fetch(`${base}${path}`, { method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`Qdrant ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return (await res.json()).result;
}

async function withRetry(fn, retries = 5) {
    for (let i = 0; ; i++) {
        try { return await fn(); } catch (e) {
            if (i >= retries) throw e;
            await new Promise(r => setTimeout(r, 2000 * (i + 1)));
        }
    }
}

(async () => {
    if (!(await ensureQdrantCollection())) throw new Error('Không tạo được bộ sưu tập mới');
    const cutoff = Date.now() - VECTOR_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    let offset = null;
    let copied = 0;
    let skipped = 0;
    do {
        const page = await withRetry(() => qdrant(`/collections/${OLD_COLLECTION}/points/scroll`, 'POST', {
            limit: BATCH, with_payload: true, with_vector: false, ...(offset ? { offset } : {})
        }));
        const keep = page.points.filter(p => p.payload?.content && !(Date.parse(p.payload.createdAt) < cutoff));
        skipped += page.points.length - keep.length;
        if (keep.length) {
            const vectors = await withRetry(() => embedTexts(keep.map(p => p.payload.content), 60000));
            await withRetry(() => qdrant(`/collections/${COLLECTION_NAME}/points?wait=true`, 'PUT', {
                points: keep.map((p, i) => ({ id: p.id, vector: vectors[i], payload: { ...p.payload, embedModel: EMBED_MODEL } }))
            }));
            copied += keep.length;
        }
        offset = page.next_page_offset;
        if (copied % 2000 < BATCH) console.log(`… đã chép ${copied}`);
    } while (offset);
    console.log(`✅ Xong: chép ${copied}, bỏ qua ${skipped} (quá ${VECTOR_RETENTION_DAYS} ngày hoặc rỗng).`);
})().catch(e => { console.error('❌', e.message); process.exit(1); });
