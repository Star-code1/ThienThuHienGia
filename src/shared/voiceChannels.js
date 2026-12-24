const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

/**
 * Link phòng Voice của từng cánh quân trong trận Bang Chiến.
 * Bấm nút là vào thẳng phòng, không phải tìm.
 */
const VOICE_CHANNELS = [
  { key: 'lead', label: 'LEAD', emoji: '🚩', url: 'https://discord.com/channels/1438949107573063683/1551450395568508988' },
  { key: 'tru', label: 'TRỤ', emoji: '⚔️', url: 'https://discord.com/channels/1438949107573063683/1551450503592808538' },
  { key: 'trai', label: 'TRÁI', emoji: '🛡️', url: 'https://discord.com/channels/1438949107573063683/1551450640041906246' },
  { key: 'phai', label: 'PHẢI', emoji: '🛡️', url: 'https://discord.com/channels/1438949107573063683/1551450712775335987' },
];

/** Dòng text liệt kê link voice (dùng trong embed / prompt AI) */
function voiceLinksText() {
  return VOICE_CHANNELS.map((v) => `${v.emoji} **${v.label}** — ${v.url}`).join('\n');
}

/** Hàng nút Link mở thẳng phòng voice */
function buildVoiceButtonsRow() {
  return new ActionRowBuilder().addComponents(
    VOICE_CHANNELS.map((v) =>
      new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(v.url).setLabel(v.label).setEmoji(v.emoji)
    )
  );
}

module.exports = { VOICE_CHANNELS, voiceLinksText, buildVoiceButtonsRow };
