const test = require('node:test');
const assert = require('node:assert');
const { pickImages, loadImages, readMention, MAX_IMAGES } = require('../src/features/ai-chat/images');

const att = (name, contentType, size = 1000) => ({ name, contentType, size, url: `https://cdn.test/${name}` });
const msg = (...a) => ({ attachments: new Map(a.map((x) => [x.name, x])) });

// ---- Stub trước khi nạp ai-chat ----
const chatFlow = require('../src/features/ai-chat/chatFlow');
const sessions = require('../src/services/aiSessionService');
const turns = [];
chatFlow.runTurn = async (args) => { turns.push(args); };
let known = null;
sessions.findByMessageId = async () => known;
sessions.getSession = async () => null;
const feature = require('../src/features/ai-chat');
const onMention = feature.events.find((e) => e.mentionTrigger);

test('pickImages: chỉ lấy ảnh, bỏ file quá lớn, tối đa 10', () => {
    const many = Array.from({ length: 12 }, (_, i) => att(`m${i}.png`, 'image/png'));
    const r = pickImages(msg(att('a.png', 'image/png'), att('b.pdf', 'application/pdf'), att('big.png', 'image/png', 20e6)), msg(...many));
    assert.strictEqual(MAX_IMAGES, 10);
    assert.strictEqual(r.length, 10);
    assert.deepStrictEqual(r.slice(0, 2).map((x) => x.name), ['a.png', 'm0.png']);
});

test('pickImages: tổng dung lượng không quá 20MB', () => {
    const r = pickImages(msg(...Array.from({ length: 6 }, (_, i) => att(`h${i}.png`, 'image/png', 6e6))));
    assert.strictEqual(r.length, 3, '3 x 6MB = 18MB, ảnh thứ 4 vượt 20MB');
});

test('loadImages: chỉ đăng lại số ảnh vừa giới hạn tải lên, nhưng AI vẫn đọc đủ', async () => {
    const original = global.fetch;
    global.fetch = async () => new Response(Buffer.alloc(4 * 1024 * 1024), { status: 200 });
    try {
        const r = await loadImages([att('1.png', 'image/png'), att('2.png', 'image/png'), att('3.png', 'image/png')]);
        assert.deepStrictEqual(r.map((x) => x.show), [true, true, false]);
        assert.ok(r.every((x) => x.dataUrl));
    } finally { global.fetch = original; }
});

test('loadImages: tải về thành data URL + file để đính kèm lại', async () => {
    const original = global.fetch;
    global.fetch = async () => new Response(Buffer.from('PNG'), { status: 200 });
    try {
        const [img] = await loadImages([att('a b.png', 'image/png')]);
        assert.strictEqual(img.dataUrl, `data:image/png;base64,${Buffer.from('PNG').toString('base64')}`);
        assert.strictEqual(img.fileName, 'anh1.png');
        assert.ok(Buffer.isBuffer(img.buffer));
    } finally { global.fetch = original; }
});

test('readMention: nhận tag bot hoặc tag role của bot, bỏ tag khỏi lời dặn', () => {
    assert.deepStrictEqual(readMention('<@111> giải thích ngắn', '111', '222'), { mentioned: true, text: 'giải thích ngắn' });
    assert.deepStrictEqual(readMention('<@&222>', '111', '222'), { mentioned: true, text: '' });
    assert.deepStrictEqual(readMention('chào <@999>', '111', '222'), { mentioned: false, text: 'chào <@999>' });
});

function fakeReply({ content, refContent = 'Phái nào đánh trụ tốt?', refAtts = [] }) {
    const replies = [];
    const ref = {
        id: 'r1', content: refContent, attachments: msg(...refAtts).attachments, author: { id: '5', username: 'ban', bot: false },
        member: { displayName: 'Bạn Hỏi' }, mentions: { users: new Map() },
        reply: async (p) => { replies.push(['ref', p]); return { id: 'ans', edit: async () => {} }; },
    };
    const message = {
        guild: { id: 'g', members: { me: { roles: { botRole: { id: '222' } } } } }, guildId: 'g', channelId: 'c',
        client: { user: { id: '111' } },
        author: { id: '7', username: 'toi', bot: false, displayAvatarURL: () => 'u' }, member: { displayName: 'Tôi' },
        content, reference: { messageId: 'r1' }, attachments: new Map(), mentions: { users: new Map() },
        channel: { messages: { fetch: async () => ref }, sendTyping: async () => {} },
        reply: async (p) => { replies.push(['me', p]); },
    };
    return { message, ref, replies };
}

test('reply + tag bot: hỏi giúp và trả lời ngay dưới tin của người được hỏi', async () => {
    turns.length = 0; known = null;
    const { message, replies } = fakeReply({ content: '<@111> trả lời ngắn thôi' });
    await onMention.execute(message);
    assert.strictEqual(turns.length, 1);
    assert.strictEqual(turns[0].bot, 'hiengia');
    assert.match(turns[0].question, /Phái nào đánh trụ tốt\?/);
    assert.match(turns[0].question, /trả lời ngắn thôi/);
    await turns[0].send({ embeds: [] });
    assert.strictEqual(replies[0][0], 'ref');
});

test('reply không tag bot, hoặc reply vào câu trả lời của AI: không xử lý ở đây', async () => {
    turns.length = 0; known = null;
    await onMention.execute(fakeReply({ content: 'đúng rồi' }).message);
    known = { bot: 'hiengia', userId: '7' };
    await onMention.execute(fakeReply({ content: '<@111> thêm đi' }).message);
    assert.strictEqual(turns.length, 0);
});

test('tin được reply không có chữ lẫn ảnh: báo lại, không gọi AI', async () => {
    turns.length = 0; known = null;
    const { message, replies } = fakeReply({ content: '<@111>', refContent: '' });
    await onMention.execute(message);
    assert.strictEqual(turns.length, 0);
    assert.strictEqual(replies[0][0], 'me');
});

test('DeepSeek nhận ảnh trong nội dung người dùng', async () => {
    const { callMultiProviderAI, _cooldowns } = require('../src/services/aiProviders');
    _cooldowns.clear();
    const original = global.fetch;
    const env = process.env.DEEPSEEK_API_KEY;
    process.env.DEEPSEEK_API_KEY = 'd';
    let body;
    global.fetch = async (url, opts) => { body = JSON.parse(opts.body); return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 }); };
    try {
        await callMultiProviderAI({ userPrompt: 'ảnh gì', images: ['data:image/png;base64,AA'] });
        assert.deepStrictEqual(body.messages.at(-1).content, [
            { type: 'text', text: 'ảnh gì' },
            { type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } },
        ]);
    } finally { global.fetch = original; process.env.DEEPSEEK_API_KEY = env; _cooldowns.clear(); }
});

test('thẻ trả lời hiện ảnh được hỏi', () => {
    const card = chatFlow.buildAnswerCard({ bot: 'hiengia', asker: { name: 'A' }, question: 'q', body: 'b', turn: 1, imageNames: ['anh1.png', 'anh2.png'] });
    const gallery = card.components[0].toJSON().components.find((c) => c.type === 12);
    assert.deepStrictEqual(gallery.items.map((i) => i.media.url), ['attachment://anh1.png', 'attachment://anh2.png']);
});

// Chuỗi: A đăng ảnh -> B reply ảnh đó -> mình reply tin của B + tag bot
function fakeChain({ parentContent = 'build này ổn không', parentAtts = [att('goc.png', 'image/png')], refContent = 'theo mình là chưa', parentGone = false } = {}) {
    const f = fakeReply({ content: '<@111>', refContent });
    const parent = {
        id: 'p1', content: parentContent, attachments: msg(...parentAtts).attachments,
        author: { id: '9', username: 'a', bot: false }, member: { displayName: 'Người Đăng Ảnh' }, mentions: { users: new Map() },
    };
    f.ref.reference = { messageId: 'p1' };
    f.ref.channel = f.message.channel;
    f.message.channel.messages.fetch = async (id) => {
        if (id === 'p1') { if (parentGone) throw new Error('Unknown Message'); return parent; }
        return f.ref;
    };
    return f;
}

async function withImageFetch(fn) {
    const original = global.fetch;
    global.fetch = async () => new Response(Buffer.from('PNG'), { status: 200 });
    try { await fn(); } finally { global.fetch = original; }
}

test('đọc cả ảnh của tin mà tin được reply đang trả lời', () => withImageFetch(async () => {
    turns.length = 0; known = null;
    await onMention.execute(fakeChain().message);
    assert.strictEqual(turns[0].images.length, 1);
    assert.match(turns[0].question, /theo mình là chưa/);
    assert.match(turns[0].question, /Người Đăng Ảnh/);
    assert.match(turns[0].question, /build này ổn không/);
}));

test('tin được reply chỉ có chữ ngắn, tin gốc chỉ có ảnh: vẫn hỏi được', () => withImageFetch(async () => {
    turns.length = 0; known = null;
    await onMention.execute(fakeChain({ refContent: '', parentContent: '' }).message);
    assert.strictEqual(turns.length, 1);
    assert.strictEqual(turns[0].images.length, 1);
}));

test('tin gốc đã bị xoá: vẫn trả lời dựa trên tin được reply', () => withImageFetch(async () => {
    turns.length = 0; known = null;
    await onMention.execute(fakeChain({ parentGone: true }).message);
    assert.strictEqual(turns.length, 1);
    assert.strictEqual(turns[0].images.length, 0);
}));
