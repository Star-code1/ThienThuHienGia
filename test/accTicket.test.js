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
    assert.deepStrictEqual(t.options.map((o) => [o.name, !!o.required]), [['phai', true], ['ghichu', false]]);
    assert.strictEqual(t.options[0].choices.length, 8, '8 phái');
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

test('Nhận khám: thẻ được đăng lại ở cuối kênh (mới nhất), xóa thẻ cũ, lưu messageId mới', async () => {
    store = [];
    const t = await createTicket({ guildId: 'g', creatorId: 'owner', phai: 'toVan', loai: 'PVP' });
    Object.assign(store[0], { channelId: 'ch', messageId: 'old' });
    const i = interactionFor(`accticket:claim:${t._id}`, 'u1');
    const sent = []; let deleted = false;
    Object.assign(i, {
        channel: { id: 'ch', send: async (p) => { sent.push(p); return { id: 'new', channelId: 'ch' }; } },
        message: { delete: async () => { deleted = true; } },
        deferUpdate: async () => i.calls.push(['deferUpdate']),
        editReply: async (m) => i.calls.push(['editReply', m]),
    });
    await handleTicketButton(i);
    assert.strictEqual(sent.length, 1);
    assert.ok(textOf(sent[0]).includes('<@u1>'), 'thẻ mới ghi người nhận');
    assert.ok(deleted, 'xóa thẻ cũ');
    assert.strictEqual(store[0].messageId, 'new');
    assert.deepStrictEqual(i.calls.map((c) => c[0]), ['deferUpdate']);

    // Không gửi được vào kênh: giữ thẻ cũ, sửa tại chỗ
    store[0] = { ...store[0], status: 'open', claimerId: null, messageId: 'old' };
    const j = interactionFor(`accticket:claim:${t._id}`, 'u2');
    let deleted2 = false;
    Object.assign(j, {
        channel: { id: 'ch', send: async () => { throw new Error('Missing Permissions'); } },
        message: { delete: async () => { deleted2 = true; } },
        deferUpdate: async () => j.calls.push(['deferUpdate']),
        editReply: async (m) => j.calls.push(['editReply', m]),
    });
    await handleTicketButton(j);
    assert.ok(!deleted2);
    assert.strictEqual(store[0].messageId, 'old');
    assert.ok(textOf(j.calls[1][1]).includes('<@u2>'));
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

async function runCreateFlow({ values, user = { id: 'u1' }, extra } = {}) {
    store = [];
    const sent = []; const fetched = []; const calls = [];
    const client = { channels: { fetch: async (id) => { fetched.push(id); return { id, send: async (p) => { sent.push(p); return { id: 'msg1', channelId: id }; } }; } } };
    const first = [];
    await taoticket.execute({
        guildId: 'g', channelId: 'kenh-dang-go', user, member: { displayName: 'An' }, client,
        options: opts({ phai: 'longNgam', ghichu: 'acc mới' }),
        channel: { send: async () => assert.fail('không được đăng vào kênh hiện tại') },
        reply: async (p) => first.push(p),
    });
    assert.strictEqual(first[0].flags & 64, 64, 'bảng chọn chỉ người gọi thấy');
    const menu = first[0].components[0].components[0].toJSON();
    const btn = first[0].components[1].components[0].toJSON();
    const id = menu.custom_id.split(':')[2];
    const ix = (customId, who = user, v) => ({
        customId, user: who, values: v, client,
        update: async (p) => calls.push(['update', p]), reply: async (p) => calls.push(['reply', p]),
        editReply: async (p) => calls.push(['edit', p]),
    });
    return { first, menu, btn, id, ix, sent, fetched, calls };
}

test('/taoticket: hiện menu chọn nhiều hướng, nút Gửi bị khóa tới khi chọn', async () => {
    const { menu, btn } = await runCreateFlow();
    assert.strictEqual(menu.min_values, 1);
    assert.strictEqual(menu.max_values, 3);
    assert.deepStrictEqual(menu.options.map((o) => o.value), ['PVE', 'PVP', 'PUSH TRỤ']);
    assert.strictEqual(btn.disabled, true);
});

test('/taoticket: chọn nhiều hướng rồi Gửi → đăng vào kênh ticket, lưu messageId, trả link', async () => {
    const f = await runCreateFlow();
    await handleTicketButton(f.ix(`accticket:pick:${f.id}`, undefined, ['PVP', 'PVE']));
    const panel = f.calls[0][1];
    assert.strictEqual(panel.components[1].components[0].toJSON().disabled, false, 'chọn xong thì mở nút Gửi');
    assert.ok(panel.content.includes('PVE + PVP'));

    await handleTicketButton(f.ix(`accticket:send:${f.id}`));
    assert.deepStrictEqual(store[0].huongs, ['PVE', 'PVP']);
    assert.strictEqual(store[0].loai, 'PVE');
    assert.strictEqual(store[0].messageId, 'msg1');
    assert.strictEqual(store[0].creatorName, 'An');
    assert.ok(textOf(f.sent[0]).includes('Long Ngâm') && textOf(f.sent[0]).includes('PVE + PVP'));
    assert.deepStrictEqual(f.fetched, ['1489583790178172979']);
    assert.ok(f.calls.at(-1)[1].content.includes('discord.com/channels/g/1489583790178172979/msg1'));

    await handleTicketButton(f.ix(`accticket:send:${f.id}`));
    assert.strictEqual(store.length, 1, 'bấm Gửi lần hai không tạo thêm ticket');
});

test('/taoticket: người khác không dùng được bảng chọn; phiên hết hạn thì báo gõ lại', async () => {
    const f = await runCreateFlow();
    await handleTicketButton(f.ix(`accticket:send:${f.id}`, { id: 'khac' }));
    assert.strictEqual(f.calls[0][0], 'reply');
    assert.strictEqual(store.length, 0);

    feature._internals.drafts.get(f.id).expires = 0;
    await handleTicketButton(f.ix(`accticket:pick:${f.id}`, undefined, ['PVE']));
    assert.ok(f.calls[1][1].content.includes('hết hạn'));
});

test('/xemticket: menu nhận khám — nhận được ticket chưa ai nhận, cập nhật thẻ gốc, người sau bị báo', async () => {
    store = [];
    const a = await createTicket({ guildId: 'g', creatorId: 'c1', phai: 'huyenCo', loai: 'PVE', huongs: ['PVE', 'PVP'] });
    await Ticket.updateOne({ _id: a._id }, { $set: { channelId: 'ch', messageId: 'm1' } });
    const out = []; await xemticket.execute({ guildId: 'g', client: {}, options: opts({}), reply: async (p) => out.push(p) });
    const menu = JSON.stringify(out[0].components[0].toJSON());
    assert.ok(menu.includes('accticket:take:list') && menu.includes('PVE + PVP'));

    const sent = []; const calls = []; let deleted = 0;
    const ix = (uid) => ({
        customId: 'accticket:take:list', values: [String(a._id)], user: { id: uid }, member: { displayName: uid },
        client: { channels: { fetch: async () => ({
            id: 'ch',
            send: async (p) => { sent.push(p); return { id: 'm2', channelId: 'ch' }; },
            messages: { fetch: async () => ({ delete: async () => { deleted++; }, edit: async () => {} }) },
        }) } },
        reply: async (p) => calls.push(p),
    });
    await handleTicketButton(ix('khamA'));
    assert.strictEqual(store[0].status, 'claimed');
    assert.strictEqual(store[0].claimerId, 'khamA');
    assert.ok(textOf(sent[0]).includes('<@khamA>'), 'thẻ được đăng lại ở cuối kênh');
    assert.strictEqual(deleted, 1, 'xóa thẻ cũ');
    assert.strictEqual(store[0].messageId, 'm2');
    assert.ok(calls[0].content.includes('#1') && calls[0].content.includes('/ch/m2'), 'link trỏ tới thẻ mới');

    await handleTicketButton(ix('khamB'));
    assert.strictEqual(store[0].claimerId, 'khamA', 'người sau không giành được');
    assert.ok(calls[1].content.includes('đã có người nhận'));
});

test('/xemticket: có mục riêng "bạn đang nhận" và "bạn đã gửi" cho người xem', () => {
    const ts = [
        { _id: 'a', number: 1, guildId: 'g', creatorId: 'me', phai: 'huyenCo', loai: 'PVE', status: 'open' },
        { _id: 'b', number: 2, guildId: 'g', creatorId: 'x', phai: 'huyenCo', loai: 'PVP', status: 'claimed', claimerId: 'me' },
        { _id: 'c', number: 3, guildId: 'g', creatorId: 'x', phai: 'huyenCo', loai: 'PVP', status: 'open' },
    ];
    const s = textOf(buildListCard(ts, { viewerId: 'me' }));
    assert.ok(s.includes('BẠN ĐANG NHẬN KHÁM (1)') && s.includes('BẠN ĐÃ GỬI (1)'));
    assert.ok(!textOf(buildListCard(ts, { viewerId: 'nguoila' })).includes('BẠN ĐANG'));
    assert.ok(!textOf(buildListCard(ts)).includes('BẠN ĐÃ GỬI'));
});

test('ticket cũ chỉ có loai vẫn hiện đúng hướng', () => {
    const t = { _id: 'x', number: 1, guildId: 'g', creatorId: 'u', phai: 'huyenCo', loai: 'PVP', status: 'open' };
    assert.ok(textOf(buildTicketCard(t)).includes('PVP'));
});
