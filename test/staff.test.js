const test = require('node:test');
const assert = require('node:assert');
const { PermissionFlagsBits } = require('discord.js');
const { isStaff, requireStaff, STAFF_ROLE_IDS, STAFF_COMMAND_PERMISSION } = require('../src/shared/staff');

const [DUONG_GIA, PHO_DUONG_CHU, TRI_GIA_CO] = STAFF_ROLE_IDS;
const as = (roleIds, { admin = false } = {}) => ({ member: { roles: { cache: new Set(roleIds) } }, memberPermissions: { has: (p) => admin && p === PermissionFlagsBits.Administrator } });

test('ban quản trị = Đương Gia, Đường/Phó Đường Chủ, Trí Giả Cơ (kể cả Administrator)', () => {
    assert.deepStrictEqual(STAFF_ROLE_IDS, ['1438965974345842768', '1438966724082012290', '1438967478200963237']);
    for (const id of [DUONG_GIA, PHO_DUONG_CHU, TRI_GIA_CO]) assert.ok(isStaff(as([id])), id);
    assert.ok(isStaff(as([], { admin: true })));
});

test('thành viên thường, Du học sinh, Cổ đông không phải ban quản trị', () => {
    for (const id of ['1438967271149146302', '1477346550173663322']) assert.ok(!isStaff(as([id])), id);
    assert.ok(!isStaff(as([])));
    assert.ok(!isStaff({}), 'thiếu thông tin thì từ chối');
});

test('requireStaff: không phải ban quản trị thì trả lời riêng tư và chặn', async () => {
    const replies = [];
    const denied = { ...as(['1438967271149146302']), reply: async (m) => replies.push(m) };
    assert.strictEqual(await requireStaff(denied), false);
    assert.strictEqual(replies[0].flags, 64);
    assert.match(replies[0].content, /ban quản trị/);
    const ok = { ...as([PHO_DUONG_CHU]), reply: async () => assert.fail('không được chặn') };
    assert.strictEqual(await requireStaff(ok), true);
});

test('hỗ trợ cả dạng member.roles là mảng id', () => {
    assert.ok(isStaff({ member: { roles: [PHO_DUONG_CHU] }, memberPermissions: { has: () => false } }));
});

test('lệnh quản trị bị chặn với thành viên và chạy với Phó Đường Chủ (không cần Quản lý Server)', async () => {
    const { commands: attendance } = require('../src/features/attendance');
    const chien = require('../src/features/chien-bao').commands[0];
    const tran = require('../src/features/bai-tran').commands;
    const panel = require('../src/features/gia-nhap').commands[0];
    const nhac = attendance.find((c) => c.data.name === 'nhacdiemdanh');
    const diemdanh = attendance.find((c) => c.data.name === 'diemdanh');
    const all = [chien, ...tran, panel, nhac, diemdanh];
    assert.deepStrictEqual(all.map((c) => c.data.name).sort(), ['chienbao', 'diemdanh', 'nhacdiemdanh', 'panelgianhap', 'taotran', 'themvideo']);
    for (const c of all) {
        const replies = [];
        const member = { ...as(['1438967271149146302']), reply: async (m) => replies.push(m), options: { getString: () => null, getAttachment: () => null }, deferReply: async () => assert.fail('thành viên không được đi tiếp') };
        await c.execute(member, {});
        assert.match(replies[0].content, /ban quản trị/, c.data.name);
        assert.strictEqual(c.data.toJSON().default_member_permissions, String(STAFF_COMMAND_PERMISSION), `${c.data.name} ẩn khỏi thành viên thường`);
    }
});
