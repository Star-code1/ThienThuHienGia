const { SlashCommandBuilder } = require('discord.js');
const { STAFF_COMMAND_PERMISSION, requireStaff } = require('../../../shared/staff');
const Event = require('../models/Event');
const { cardFromPayload, logoUrl } = require('../../../shared/ui/card');
const {
  NOTIFICATION_CONFIG,
  notifyUnvotedMembers,
  notifyTentativeMembers,
  notifyGameStartingSoon,
  logCommandUsage,
} = require('../../../services/notificationService');

const KINDS = {
  unvoted: { label: 'nhắc **chưa điểm danh**', run: (client, event) => notifyUnvotedMembers(client, event, 12) },
  tentative: { label: 'nhắc **chốt phiếu vote**', run: (client, event) => notifyTentativeMembers(client, event, 24) },
  starting_soon: { label: 'nhắc **vào game 30p**', run: (client, event) => notifyGameStartingSoon(client, event, 30) },
};

// Chạy nền: kết quả gửi DM được từng hàm notify đăng vào kênh báo cáo
async function sendReminders(client, kind) {
  // Lấy event mới nhất thuộc kênh cấu hình
  const event = await Event.findOne({
    channelId: NOTIFICATION_CONFIG.TARGET_CHANNEL_ID,
    active: true,
  }).sort({ createdAt: -1 });

  if (!event) {
    const channel = await client.channels.fetch(NOTIFICATION_CONFIG.REPORT_CHANNEL_ID);
    await channel.send(cardFromPayload({ content: '❌ Không tìm thấy sự kiện bang chiến nào đang active trong kênh chỉ định.' }, { logo: logoUrl(client) }));
    return;
  }

  await kind.run(client, event);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('nhacdiemdanh')
    .setDescription('Gửi thông báo DM nhắc nhở thành viên có role tham gia bang chiến')
    .setDefaultMemberPermissions(STAFF_COMMAND_PERMISSION)
    .addStringOption((opt) =>
      opt
        .setName('loai')
        .setDescription('Loại thông báo cần gửi')
        .setRequired(true)
        .addChoices(
          { name: '📢 Nhắc những ai CHƯA điểm danh', value: 'unvoted' },
          { name: '⚖️ Nhắc những ai vote "Chưa chắc chắn" chốt phiếu', value: 'tentative' },
          { name: '⏰ Nhắc vào game (Dành cho người đã vote có mặt/dự bị)', value: 'starting_soon' }
        )
    ),

  async execute(interaction, client) {
    if (!(await requireStaff(interaction))) return;
    const kind = KINDS[interaction.options.getString('loai')];
    if (!kind) return;

    // Trả lời NGAY bằng reply (callback interaction). Không deferReply + editReply: editReply đi qua
    // webhook, khi bị Discord rate-limit sẽ chờ quá 15 phút và lỗi "Invalid Webhook Token".
    await interaction.reply({
      content: `⏳ Đã nhận lệnh ${kind.label}. Kết quả sẽ hiện ở kênh <#${NOTIFICATION_CONFIG.REPORT_CHANNEL_ID}>.`,
      flags: 64,
    });

    sendReminders(client, kind).catch(async (err) => {
      console.error('[nhacdiemdanh] Lỗi gửi nhắc nhở:', err);
      await logCommandUsage(client, interaction, err);
    });
  },
};
