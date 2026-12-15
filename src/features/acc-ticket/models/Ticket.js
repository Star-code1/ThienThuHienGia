const mongoose = require('mongoose');

/** Ticket nhờ khám acc: open (chưa ai nhận) -> claimed (đang khám) -> done; hoặc cancelled. */
const ticketSchema = new mongoose.Schema({
  guildId: { type: String, required: true },
  number: { type: Number, required: true },
  creatorId: { type: String, required: true },
  creatorName: { type: String, default: '' },
  phai: { type: String, required: true },
  loai: { type: String, enum: ['PVE', 'PVP', 'PUSH TRỤ'], required: true }, // hướng đầu tiên (giữ cho ticket cũ)
  huongs: { type: [String], default: [] }, // tất cả hướng được chọn; rỗng = ticket cũ chỉ có `loai`
  ghichu: { type: String, default: '' },
  status: { type: String, enum: ['open', 'claimed', 'done', 'cancelled'], default: 'open' },
  claimerId: { type: String, default: null },
  claimerName: { type: String, default: null },
  claimedAt: { type: Date, default: null },
  doneAt: { type: Date, default: null },
  channelId: { type: String, default: null },
  messageId: { type: String, default: null },
  createdAt: { type: Date, default: Date.now },
});

ticketSchema.index({ guildId: 1, number: 1 }, { unique: true });
ticketSchema.index({ guildId: 1, status: 1 });

module.exports = mongoose.models.AccTicket || mongoose.model('AccTicket', ticketSchema);
