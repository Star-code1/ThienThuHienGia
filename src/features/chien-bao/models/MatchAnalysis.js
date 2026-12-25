const mongoose = require('mongoose');

// Dùng chung collection với web (BE: models/MatchAnalysis.js), giữ hai bên khớp nhau
const matchAnalysisSchema = new mongoose.Schema({
  matchTitle: { type: String, required: true, trim: true },
  eventDate: { type: Date, default: Date.now },
  result: { type: String, enum: ['win', 'loss', 'draw', 'thang', 'thua', 'hoa', 'chua-ro'], default: 'chua-ro' },
  source: { type: String, enum: ['web', 'chienbao'], default: 'chienbao' },
  report: { type: String, default: '' },
  reportUrl: { type: String, default: '' },
  mistakes: { type: String, default: '' }, // quản trị bổ sung trên web
  improvements: { type: String, default: '' },
  images: { type: [{ _id: false, url: String, caption: String }], default: [] },
  author: {
    discordId: { type: String, required: true },
    name: { type: String, required: true },
    avatar: { type: String, default: '' },
    className: { type: String, default: 'Bang Chúng' },
  },
}, { timestamps: true });

module.exports = mongoose.models.MatchAnalysis || mongoose.model('MatchAnalysis', matchAnalysisSchema);
