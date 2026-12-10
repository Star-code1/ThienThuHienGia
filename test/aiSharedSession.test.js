const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

// Giả lập lưu phiên (không cần MongoDB)
const store = new Map();
const appended = [];
const mock = (rel, exports) => {
    const p = path.join(__dirname, rel);
    require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports };
};
mock('../src/services/aiSessionService.js', {
    getSession: async (key) => store.get(JSON.stringify(key)) || null,
    appendTurn: async (key, turn) => { appended.push({ key, ...turn }); return 1; },
});
const sageCalls = [];
mock('../src/services/aiService.js', {
    generateSageResponseWithContext: async (args) => { sageCalls.push(args); return { answer: 'Đáp.', sources: [] }; },
    formatSessionHistory: require('../src/services/aiService').formatSessionHistory,
});

const { formatSessionHistory } = require('../src/services/aiService');
const { runTurn } = require('../src/features/ai-chat/chatFlow');
const { cardText } = require('../src/shared/ui/card');

const key = { guildId: 'g', channelId: 'c', userId: 'owner', bot: 'hiengia' };
const run = async (asker, session) => {
    store.set(JSON.stringify(key), session);
    const edits = [];
    await runTurn({
        bot: 'hiengia', key, question: 'câu mới', asker,
        send: async () => ({ id: 'm1' }), edit: async (p) => { edits.push(p); },
    });
    return edits.at(-1);
};

test('formatSessionHistory: mỗi câu hỏi mang tên người đã hỏi', () => {
    const text = formatSessionHistory([
        { role: 'user', content: 'a', name: 'An' }, { role: 'assistant', content: 'đáp a' },
        { role: 'user', content: 'b', name: 'Bình' }, { role: 'user', content: 'cũ, không có tên' },
    ], 'Chi');
    assert.strictEqual(text, '[An]: a\n[Hiền Giả]: đáp a\n[Bình]: b\n[Chi]: cũ, không có tên');
});

test('nhiều người trong phiên: thẻ hiện số người, lưu tên + id người hỏi', async () => {
    appended.length = 0; sageCalls.length = 0;
    const card = await run({ id: 'u2', name: 'Bình' }, { turns: 1, participants: ['owner'], messages: [{ role: 'user', content: 'x', name: 'Chủ' }, { role: 'assistant', content: 'y' }] });
    assert.match(cardText(card), /lượt 2 · 2 người/);
    assert.strictEqual(appended[0].askerId, 'u2');
    assert.strictEqual(appended[0].askerName, 'Bình');
    assert.strictEqual(sageCalls[0].history[0].name, 'Chủ', 'Hiền Giả nhận được tên người hỏi trong lịch sử');
});

test('phiên một người: không hiện số người', async () => {
    const card = await run({ id: 'owner', name: 'Chủ' }, { turns: 1, participants: ['owner'], messages: [] });
    assert.doesNotMatch(cardText(card), /người/);
    assert.match(cardText(card), /lượt 2/);
});

test('phiên cũ chưa có participants: coi như chỉ có người hỏi', async () => {
    const card = await run({ id: 'owner', name: 'Chủ' }, { turns: 3, messages: [] });
    assert.doesNotMatch(cardText(card), /người/);
});

test('Tiểu Hàn: lịch sử nhiều người gắn tên vào nội dung, không gửi trường name ra API ngoài', async () => {
    const orig = global.fetch;
    let body;
    global.fetch = async (url, opts) => {
        body = JSON.parse(opts.body);
        const enc = new TextEncoder();
        const raw = `data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'ok' } })}\ndata: {"type":"message_stop"}\n`;
        return { ok: true, status: 200, headers: new Map(), body: (async function* () { yield enc.encode(raw); })() };
    };
    try {
        const tkey = { ...key, bot: 'tieuhan' };
        store.set(JSON.stringify(tkey), { turns: 1, participants: ['owner'], messages: [{ role: 'user', content: 'build?', name: 'Chủ' }, { role: 'assistant', content: '3 Kim' }] });
        await runTurn({ bot: 'tieuhan', key: tkey, question: 'còn trang bị?', asker: { id: 'u2', name: 'Bình' }, send: async () => ({ id: 'm' }), edit: async () => {} });
    } finally { global.fetch = orig; }
    assert.deepStrictEqual(body.messages, [
        { role: 'user', content: '[Chủ]: build?' },
        { role: 'assistant', content: '3 Kim' },
        { role: 'user', content: '[Bình]: còn trang bị?' },
    ]);
});
