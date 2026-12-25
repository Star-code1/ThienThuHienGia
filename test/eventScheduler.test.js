const test = require('node:test');
const assert = require('node:assert');
const Event = require('../src/features/attendance/models/Event');
const svc = require('../src/services/notificationService');

// Thay hàm gửi DM trước khi scheduler nạp chúng
const sent = [];
let onSend = async () => {};
svc.notifyUnvotedMembers = async (c, e, m) => { sent.push(['unvoted', e._id, m]); await onSend(); };
svc.notifyTentativeMembers = async (c, e, m) => { sent.push(['tentative', e._id, m]); };
const { checkAndSendEventNotifications, closePastEvents, dueMilestones } = require('../src/services/eventScheduler');

let events;
const chain = (v) => ({ select: () => chain(v), lean: async () => v.map((e) => ({ ...e, remindedMilestones: [...(e.remindedMilestones || [])] })) });
Event.find = () => chain(events.filter((e) => e.active));
Event.updateMany = async (f, u) => { events.filter((e) => f._id.$in.includes(e._id)).forEach((e) => Object.assign(e, u.$set)); };
Event.updateOne = async (f, u) => {
  const e = events.find((x) => x._id === f._id);
  if (f.remindedMilestones && f.remindedMilestones.$nin.some((m) => e.remindedMilestones.includes(m))) return { modifiedCount: 0 };
  if (f.notified24hTentative && e.notified24hTentative) return { modifiedCount: 0 };
  if (u.$addToSet) e.remindedMilestones.push(...u.$addToSet.remindedMilestones.$each);
  if (u.$set) Object.assign(e, u.$set);
  return { modifiedCount: 1 };
};
const ev = (id, date, extra) => ({ _id: id, date, time: '19:30', active: true, remindedMilestones: [], ...extra });
const NOW = new Date('2026-12-25T13:00:00Z'); // 20:00 giờ VN

test.beforeEach(() => { sent.length = 0; onSend = async () => {}; });

test('đóng sự kiện qua 12 tiếng, giữ trận vừa đánh và trận sắp tới', async () => {
  events = [ev('cu', '2026-12-19T00:00:00Z'), ev('homnay', '2026-12-25T00:00:00Z'), ev('mai', '2026-12-26T00:00:00Z'), ev('hong', 'x')];
  assert.strictEqual(await closePastEvents(NOW), 1);
  assert.deepStrictEqual(events.map((e) => e.active), [false, true, true, true]);
  assert.strictEqual(events[0].closedAt, NOW);
});

test('sự kiện tạo sát giờ chỉ gửi một tin cho mốc gần nhất, lượt sau không gửi lại', async () => {
  events = [ev('mai', '2026-12-26T00:00:00Z')]; // còn 23,5 giờ
  await checkAndSendEventNotifications({}, { now: NOW });
  assert.deepStrictEqual(sent, [['unvoted', 'mai', 24], ['tentative', 'mai', 24]]);
  await checkAndSendEventNotifications({}, { now: NOW });
  assert.strictEqual(sent.length, 2);
  assert.deepStrictEqual(events[0].remindedMilestones, [48, 36, 24]);
});

test('đang gửi dở thì lượt quét khác không gửi trùng', async () => {
  events = [ev('mai', '2026-12-26T00:00:00Z', { notified24hTentative: true })];
  let release;
  onSend = () => new Promise((r) => { release = r; });
  const first = checkAndSendEventNotifications({}, { now: NOW });
  while (!release) await new Promise((r) => setImmediate(r));
  await checkAndSendEventNotifications({}, { now: NOW });
  release();
  await first;
  assert.strictEqual(sent.length, 1);
});

test('dueMilestones: chưa tới mốc hoặc đã đánh thì không nhắc', () => {
  assert.deepStrictEqual(dueMilestones(ev('a', '2026-12-29T00:00:00Z'), NOW), []);
  assert.deepStrictEqual(dueMilestones(ev('a', '2026-12-25T00:00:00Z'), NOW), []);
  assert.deepStrictEqual(dueMilestones(ev('a', '2026-12-26T00:00:00Z', { remindedMilestones: [48, 36] }), NOW), [24]);
});
