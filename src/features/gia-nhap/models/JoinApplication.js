const mongoose = require('mongoose');

/** Đơn xin gia nhập Thiên Thư Môn: pending -> approved | rejected. */
const schema = new mongoose.Schema({
  guildId: { type: String, required: true },
  userId: { type: String, required: true },
  userName: { type: String, default: '' },
  inGameName: { type: String, required: true },
  mainClass: { type: String, required: true },
  online: { type: String, required: true },
  intro: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  reviewerId: { type: String, default: null },
  reviewedAt: { type: Date, default: null },
  reason: { type: String, default: '' },
  channelId: { type: String, default: null },
  messageId: { type: String, default: null },
  createdAt: { type: Date, default: Date.now },
});

schema.index({ guildId: 1, userId: 1, status: 1 });

module.exports = mongoose.models.JoinApplication || mongoose.model('JoinApplication', schema);
