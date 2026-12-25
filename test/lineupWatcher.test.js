const test = require('node:test');
const assert = require('node:assert');
const Lineup = require('../src/features/attendance/models/Lineup');
const { checkLineupUpdates } = require('../src/services/lineupWatcher');

let rows;
const time = (d) => (d ? new Date(d).getTime() : null);
Lineup.find = (f) => ({ select: () => ({ lean: async () => rows.filter((r) => r.notifyRequestedAt > f.notifyRequestedAt.$gt).map((r) => ({ ...r })) }) });
Lineup.findOneAndUpdate = (f, u) => ({
  lean: async () => {
    const r = rows.find((x) => x._id === f._id);
    const t = time(f.notifyRequestedAt);
    if (time(r.notifyRequestedAt) !== t || time(r.notifyHandledAt) === t) return null;
    if (time(r.notifyClaimedFor) === t && !(r.notifyClaimedAt < f.$or[1].notifyClaimedAt.$lt)) return null;
    return { ...Object.assign(r, u.$set) };
  },
});
Lineup.updateOne = async (f, u) => { Object.assign(rows.find((r) => r._id === f._id), u.$set); };

const client = (ready = true) => ({ isReady: () => ready });
const ago = (min) => new Date(Date.now() - min * 60000);
const row = (min, extra) => ({ _id: 'a', eventId: 'e', notifyRequestedAt: ago(min), ...extra });
const collect = () => { const calls = []; return [calls, async (c, id) => { calls.push(id); return {}; }]; };

test('yêu cầu gửi lúc bot tắt vẫn được xử lý khi bot chạy lại, và chỉ một lần', async () => {
  rows = [row(30)];
  const [calls, notify] = collect();
  await checkLineupUpdates(client(false), { notify });
  assert.deepStrictEqual(calls, []);
  await checkLineupUpdates(client(), { notify });
  await checkLineupUpdates(client(), { notify });
  assert.deepStrictEqual(calls, ['e']);
});

test('bấm truyền tin lần nữa thì gửi tiếp; yêu cầu quá 2 giờ thì bỏ', async () => {
  rows = [row(121)];
  const [calls, notify] = collect();
  await checkLineupUpdates(client(), { notify });
  assert.strictEqual(calls.length, 0);
  rows[0].notifyRequestedAt = ago(1);
  await checkLineupUpdates(client(), { notify });
  rows[0].notifyRequestedAt = ago(0);
  await checkLineupUpdates(client(), { notify });
  assert.strictEqual(calls.length, 2);
});

test('tiến trình khác đang gửi thì không chen vào; bị bỏ dở quá 10 phút thì gửi tiếp', async () => {
  const t = ago(20);
  rows = [row(0, { notifyRequestedAt: t, notifyClaimedFor: t, notifyClaimedAt: ago(2) })];
  const [calls, notify] = collect();
  await checkLineupUpdates(client(), { notify });
  assert.strictEqual(calls.length, 0);
  rows[0].notifyClaimedAt = ago(11);
  await checkLineupUpdates(client(), { notify });
  assert.strictEqual(calls.length, 1);
});

test('gửi lỗi thì không đánh dấu xong để thử lại sau', async () => {
  rows = [row(1)];
  await checkLineupUpdates(client(), { notify: async () => { throw new Error('discord'); } });
  assert.ok(!rows[0].notifyHandledAt);
  assert.ok(rows[0].notifyClaimedAt);
});
