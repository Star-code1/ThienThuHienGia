const test = require('node:test');
const assert = require('node:assert');
const Ticket = require('../src/features/acc-ticket/models/Ticket');
const feature = require('../src/features/acc-ticket');
const { buildTicketCard, buildListCard, listLine } = require('../src/features/acc-ticket/ticketCard');
const [taoticket, xemticket] = feature.commands;
const { handleTicketButton, createTicket } = feature._internals;

// ---- Kho ticket giả trong bộ nhớ (thay các hàm của model Mongo) ----
let store = [];
let seq = 0;
const matches = (t, f) => Object.entries(f).every(([k, v]) => (k === '_id' ? String(t._id) === String(v) : v && typeof v === 'object' && v.$in ? v.$in.includes(t[k]) : t[k] === v));
const chain = (rows) => ({ sort(s) { const [[k, d]] = Object.entries(s); rows = [...rows].sort((a, b) => (a[k] - b[k]) * d); return this; }, limit(n) { rows = rows.slice(0, n); return this; }, select() { return this; }, lean: async () => rows });
Ticket.create = async (d) => {
    if (store.some((t) => t.guildId === d.guildId && t.number === d.number)) throw Object.assign(new Error('dup'), { code: 11000 });
    const t = { _id: `id${++seq}`, status: 'open', claimerId: null, claimedAt: null, ghichu: '', ...d };
    store.push(t); return t;
};
Ticket.findOne = (f) => { const rows = store.filter((t) => matches(t, f)); const c = chain(rows); return { sort: (s) => { c.sort(s); return { select: () => ({ lean: async () => (await c.lean())[0] || null }) }; } }; };
Ticket.find = (f) => chain(store.filter((t) => matches(t, f)));
Ticket.findById = (id) => ({ lean: async () => store.find((t) => t._id === id) || null });
Ticket.updateOne = async (f, u) => { Object.assign(store.find((t) => matches(t, f)) || {}, u.$set); };
Ticket.findOneAndUpdate = (f, u) => ({ lean: async () => { const t = store.find((x) => matches(x, f)); if (t) Object.assign(t, u.$set); return t ? { ...t } : null; } });

const opts = (m) => ({ getString: (k) => m[k] ?? null, getUser: (k) => m[k] ?? null });
const textOf = (payload) => JSON.stringify(payload.components?.[0]?.toJSON?.() ?? payload);

test('lệnh /taoticket và /xemticket đăng ký đúng tuỳ chọn', () => {
    const t = taoticket.data.toJSON();
    assert.deepStrictEqual(t.options.map((o) => [o.name, !!o.required]), [['phai', true], ['huong', true], ['huong2', false], ['huong3', false], ['ghichu', false]]);
    assert.strictEqual(t.options[0].choices.length, 8, '8 phái');
    assert.deepStrictEqual(t.options[1].choices.map((c) => c.value), ['PVE', 'PVP', 'PUSH TRỤ']);
    assert.deepStrictEqual(xemticket.data.toJSON().options.map((o) => o.name), ['trangthai', 'nguoinhan', 'phai', 'huong']);
    assert.strictEqual(typeof feature.interactions.accticket, 'function');
});

test('createTicket: số thứ tự tăng dần theo server', async () => {
    store = [];
    const a = await createTicket({ guildId: 'g1', creatorId: 'u', phai: 'huyenCo', loai: 'PVE' });
    const b = await createTicket({ guildId: 'g1', creatorId: 'u', phai: 'huyenCo', loai: 'PVP' });
    const c = await createTicket({ guildId: 'g2', creatorId: 'u', phai: 'huyenCo', loai: 'PVP' });
    assert.deepStrictEqual([a.number, b.number, c.number], [1, 2, 1]);
});

test('thẻ ticket ghi rõ phái, hướng, ghi chú do người tạo nhập (không có dòng cố định)', () => {
    const t = { _id: 'x', number: 7, guildId: 'g', creatorId: 'u1', creatorName: 'An', phai: 'cuuLinh', loai: 'PUSH TRỤ', ghichu: 'Không động tới tài nguyên nào', status: 'open' };
    const s = textOf(buildTicketCard(t));
    for (const part of ['#7', 'Cửu Linh', 'PUSH TRỤ', 'Không động tới tài nguyên nào', 'Chưa có người nhận khám', 'accticket:claim:x']) assert.ok(s.includes(part), part);
    assert.ok(!textOf(buildTicketCard({ ...t, ghichu: '' })).includes('tài nguyên'), 'ghi chú trống thì không tự thêm quy tắc');
});

function interactionFor(customId, userId, { admin = false } = {}) {
    const calls = [];
    return { calls, customId, user: { id: userId }, member: { displayName: 'N' }, client: {}, memberPermissions: { has: () => admin },
        reply: async (m) => calls.push(['reply', m]), update: async (m) => calls.push(['update', m]), followUp: async (m) => calls.push(['followUp', m]) };
}

test('nút Nhận khám: người đầu nhận được, người sau bị báo đã có người nhận', async () => {
    store = [];
    const t = await createTicket({ guildId: 'g', creatorId: 'owner', phai: 'toVan', loai: 'PVP' });
    const first = interactionFor(`accticket:claim:${t._id}`, 'u1');
    await handleTicketButton(first);
    assert.strictEqual(store[0].status, 'claimed');
    assert.strictEqual(store[0].claimerId, 'u1');
    assert.ok(textOf(first.calls[0][1]).includes('<@u1>'));

    const second = interactionFor(`accticket:claim:${t._id}`, 'u2');
    await handleTicketButton(second);
    assert.strictEqual(store[0].claimerId, 'u1', 'không bị nhận đè');
    assert.strictEqual(second.calls[1][0], 'followUp');
});

test('Bỏ nhận / Khám xong / Hủy: kiểm tra quyền', async () => {
    store = [];
    const t = await createTicket({ guildId: 'g', creatorId: 'owner', phai: 'toVan', loai: 'PVE' });
    await handleTicketButton(interactionFor(`accticket:claim:${t._id}`, 'u1'));

    const stranger = interactionFor(`accticket:release:${t._id}`, 'u9');
    await handleTicketButton(stranger);
    assert.strictEqual(stranger.calls[0][0], 'reply');
    assert.strictEqual(store[0].status, 'claimed');

    await handleTicketButton(interactionFor(`accticket:release:${t._id}`, 'u1'));
    assert.deepStrictEqual([store[0].status, store[0].claimerId], ['open', null]);

    await handleTicketButton(interactionFor(`accticket:claim:${t._id}`, 'u1'));
    await handleTicketButton(interactionFor(`accticket:done:${t._id}`, 'u1'));
    assert.strictEqual(store[0].status, 'done');
    assert.strictEqual(buildTicketCard({ ...store[0], number: 1 }).components[0].toJSON().components.some((c) => c.type === 1), false, 'xong thì không còn nút');

    const t2 = await createTicket({ guildId: 'g', creatorId: 'owner', phai: 'toVan', loai: 'PVE' });
    const denied = interactionFor(`accticket:cancel:${t2._id}`, 'u9');
    await handleTicketButton(denied);
    assert.strictEqual(denied.calls[0][0], 'reply');
    await handleTicketButton(interactionFor(`accticket:cancel:${t2._id}`, 'owner'));
    assert.strictEqual(store[1].status, 'cancelled');
});

test('/xemticket: chia nhóm chưa nhận / đang khám, lọc theo người nhận và trạng thái', async () => {
    store = [];
    const a = await createTicket({ guildId: 'g', creatorId: 'c1', phai: 'huyenCo', loai: 'PVE', ghichu: 'cần xem kỹ' });
    const b = await createTicket({ guildId: 'g', creatorId: 'c2', phai: 'huyetHa', loai: 'PVP' });
    await createTicket({ guildId: 'g', creatorId: 'c3', phai: 'thietY', loai: 'PUSH TRỤ' });
    await handleTicketButton(interactionFor(`accticket:claim:${b._id}`, 'khamA'));
    Object.assign(store[0], { channelId: 'ch', messageId: 'm1' });

    const run = async (m) => { const out = []; await xemticket.execute({ guildId: 'g', client: {}, options: opts(m), reply: async (p) => out.push(p) }); return out[0]; };

    const all = await run({});
    const s = textOf(all);
    assert.ok(s.includes('CHƯA CÓ NGƯỜI NHẬN KHÁM (2)'));
    assert.ok(s.includes('ĐANG ĐƯỢC KHÁM (1)'));
    assert.ok(s.includes('<@khamA>'), 'ghi rõ ai nhận');
    assert.ok(s.includes('discord.com/channels/g/ch/m1'), 'có link tới ticket');
    assert.ok(s.includes('2 chưa có người nhận'));
    assert.strictEqual(all.flags & 64, 64, 'chỉ người gọi lệnh thấy');

    const unclaimed = textOf(await run({ trangthai: 'chuanhan' }));
    assert.ok(!unclaimed.includes('ĐANG ĐƯỢC KHÁM'));
    const byClaimer = textOf(await run({ nguoinhan: { id: 'khamA', username: 'khamA' } }));
    assert.ok(byClaimer.includes('<@khamA>') && !byClaimer.includes('<@c3>'));
    const empty = textOf(await run({ trangthai: 'xong' }));
    assert.ok(empty.includes('Không có ticket nào'));

    await handleTicketButton(interactionFor(`accticket:done:${b._id}`, 'khamA'));
    const withDone = textOf(await run({}));
    assert.ok(withDone.includes('ĐÃ KHÁM XONG (1)'), 'mặc định hiện cả ticket đã xong');
    assert.ok(withDone.includes('CHƯA CÓ NGƯỜI NHẬN KHÁM (2)'));
});

test('danh sách dài: chỉ hiện 20 ticket mỗi nhóm kèm số còn lại', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ _id: `i${i}`, number: i + 1, guildId: 'g', creatorId: 'c', phai: 'huyenCo', loai: 'PVE', status: 'open' }));
    const s = textOf(buildListCard(many));
    assert.ok(s.includes('và 5 ticket nữa'));
    assert.ok(listLine(many[0]).includes('#1'));
});

test('/taoticket: đăng thẻ vào kênh ticket (không phải kênh hiện tại), lưu messageId, trả link', async () => {
    store = [];
    const sent = []; const replies = []; const fetched = [];
    const interaction = {
        guildId: 'g', channelId: 'kenh-dang-go', user: { id: 'u1' }, member: { displayName: 'An' },
        options: opts({ phai: 'longNgam', huong: 'PVP', ghichu: 'acc mới' }),
        channel: { id: 'kenh-dang-go', send: async () => assert.fail('không được đăng vào kênh hiện tại') },
        client: { channels: { fetch: async (id) => { fetched.push(id); return { id, send: async (p) => { sent.push(p); return { id: 'msg1', channelId: id }; } }; } } },
        deferReply: async () => {}, editReply: async (m) => replies.push(m),
    };
    await taoticket.execute(interaction);
    assert.strictEqual(store[0].messageId, 'msg1');
    assert.strictEqual(store[0].creatorName, 'An');
    assert.ok(textOf(sent[0]).includes('Long Ngâm'));
    assert.deepStrictEqual(fetched, ['1489583790178172979']);
    assert.ok(replies[0].includes('discord.com/channels/g/1489583790178172979/msg1'));
});

test('/taoticket: chọn nhiều hướng, bỏ trùng, thẻ hiện đủ các hướng', async () => {
    store = [];
    const sent = [];
    const interaction = {
        guildId: 'g', user: { id: 'u1' }, member: { displayName: 'An' },
        options: opts({ phai: 'longNgam', huong: 'PVE', huong2: 'PVP', huong3: 'PVE' }),
        client: { channels: { fetch: async (id) => ({ id, send: async (p) => { sent.push(p); return { id: 'm', channelId: id }; } }) } },
        deferReply: async () => {}, editReply: async () => {},
    };
    await taoticket.execute(interaction);
    assert.deepStrictEqual(store[0].huongs, ['PVE', 'PVP']);
    assert.strictEqual(store[0].loai, 'PVE');
    assert.ok(textOf(sent[0]).includes('PVE + PVP'));
});

test('ticket cũ chỉ có loai vẫn hiện đúng hướng', () => {
    const t = { _id: 'x', number: 1, guildId: 'g', creatorId: 'u', phai: 'huyenCo', loai: 'PVP', status: 'open' };
    assert.ok(textOf(buildTicketCard(t)).includes('PVP'));
});
