const test = require('node:test');
const assert = require('node:assert');
const App = require('../src/features/gia-nhap/models/JoinApplication');
const feature = require('../src/features/gia-nhap');
const { handleJoinInteraction, buildReviewCard, REVIEW_CHANNEL_ID, MEMBER_ROLE_ID, REVIEWER_ROLE_IDS } = feature._internals;

// ---- Kho đơn giả trong bộ nhớ ----
let store = []; let seq = 0;
const matches = (t, f) => Object.entries(f).every(([k, v]) => (k === '_id' ? String(t._id) === String(v) : t[k] === v));
App.create = async (d) => { const t = { _id: `a${++seq}`, status: 'pending', reviewerId: null, reviewedAt: null, reason: '', intro: '', ...d }; store.push(t); return { ...t }; };
App.findOne = (f) => ({ lean: async () => store.find((t) => matches(t, f)) || null });
App.findById = (id) => ({ lean: async () => store.find((t) => t._id === id) || null });
App.updateOne = async (f, u) => { Object.assign(store.find((t) => matches(t, f)) || {}, u.$set); };
App.deleteOne = async (f) => { store = store.filter((t) => !matches(t, f)); };
App.findOneAndUpdate = (f, u) => ({ lean: async () => { const t = store.find((x) => matches(x, f)); if (t) Object.assign(t, u.$set); return t ? { ...t } : null; } });

const textOf = (p) => JSON.stringify(p.components?.[0]?.toJSON?.() ?? p);
const roles = (ids, names = []) => ({ cache: Object.assign(new Map([...ids.map((i) => [i, { id: i, name: '' }]), ...names.map((n, i) => [`n${i}`, { id: `n${i}`, name: n }])]), { some(fn) { return [...this.values()].some(fn); } }) });
const fields = (m) => ({ getTextInputValue: (k) => m[k] ?? '' });

function applicant(extra = {}) {
    const calls = [];
    return { calls, guildId: 'g', user: { id: 'u1', tag: 'u1#0' }, member: { displayName: 'An', roles: roles([], ['Huyền Cơ']) }, memberPermissions: { has: () => false },
        client: {}, reply: async (m) => calls.push(['reply', m]), editReply: async (m) => calls.push(['editReply', m]), deferReply: async () => {}, showModal: async (m) => calls.push(['showModal', m]), ...extra };
}

test('nộp đơn: bấm nút mở form; đã là Bang Chúng hoặc đang chờ thì chặn', async () => {
    store = [];
    const a = applicant({ customId: 'gianhap:apply' });
    await handleJoinInteraction(a);
    assert.strictEqual(a.calls[0][0], 'showModal');

    const member = applicant({ customId: 'gianhap:apply', member: { roles: roles([MEMBER_ROLE_ID]) } });
    await handleJoinInteraction(member);
    assert.match(member.calls[0][1].content, /đã là Bang Chúng/);

    store.push({ _id: 'p', guildId: 'g', userId: 'u1', status: 'pending' });
    const dup = applicant({ customId: 'gianhap:apply' });
    await handleJoinInteraction(dup);
    assert.match(dup.calls[0][1].content, /đang chờ/);
});

test('gửi form: lưu đơn, đăng thẻ vào kênh duyệt kèm phái và nút Duyệt/Từ chối', async () => {
    store = []; const sent = [];
    const fetched = [];
    const a = applicant({
        customId: 'gianhap:form', fields: fields({ ten: 'Tiểu An', phai: 'Huyền Cơ', gio: '20h-24h, nghe call được', gioithieu: 'Online tối' }),
        client: { channels: { fetch: async (id) => { fetched.push(id); return { id, send: async (p) => { sent.push(p); return { id: 'm1' }; } }; } } },
    });
    await handleJoinInteraction(a);
    assert.deepStrictEqual(fetched, [REVIEW_CHANNEL_ID]);
    assert.strictEqual(store[0].messageId, 'm1');
    const s = textOf(sent[0]);
    for (const part of ['Tiểu An', 'Phái chính', '20h-24h, nghe call được', 'Online tối', 'Huyền Cơ', 'gianhap:approve:a1', 'gianhap:reject:a1', 'Đang chờ duyệt']) assert.ok(s.includes(part), part);
    assert.match(a.calls.at(-1)[1], /Đã gửi đơn/);
});

test('gửi form: không đăng được vào kênh duyệt thì xóa đơn và báo lỗi', async () => {
    store = [];
    const a = applicant({ customId: 'gianhap:form', fields: fields({ ten: 'A', phai: 'Tố Vấn', gio: 'tối' }),
        client: { channels: { fetch: async () => ({ send: async () => { throw new Error('thiếu quyền'); } }) } } });
    await handleJoinInteraction(a);
    assert.strictEqual(store.length, 0);
    assert.match(a.calls.at(-1)[1], /Không gửi được/);
});

function reviewer(customId, { roleIds = [REVIEWER_ROLE_IDS[0]], admin = false, targetMember } = {}) {
    const calls = []; const added = []; const removed = []; const dms = [];
    const member = targetMember === null ? null : { user: { send: async (m) => dms.push(m), displayAvatarURL: () => 'https://cdn.test/a.png' }, roles: { cache: new Set(targetMember?.has || []), add: async (id) => added.push(id), remove: async (id) => removed.push(id) } };
    if (member) member.roles.cache.has = (id) => (targetMember?.has || []).includes(id);
    return { calls, added, removed, dms, customId, user: { id: 'rv', tag: 'rv#0' }, member: { roles: roles(roleIds) }, memberPermissions: { has: () => admin }, client: { users: { fetch: async () => ({ send: async (m) => dms.push(m) }) }, channels: { fetch: async () => null } },
        guild: { members: { fetch: async () => member } }, fields: fields({ lydo: 'Chưa đủ lực chiến' }),
        reply: async (m) => calls.push(['reply', m]), update: async (m) => calls.push(['update', m]), followUp: async (m) => calls.push(['followUp', m]), showModal: async (m) => calls.push(['showModal', m]), isFromMessage: () => true };
}

test('duyệt: chỉ ban quản trị; duyệt xong gán Bang Chúng, gỡ Du học sinh, nhắn riêng, thẻ đổi trạng thái', async () => {
    store = [{ _id: 'x1', guildId: 'g', userId: 'u1', userName: 'An', inGameName: 'A', mainClass: 'Tố Vấn', online: 'tối', status: 'pending', channelId: 'c', messageId: 'm' }];
    const stranger = reviewer('gianhap:approve:x1', { roleIds: ['khac'] });
    await handleJoinInteraction(stranger);
    assert.match(stranger.calls[0][1].content, /Chỉ ban quản trị/);
    assert.strictEqual(store[0].status, 'pending');

    const ok = reviewer('gianhap:approve:x1', { roleIds: [REVIEWER_ROLE_IDS[2]], targetMember: { has: ['1477346550173663322'] } });
    await handleJoinInteraction(ok);
    assert.deepStrictEqual(ok.added, [MEMBER_ROLE_ID]);
    assert.deepStrictEqual(ok.removed, ['1477346550173663322']);
    assert.strictEqual(store[0].status, 'approved');
    assert.match(ok.dms[0].content, /đã được \*\*duyệt\*\*/);
    assert.ok(textOf(ok.calls[0][1]).includes('Đã duyệt'));
    assert.ok(!textOf(ok.calls[0][1]).includes('gianhap:approve'), 'xong thì hết nút');

    const again = reviewer('gianhap:approve:x1');
    await handleJoinInteraction(again);
    assert.strictEqual(again.added.length, 0, 'không gán role hai lần');
    assert.strictEqual(again.calls.at(-1)[0], 'followUp');
});

test('duyệt: người nộp đã rời server hoặc bot không gán được role thì đơn vẫn chờ', async () => {
    store = [{ _id: 'x2', guildId: 'g', userId: 'u1', inGameName: 'A', mainClass: 'Tố Vấn', online: 'tối', status: 'pending' }];
    const left = reviewer('gianhap:approve:x2', { targetMember: null });
    await handleJoinInteraction(left);
    assert.strictEqual(store[0].status, 'pending');
    assert.match(left.calls[0][1].content, /rời server/);

    const broken = reviewer('gianhap:approve:x2', { targetMember: { has: [] } });
    const gm = broken.guild.members.fetch;
    broken.guild.members.fetch = async () => { const m = await gm(); m.roles.add = async () => { throw new Error('Missing Permissions'); }; return m; };
    await handleJoinInteraction(broken);
    assert.strictEqual(store[0].status, 'pending');
    assert.match(broken.calls[0][1].content, /không gán được role/);
});

test('từ chối: nút mở form lý do; gửi form thì đổi trạng thái và nhắn riêng kèm lý do', async () => {
    store = [{ _id: 'x3', guildId: 'g', userId: 'u1', inGameName: 'A', mainClass: 'Tố Vấn', online: 'tối', status: 'pending', channelId: 'c', messageId: 'm' }];
    const open = reviewer('gianhap:reject:x3');
    await handleJoinInteraction(open);
    assert.strictEqual(open.calls[0][0], 'showModal');

    const submit = reviewer('gianhap:rejform:x3');
    await handleJoinInteraction(submit);
    assert.strictEqual(store[0].status, 'rejected');
    assert.strictEqual(store[0].reason, 'Chưa đủ lực chiến');
    assert.match(submit.dms[0].content, /Chưa đủ lực chiến/);
    assert.ok(textOf(submit.calls[0][1]).includes('Đã từ chối'));
});

test('buildReviewCard: chưa chọn phái thì ghi rõ', () => {
    assert.ok(textOf(buildReviewCard({ _id: 'z', userId: 'u', inGameName: 'A', mainClass: 'Tố Vấn', online: 'tối', status: 'pending' })).includes('chưa chọn'));
});

test('bảng nộp đơn nêu đủ 4 tiêu chí, không nêu tên bang khác', () => {
    assert.strictEqual(feature._internals.CRITERIA.length, 4);
    const panel = textOf(feature._internals.buildPanel({}));
    for (const part of ['Chuyên cần bang chiến', 'Nghe call', 'Mic không bắt buộc', 'Bảo mật nội bộ', 'Ứng xử', 'gianhap:apply']) assert.ok(panel.includes(part), part);
    assert.ok(!panel.includes('Thiên Tuyết'));
});

// ---- Chào người mới vào server ----
const welcomeMod = require('../src/features/gia-nhap/welcome');
const { Events } = require('discord.js');
const [onAdd, onUpdate] = welcomeMod.events;
const newMember = (id, { pending = false, bot = false } = {}, sent = []) => ({ id, pending, user: { id, bot, displayAvatarURL: () => 'https://cdn.test/a.png' },
    client: { channels: { fetch: async (cid) => ({ id: cid, send: async (p) => sent.push([cid, p]) }) } } });

test('chào mừng: đăng ký đúng sự kiện, hệ thống không còn chào riêng lúc duyệt', () => {
    assert.deepStrictEqual(feature.events.map((e) => e.name), [Events.GuildMemberAdd, Events.GuildMemberUpdate]);
});

test('chào mừng chung: Bang Chúng được hướng tới chọn-phái ghi danh, Du học sinh cứ giao lưu, tag đúng người mới', async () => {
    welcomeMod._recent.clear();
    const sent = [];
    await onAdd.execute(newMember('u1', {}, sent));
    assert.strictEqual(sent.length, 1);
    assert.strictEqual(sent[0][0], welcomeMod.WELCOME_CHANNEL_ID);
    const s = textOf(sent[0][1]);
    for (const part of ['CHÀO MỪNG ĐẾN VỚI THIÊN THƯ MÔN', '<@u1>', 'chữ nghĩa hóa thành võ đạo', 'Nếu bạn là Bang Chúng', '<#1439920665036849172>', 'Nộp đơn gia nhập', 'Nếu bạn là Du học sinh', 'tên Ingame', 'https://cdn.test/a.png']) assert.ok(s.includes(part), part);
    assert.deepStrictEqual(sent[0][1].allowedMentions, { users: ['u1'] });
});

test('chào mừng: chỉ chào sau khi qua form quy định; bot và vào lại liên tục không bị chào', async () => {
    welcomeMod._recent.clear();
    const sent = [];
    await onAdd.execute(newMember('p1', { pending: true }, sent));
    assert.strictEqual(sent.length, 0, 'đang chờ xác minh thì chưa chào');
    await onUpdate.execute({ pending: true }, newMember('p1', { pending: false }, sent));
    assert.strictEqual(sent.length, 1, 'xác minh xong thì chào');
    await onUpdate.execute({ pending: false }, newMember('p1', { pending: false }, sent));
    assert.strictEqual(sent.length, 1, 'cập nhật khác không chào');
    await onAdd.execute(newMember('p1', {}, sent));
    assert.strictEqual(sent.length, 1, 'vào lại trong 1 giờ không chào lặp');
    await onAdd.execute(newMember('b1', { bot: true }, sent));
    assert.strictEqual(sent.length, 1, 'bot không được chào');
});

test('chào mừng: gửi lỗi không làm hỏng bot và cho phép chào lại lần sau', async () => {
    welcomeMod._recent.clear();
    const m = newMember('e1');
    m.client.channels.fetch = async () => { throw new Error('thiếu quyền'); };
    await onAdd.execute(m);
    assert.ok(!welcomeMod._recent.has('e1'));
});

test('chào mừng: vẫn chào được khi sự kiện cập nhật không có trạng thái cũ (bot nhớ người đang chờ xác minh)', async () => {
    welcomeMod._recent.clear(); welcomeMod._awaiting.clear();
    const sent = [];
    await onAdd.execute(newMember('n1', { pending: true }, sent));
    await onUpdate.execute(null, newMember('n1', { pending: false }, sent));
    assert.strictEqual(sent.length, 1);
    await onUpdate.execute(null, newMember('n2', { pending: false }, sent));
    assert.strictEqual(sent.length, 1, 'người không nằm trong danh sách chờ thì không bị chào khi có cập nhật bất kỳ');
});
