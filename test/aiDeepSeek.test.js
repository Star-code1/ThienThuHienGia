const test = require('node:test');
const assert = require('node:assert');
const { callMultiProviderAI, _cooldowns } = require('../src/services/aiProviders');

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const ok = (text) => json(200, { choices: [{ message: { content: text } }] });
const hang = (signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

function setup(handler, env = { DEEPSEEK_API_KEY: 'd' }) {
    _cooldowns.clear();
    const calls = [];
    const originalFetch = global.fetch;
    const originalEnv = { ...process.env };
    delete process.env.DEEPSEEK_API_KEY;
    // key của nhà cung cấp khác vẫn có trong env nhưng không được dùng
    Object.assign(process.env, { GEMINI_API_KEY: 'g', OPENROUTER_API_KEY: 'o', CEREBRAS_API_KEY: 'c', CLOUDFLARE_API_TOKEN: 'cf' }, env);
    global.fetch = async (url, opts) => {
        const body = JSON.parse(opts.body);
        calls.push({ url, model: body.model, body, headers: opts.headers });
        return handler(body.model, opts, body);
    };
    const restore = () => { global.fetch = originalFetch; process.env = originalEnv; _cooldowns.clear(); };
    return { calls, restore };
}

test('chỉ gọi DeepSeek flash, tắt thinking', async () => {
    const { calls, restore } = setup(() => ok('chào'));
    try {
        assert.strictEqual(await callMultiProviderAI({ userPrompt: 'hi', maxTokens: 300 }), 'chào');
        assert.strictEqual(calls.length, 1);
        assert.strictEqual(calls[0].url, 'https://api.deepseek.com/chat/completions');
        assert.strictEqual(calls[0].model, 'deepseek-flash');
        assert.strictEqual(calls[0].headers.Authorization, 'Bearer d');
        assert.deepStrictEqual(calls[0].body.thinking, { type: 'disabled' });
        assert.strictEqual(calls[0].body.max_tokens, 300);
    } finally { restore(); }
});

test('flash 503 -> chuyển sang v4-pro, flash chỉ nghỉ ngắn', async () => {
    const { calls, restore } = setup((model) => (model === 'deepseek-flash' ? json(503, { error: 'busy' }) : ok('pro ok')));
    try {
        assert.strictEqual(await callMultiProviderAI({ userPrompt: 'hi' }), 'pro ok');
        assert.deepStrictEqual(calls.map((c) => c.model), ['deepseek-flash', 'deepseek-v4-pro']);
        const cd = _cooldowns.get('deepseek::deepseek-flash');
        assert.ok(cd && cd.until - Date.now() <= 30 * 1000);
    } finally { restore(); }
});

test('402 hết tiền -> không thử model khác', async () => {
    const { calls, restore } = setup(() => json(402, { error: 'Insufficient Balance' }));
    try {
        await assert.rejects(callMultiProviderAI({ userPrompt: 'hi' }));
        assert.strictEqual(calls.length, 1);
        assert.ok(_cooldowns.has('deepseek'));
    } finally { restore(); }
});

test('jsonMode: bật response_format và bảo đảm prompt có chữ JSON', async () => {
    const { calls, restore } = setup(() => ok('{"a":1}'));
    try {
        await callMultiProviderAI({ systemPrompt: 'Chấm đúng sai.', userPrompt: '2+2=4', jsonMode: true });
        assert.deepStrictEqual(calls[0].body.response_format, { type: 'json_object' });
        assert.match(calls[0].body.messages.map((m) => m.content).join(' '), /json/i);
    } finally { restore(); }
});

test('flash treo -> gọi song song v4-pro và lấy kết quả nhanh', async () => {
    const { calls, restore } = setup((model, opts) => (model === 'deepseek-flash' ? hang(opts.signal) : ok('nhanh')));
    try {
        assert.strictEqual(await callMultiProviderAI({ userPrompt: 'hi', hedgeDelayMs: 100 }), 'nhanh');
        assert.deepStrictEqual(calls.map((c) => c.model), ['deepseek-flash', 'deepseek-v4-pro']);
    } finally { restore(); }
});

test('thiếu DEEPSEEK_API_KEY -> báo lỗi, không gọi nhà cung cấp khác', async () => {
    const { calls, restore } = setup(() => ok('x'), {});
    try {
        await assert.rejects(callMultiProviderAI({ userPrompt: 'hi' }));
        assert.strictEqual(calls.length, 0);
    } finally { restore(); }
});
