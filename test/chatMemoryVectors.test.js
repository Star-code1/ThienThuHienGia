const test = require('node:test');
const assert = require('node:assert');

process.env.QDRANT_URL = 'http://qdrant.test';
process.env.CLOUDFLARE_ACCOUNT_ID = 'acc';
process.env.CLOUDFLARE_API_TOKEN = 'cf';
process.env.GEMINI_API_KEY = 'g';
process.env.OPENROUTER_API_KEY = 'o';

const calls = [];
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
global.fetch = async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ url, method: opts.method || 'GET', body });
    if (url.includes('api.cloudflare.com')) return json({ result: { data: body.text.map(() => Array(1024).fill(0.1)) } });
    if (url.endsWith('/points/search')) return json({ result: [{ score: 0.9, payload: { username: 'A', content: 'xin chào', createdAt: 'x' } }] });
    return json({ result: {} });
};

const qdrant = require('../src/services/qdrantService');

test('embedding chỉ dùng Cloudflare bge-m3, 1024 chiều', async () => {
    calls.length = 0;
    const e = await qdrant.generateEmbedding('chào');
    assert.strictEqual(e.vector.length, 1024);
    assert.strictEqual(e.model, 'cf-bge-m3');
    assert.strictEqual(calls.length, 1);
    assert.match(calls[0].url, /api\.cloudflare\.com.*bge-m3/);
});

test('tạo chỉ mục cho các trường dùng để lọc, và tìm trên bộ sưu tập mới', async () => {
    calls.length = 0;
    const found = await qdrant.searchSimilarMessages({ text: 'chào', guildId: 'g1', channelId: 'c1' });
    assert.strictEqual(found[0].content, 'xin chào');
    const indexed = calls.filter((c) => c.url.includes('/index')).map((c) => `${c.body.field_name}:${c.body.field_schema}`).sort();
    assert.deepStrictEqual(indexed, ['channelId:keyword', 'createdAt:datetime', 'guildId:keyword']);
    const search = calls.find((c) => c.url.endsWith('/points/search'));
    assert.match(search.url, /collections\/discord_messages_bge\//);
    assert.deepStrictEqual(search.body.filter.must.map((m) => m.key), ['guildId', 'channelId']);
});
