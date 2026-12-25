/**
 * Nhận yêu cầu "Truyền Tin Đội Hình" từ web (lineup.notifyRequestedAt trong MongoDB) rồi gửi DM.
 * Tiến độ ghi ngay trên lineup nên bot tắt/khởi động lại vẫn gửi tiếp yêu cầu còn dang dở:
 *  - notifyClaimedFor / notifyClaimedAt: tiến trình nào đang gửi yêu cầu nào (hết hạn sau CLAIM_LEASE_MS)
 *  - notifyHandledAt: yêu cầu gần nhất đã gửi xong
 * Người đã nhận đúng nội dung thì notifyLineupAssignment tự bỏ qua, nên gửi lại không gây trùng tin.
 */
const Lineup = require('../features/attendance/models/Lineup');
const { notifyLineupAssignment } = require('./notificationService');

const POLL_MS = 5000;
const MAX_AGE_MS = 2 * 60 * 60 * 1000; // yêu cầu cũ hơn 2 giờ thì thôi, tránh DM muộn vô nghĩa
const CLAIM_LEASE_MS = 10 * 60 * 1000;

const sameTime = (a, b) => !!a && !!b && new Date(a).getTime() === new Date(b).getTime();

/** Giành quyền gửi (nguyên tử). Trả về lineup mới nhất, hoặc null nếu đã có nơi khác xử lý. */
function claim(lineup, now) {
  const requestedAt = lineup.notifyRequestedAt;
  return Lineup.findOneAndUpdate(
    {
      _id: lineup._id,
      notifyRequestedAt: requestedAt,
      notifyHandledAt: { $ne: requestedAt },
      $or: [{ notifyClaimedFor: { $ne: requestedAt } }, { notifyClaimedAt: { $lt: new Date(now - CLAIM_LEASE_MS) } }],
    },
    { $set: { notifyClaimedFor: requestedAt, notifyClaimedAt: new Date(now) } },
    { returnDocument: 'after' }
  ).lean();
}

let checking = null;
let checkAgain = false;

async function runCheck(client, notify) {
  const now = Date.now();
  const requested = await Lineup.find({ notifyRequestedAt: { $gt: new Date(now - MAX_AGE_MS) } })
    .select('eventId notifyRequestedAt notifyHandledAt')
    .lean();

  for (const item of requested) {
    if (sameTime(item.notifyRequestedAt, item.notifyHandledAt)) continue;
    const lineup = await claim(item, Date.now());
    if (!lineup) continue;
    console.log(`[Lineup Watcher] 📢 Nhận yêu cầu truyền tin đội hình cho event: ${lineup.eventId}`);
    try {
      const res = await notify(client, lineup.eventId, lineup);
      await Lineup.updateOne({ _id: lineup._id }, { $set: { notifyHandledAt: lineup.notifyRequestedAt } });
      console.log('[Lineup Watcher] ✅ Đã hoàn tất gửi DM đội hình:', res);
    } catch (err) {
      // Không đánh dấu xong: hết hạn giữ chỗ sẽ tự thử lại
      console.error('[Lineup Watcher] ❌ Lỗi gửi DM đội hình:', err);
    }
  }
}

/** Mỗi lúc chỉ chạy một lượt; có yêu cầu đến giữa chừng thì chạy thêm một lượt nữa. */
function checkLineupUpdates(client, { notify = notifyLineupAssignment } = {}) {
  if (!client || !client.isReady() || client.shuttingDown) return Promise.resolve();
  if (checking) {
    checkAgain = true;
    return checking;
  }
  checking = (async () => {
    try {
      do {
        checkAgain = false;
        await runCheck(client, notify);
      } while (checkAgain);
    } catch (error) {
      console.warn('[Lineup Watcher] Lỗi kiểm tra yêu cầu truyền tin:', error.message);
    } finally {
      checking = null;
    }
  })();
  return checking;
}

/** Change Stream để nhận tức thì, kèm quét định kỳ 5s làm dự phòng. */
function startLineupWatcher(client) {
  console.log('📡 Khởi động Lineup Watcher (Lắng nghe sự kiện truyền tin qua MongoDB)...');
  try {
    const changeStream = Lineup.watch([{ $match: { 'updateDescription.updatedFields.notifyRequestedAt': { $exists: true } } }]);
    changeStream.on('change', () => checkLineupUpdates(client));
    changeStream.on('error', (err) => {
      console.warn('⚠️ Change Stream gặp lỗi (sẽ sử dụng fallback Polling 5s):', err.message);
    });
  } catch (err) {
    console.warn('⚠️ Không thể mở Change Stream, chuyển sang Polling định kỳ:', err.message);
  }
  checkLineupUpdates(client);
  setInterval(() => checkLineupUpdates(client), POLL_MS);
}

module.exports = { startLineupWatcher, checkLineupUpdates };
