const mongoose = require('mongoose');

/**
 * Phiên trò chuyện với AI (Hiền giả / Tiểu Hàn) của 1 người trong 1 kênh.
 * Người khác reply / bấm "Hỏi tiếp" trên câu trả lời thì hỏi chung vào phiên này.
 * Tự xóa sau SESSION_TTL_SECONDS không hoạt động.
 */
const SESSION_TTL_SECONDS = 2 * 60 * 60;

const AiSessionSchema = new mongoose.Schema({
    guildId: { type: String, default: 'dm' },
    channelId: { type: String, required: true },
    userId: { type: String, required: true },
    bot: { type: String, required: true, enum: ['hiengia', 'tieuhan'] },
    messages: [{
        _id: false,
        role: { type: String, enum: ['user', 'assistant'], required: true },
        content: { type: String, required: true },
        name: { type: String }, // người đặt câu hỏi (phiên có nhiều người cùng hỏi)
    }],
    // Những người đã hỏi trong phiên (userId); chủ phiên là userId của chính bản ghi
    participants: { type: [String], default: [] },
    turns: { type: Number, default: 0 },
    // ID các tin nhắn trả lời của bot trong phiên — reply vào tin nào thì nối tiếp phiên đó
    messageIds: { type: [String], index: true },
    lastActiveAt: { type: Date, default: Date.now, expires: SESSION_TTL_SECONDS },
});

AiSessionSchema.index({ guildId: 1, channelId: 1, userId: 1, bot: 1 }, { unique: true });

module.exports = mongoose.model('AiSession', AiSessionSchema);
module.exports.SESSION_TTL_SECONDS = SESSION_TTL_SECONDS;
