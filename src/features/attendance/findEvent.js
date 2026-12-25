const Event = require('./models/Event');

/** Sự kiện theo message ID; không nêu thì lấy sự kiện đang mở mới nhất, không có nữa thì trận vừa qua. */
async function findEvent(messageId) {
  if (messageId) return Event.findOne({ messageId });
  return (await Event.findOne({ active: true }).sort({ createdAt: -1 }))
    || Event.findOne({ closedAt: { $ne: null } }).sort({ date: -1, createdAt: -1 });
}

module.exports = { findEvent };
