const Event = require('../features/attendance/models/Event');
const {
  NOTIFICATION_CONFIG,
  getEventDateTime,
  notifyUnvotedMembers,
  notifyTentativeMembers,
} = require('./notificationService');

const UNVOTED_MILESTONES = [48, 36, 24, 12]; // Các mốc giờ nhắc điểm danh
const HOUR_MS = 60 * 60 * 1000;
const CLOSE_AFTER_MS = 12 * HOUR_MS; // đóng sự kiện sau giờ khai chiến 12 tiếng

let schedulerInterval = null;
let running = false;

/** Đóng các sự kiện đã qua (mọi kênh). closedAt phân biệt với sự kiện bị /xoa. */
async function closePastEvents(now = new Date()) {
  const events = await Event.find({ active: true }).select('date time').lean();
  const ids = events
    .filter((e) => {
      const start = getEventDateTime(e);
      return start && now.getTime() - start.getTime() > CLOSE_AFTER_MS;
    })
    .map((e) => e._id);
  if (!ids.length) return 0;
  await Event.updateMany({ _id: { $in: ids }, active: true }, { $set: { active: false, closedAt: now } });
  console.log(`[Scheduler] 🔒 Đã đóng ${ids.length} sự kiện đã qua.`);
  return ids.length;
}

/** Mốc vừa chạm mà chưa nhắc, xếp từ xa đến gần giờ đánh. */
function dueMilestones(event, now) {
  const start = getEventDateTime(event);
  if (!start) return [];
  const hours = (start.getTime() - now.getTime()) / HOUR_MS;
  if (hours <= 0) return [];
  const done = event.remindedMilestones || [];
  return UNVOTED_MILESTONES.filter((m) => hours <= m && !done.includes(m));
}

/**
 * Giành mốc nhắc TRƯỚC khi gửi (nguyên tử). Gửi DM cho cả bang mất nhiều phút, nếu ghi sau khi gửi
 * thì các lượt quét kế tiếp sẽ gửi lại cùng một mốc.
 */
async function claimMilestones(event, milestones) {
  const res = await Event.updateOne(
    { _id: event._id, active: true, remindedMilestones: { $nin: milestones } },
    { $addToSet: { remindedMilestones: { $each: milestones } } }
  );
  return res.modifiedCount === 1;
}

async function claimTentative(event) {
  const res = await Event.updateOne(
    { _id: event._id, active: true, notified24hTentative: { $ne: true } },
    { $set: { notified24hTentative: true } }
  );
  return res.modifiedCount === 1;
}

async function checkAndSendEventNotifications(client, { now = new Date() } = {}) {
  if (running) return;
  running = true;
  try {
    await closePastEvents(now);

    const events = await Event.find({ channelId: NOTIFICATION_CONFIG.TARGET_CHANNEL_ID, active: true }).lean();
    for (const event of events) {
      // 1. Nhắc chưa điểm danh. Chạm nhiều mốc cùng lúc (sự kiện tạo sát giờ) thì chỉ gửi một tin
      const due = dueMilestones(event, now);
      if (due.length && (await claimMilestones(event, due))) {
        const milestone = due[due.length - 1];
        console.log(`[Scheduler] ⏰ Chạm mốc ${milestone}h trước sự kiện [${event.title}]`);
        await notifyUnvotedMembers(client, event, milestone);
      }

      // 2. Nhắc người vote "Chưa chắc chắn" chốt phiếu (24h)
      const start = getEventDateTime(event);
      const hours = start ? (start.getTime() - now.getTime()) / HOUR_MS : 0;
      if (hours > 0 && hours <= 24 && !event.notified24hTentative && (await claimTentative(event))) {
        console.log(`[Scheduler] ⚖️ Chạm mốc 24h nhắc chốt vote Chưa chắc chắn cho [${event.title}]`);
        await notifyTentativeMembers(client, event, 24);
      }
    }
  } catch (error) {
    console.error('[Scheduler] Lỗi trong tiến trình quét thông báo sự kiện:', error);
  } finally {
    running = false;
  }
}

function startEventScheduler(client, intervalMs = 60000) {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
  }

  console.log('⏰ Khởi động Background Event Scheduler (chu kỳ mỗi 60s)...');
  // Chạy ngay 1 lần sau khi bot start 5s
  setTimeout(() => checkAndSendEventNotifications(client), 5000);

  // Định kỳ lặp lại
  schedulerInterval = setInterval(() => checkAndSendEventNotifications(client), intervalMs);
}

function stopEventScheduler() {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
    console.log('🛑 Đã dừng Event Scheduler.');
  }
}

module.exports = {
  startEventScheduler,
  stopEventScheduler,
  checkAndSendEventNotifications,
  closePastEvents,
  dueMilestones,
};
