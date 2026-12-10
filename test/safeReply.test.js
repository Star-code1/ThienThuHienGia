const test = require('node:test');
const assert = require('node:assert');
const { wrapInteraction } = require('../src/core/safeReply');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Giả lập interaction của discord.js: cờ deferred/replied và lỗi khi gọi sai thứ tự
function fake({ component = false, editFails = false } = {}) {
    const log = [];
    const mkMessage = () => ({
        id: 'm1',
        edit: async (p) => { if (editFails) throw new Error('Missing Access'); log.push(['message.edit', p]); return 'edited'; },
    });
    const ack = (name, set) => async function (opts) {
        if (this.deferred || this.replied) throw new Error('already acknowledged');
        log.push([name, opts]);
        this[set] = true;
        return opts?.withResponse ? { resource: { message: mkMessage() } } : undefined;
    };
    const needAck = (name) => async function (opts) {
        if (!this.deferred && !this.replied) throw new Error('not acknowledged');
        log.push([name, opts]);
        return name;
    };
    const i = {
        deferred: false,
        replied: false,
        message: component ? mkMessage() : null,
        reply: ack('reply', 'replied'),
        deferReply: ack('deferReply', 'deferred'),
        update: ack('update', 'replied'),
        deferUpdate: ack('deferUpdate', 'deferred'),
        editReply: needAck('editReply'),
        followUp: needAck('followUp'),
        fetchReply: needAck('fetchReply'),
    };
    return { i, log, names: () => log.map((l) => l[0]) };
}

test('riêng tư + xong nhanh: gửi thẳng bằng reply, không đụng webhook', async () => {
    const { i, log, names } = fake();
    wrapInteraction(i, { delayMs: 50 });
    await i.deferReply({ flags: 64 });
    assert.strictEqual(i.deferred, true, 'code cũ vẫn thấy đã defer');
    await i.editReply('xong');
    assert.deepStrictEqual(names(), ['reply']);
    assert.strictEqual(log[0][1].content, 'xong');
    assert.strictEqual(log[0][1].flags, 64);
});

test('công khai + chậm: tin tạm rồi sửa bằng đường tin nhắn thường', async () => {
    const { i, log, names } = fake();
    wrapInteraction(i, { delayMs: 10 });
    await i.deferReply();
    await wait(40);
    await i.editReply({ embeds: ['E'] });
    assert.deepStrictEqual(names(), ['reply', 'message.edit']);
    assert.match(log[0][1].content, /Đang xử lý/);
    assert.deepStrictEqual(log[1][1], { content: '', embeds: ['E'] });
});

test('riêng tư + chậm: defer thật rồi editReply', async () => {
    const { i, names } = fake();
    wrapInteraction(i, { delayMs: 10 });
    await i.deferReply({ ephemeral: true });
    await wait(40);
    await i.editReply('x');
    assert.deepStrictEqual(names(), ['deferReply', 'editReply']);
});

test('nút bấm xong nhanh: dùng update', async () => {
    const { i, names } = fake({ component: true });
    wrapInteraction(i, { delayMs: 50 });
    await i.deferUpdate();
    await i.editReply({ content: 'bàn mới' });
    assert.deepStrictEqual(names(), ['update']);
});

test('nút bấm chậm: deferUpdate rồi sửa tin của nút', async () => {
    const { i, names } = fake({ component: true });
    wrapInteraction(i, { delayMs: 10 });
    await i.deferUpdate();
    await wait(40);
    await i.editReply({ content: 'bàn mới' });
    assert.deepStrictEqual(names(), ['deferUpdate', 'message.edit']);
});

test('flush: không có editReply thì vẫn xác nhận với Discord', async () => {
    const { i, names } = fake({ component: true });
    const { flush } = wrapInteraction(i, { delayMs: 1000 });
    await i.deferUpdate();
    await flush();
    assert.deepStrictEqual(names(), ['deferUpdate']);
});

test('followUp khi còn đang chờ: xác nhận trước', async () => {
    const { i, names } = fake({ component: true });
    wrapInteraction(i, { delayMs: 1000 });
    await i.deferUpdate();
    await i.followUp({ content: 'lỗi', flags: 64 });
    assert.deepStrictEqual(names(), ['deferUpdate', 'followUp']);
});

test('sau reply công khai, fetchReply và editReply dùng tin đã có', async () => {
    const { i, names } = fake();
    wrapInteraction(i, { delayMs: 50 });
    await i.reply({ content: 'bàn' });
    assert.strictEqual((await i.fetchReply()).id, 'm1');
    await i.editReply({ content: 'cập nhật' });
    assert.deepStrictEqual(names(), ['reply', 'message.edit']);
});

test('không sửa được tin nhắn (thiếu quyền kênh) thì quay về editReply', async () => {
    const { i, names } = fake({ editFails: true });
    wrapInteraction(i, { delayMs: 50 });
    await i.reply('bàn');
    await i.editReply('cập nhật');
    assert.deepStrictEqual(names(), ['reply', 'editReply']);
});
