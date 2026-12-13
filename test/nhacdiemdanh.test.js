const test = require('node:test');
const assert = require('node:assert');

const Event = require('../src/features/attendance/models/Event');
const service = require('../src/services/notificationService');

// Stub trước khi require command (command destructure lúc nạp)
const calls = { logged: [], reports: [] };
let notifyImpl = async () => ({ total: 0, sent: 0, failed: 0 });
let eventResult = { title: 'E', messageId: 'm1' };
service.notifyUnvotedMembers = (...a) => notifyImpl(...a);
service.logCommandUsage = async (client, interaction, err) => { calls.logged.push(err); };
Event.findOne = () => ({ sort: async () => eventResult });

const command = require('../src/features/attendance/commands/nhacdiemdanh');

const makeInteraction = () => {
  const used = [];
  return {
    used,
    member: { roles: { cache: new Set(['1438965974345842768']) } }, // Đương Gia
    options: { getString: () => 'unvoted' },
    reply: async (p) => { used.push(['reply', p]); },
    deferReply: async () => { used.push(['deferReply']); },
    editReply: async () => { used.push(['editReply']); },
  };
};
const client = {
  channels: { cache: new Map(), fetch: async () => ({ send: async (p) => { calls.reports.push(p); } }) },
};
const flush = () => new Promise((r) => setImmediate(r));

test('trả lời ngay, không chờ gửi DM xong, không dùng webhook reply', { timeout: 2000 }, async () => {
  notifyImpl = () => new Promise(() => {}); // gửi DM chưa bao giờ xong
  const i = makeInteraction();
  await command.execute(i, client);
  assert.deepStrictEqual(i.used.map((u) => u[0]), ['reply']);
  assert.strictEqual(i.used[0][1].flags, 64);
});

test('lỗi khi gửi ở nền được ghi log', { timeout: 2000 }, async () => {
  calls.logged.length = 0;
  notifyImpl = async () => { throw new Error('boom'); };
  await command.execute(makeInteraction(), client);
  await flush(); await flush();
  assert.strictEqual(calls.logged.length, 1);
  assert.strictEqual(calls.logged[0].message, 'boom');
});

test('không có sự kiện active -> báo vào kênh báo cáo', { timeout: 2000 }, async () => {
  calls.reports.length = 0;
  eventResult = null;
  await command.execute(makeInteraction(), client);
  await flush(); await flush();
  assert.strictEqual(calls.reports.length, 1);
  assert.match(require('../src/shared/ui/card').cardText(calls.reports[0]), /Không tìm thấy sự kiện/);
});
