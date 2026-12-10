const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const mock = (rel, exports) => {
    const p = path.join(__dirname, rel);
    require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports };
};
const resets = [];
let found = null;
mock('../src/services/aiSessionService.js', {
    getSession: async () => null,
    findByMessageId: async () => found,
    resetSession: async (key) => { resets.push(key); },
    seedAssistantMessage: async () => { throw new Error('không còn seed phiên riêng'); },
});
const turns = [];
const chatFlow = require('../src/features/ai-chat/chatFlow');
chatFlow.runTurn = async (args) => { turns.push(args); };
const feature = require('../src/features/ai-chat');
const handle = feature.interactions.ai;
const onReply = feature.events.find((e) => !e.mentionTrigger);

const user = (id, name) => ({ id, username: name, displayAvatarURL: () => `https://x/${id}.png` });

test('Hỏi tiếp: người khác cũng mở được form, gắn vào phiên của chủ', async () => {
    let modal = null;
    await handle({ customId: 'ai:more:hiengia:owner', user: user('u2', 'Bình'), showModal: async (m) => { modal = m; }, reply: async () => { throw new Error('không được từ chối'); } });
    assert.strictEqual(modal.toJSON().custom_id, 'ai:ask:hiengia:owner');
});

test('Gửi form: câu hỏi vào phiên của chủ, người hỏi là người gửi form', async () => {
    turns.length = 0;
    const interaction = {
        customId: 'ai:ask:hiengia:owner', isModalSubmit: () => true,
        fields: { getTextInputValue: () => 'hỏi thêm nè' },
        user: user('u2', 'Bình'), member: { displayName: 'Bình' }, guildId: 'g', channelId: 'c',
        deferred: false, replied: false, deferReply: async () => {}, editReply: async () => {},
    };
    await handle(interaction);
    assert.deepStrictEqual(turns[0].key, { guildId: 'g', channelId: 'c', userId: 'owner', bot: 'hiengia' });
    assert.deepStrictEqual([turns[0].asker.id, turns[0].asker.name], ['u2', 'Bình']);
    assert.strictEqual(turns[0].question, 'hỏi thêm nè');
});

test('Phiên mới: vẫn chỉ chủ phiên được xóa', async () => {
    resets.length = 0;
    let said = '';
    await handle({ customId: 'ai:reset:hiengia:owner', user: user('u2', 'Bình'), guildId: 'g', channelId: 'c', reply: async (p) => { said = p.content; } });
    assert.strictEqual(resets.length, 0);
    assert.match(said, /Chỉ người hỏi/);
    await handle({ customId: 'ai:reset:hiengia:owner', user: user('owner', 'Chủ'), guildId: 'g', channelId: 'c', reply: async () => {} });
    assert.strictEqual(resets.length, 1);
});

test('Reply vào câu trả lời của người khác: nối vào phiên của người đó, không tạo phiên riêng', async () => {
    turns.length = 0;
    found = { bot: 'hiengia', userId: 'owner', guildId: 'g', channelId: 'c' };
    const sent = [];
    await onReply.execute({
        guild: { id: 'g', members: { me: { roles: {} } } }, guildId: 'g', channelId: 'c', client: { user: { id: '111' } },
        author: { id: 'u2', username: 'Bình', bot: false, displayAvatarURL: () => 'u' }, member: { displayName: 'Bình' },
        content: 'thế còn phái khác?', reference: { messageId: 'ans1' }, attachments: new Map(), mentions: { users: new Map() },
        channel: { sendTyping: async () => {}, messages: { fetch: async () => { throw new Error('không cần tải lại tin cũ'); } } },
        reply: async (p) => { sent.push(p); return { edit: async () => {} }; },
    });
    assert.deepStrictEqual(turns[0].key, { guildId: 'g', channelId: 'c', userId: 'owner', bot: 'hiengia' });
    assert.strictEqual(turns[0].asker.id, 'u2');
});
