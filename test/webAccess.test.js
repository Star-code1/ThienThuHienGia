const test = require('node:test');
const assert = require('node:assert');
const { formatMemberData } = require('../src/services/memberSyncService');

const member = (...roleIds) => ({
    nickname: 'An', joinedAt: new Date(0),
    user: { id: 'u', username: 'an', globalName: null, displayAvatarURL: () => '' },
    roles: { cache: new Map(roleIds.map((id) => [id, {}])) },
});

test('đồng bộ thành viên: Trí Giả Cơ được sửa trên web, Bang Chúng thì không', () => {
    const tgc = formatMemberData(member('1438967271149146302', '1438967478200963237'));
    assert.strictEqual(tgc.canEdit, true);
    assert.strictEqual(tgc.primaryRole, 'Trí Giả Cơ');
    assert.strictEqual(tgc.roleName, 'Trí Giả Cơ, Bang Chúng');
    assert.strictEqual(formatMemberData(member('1438967271149146302')).canEdit, false);
});

test('web server của bot không còn cổng gửi DM đội hình', async () => {
    process.env.BOT_PORT = '0';
    const { startServer } = require('../src/core/server');
    const server = startServer({ isReady: () => true, user: { tag: 'bot' } });
    if (!server.listening) await new Promise((r) => server.once('listening', r));
    try {
        const base = `http://127.0.0.1:${server.address().port}`;
        assert.strictEqual((await fetch(`${base}/api/notify-lineup`, { method: 'POST' })).status, 404);
        assert.strictEqual((await fetch(`${base}/api/status`)).status, 200);
    } finally {
        server.close();
    }
});
