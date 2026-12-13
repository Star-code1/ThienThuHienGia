const { Events } = require('discord.js');
const { logCommandUsage } = require('../services/notificationService');
const { wrapInteraction } = require('../core/safeReply');

module.exports = {
    name: Events.InteractionCreate,
    once: false,
    async execute(interaction, client) {
        // Bot đang tắt để khởi động lại: không nhận thao tác mới (tránh mở ván / đặt cược rồi bị huỷ)
        if (client.shuttingDown) {
            // Nút của ván đang chơi vẫn chạy để ván kịp hoàn thành; mọi thứ khác bị từ chối
            const prefix = interaction.customId ? interaction.customId.split(':')[0] : null;
            const keepAlive = interaction.isMessageComponent?.() && prefix && client.drainPrefixes?.has(prefix);
            if (!keepAlive && interaction.isRepliable()) {
                await interaction.reply({ content: '🛠️ Hiền Giả đang khởi động lại, đạo hữu thử lại sau ít phút nhé!', flags: 64 }).catch(() => {});
            }
            if (!keepAlive) return;
        }

        // Phản hồi không đi qua webhook khi có thể (tránh lệnh kẹt "đang suy nghĩ")
        const { flush } = wrapInteraction(interaction);

        // Gợi ý tự động (autocomplete): không có reply, lỗi thì trả danh sách rỗng
        if (interaction.isAutocomplete?.()) {
            try {
                await client.commands.get(interaction.commandName)?.autocomplete?.(interaction, client);
            } catch (err) {
                console.error('❌ Lỗi autocomplete:', err.message);
                await interaction.respond([]).catch(() => {});
            }
            return;
        }

        try {
            // 1. Slash Commands & Context Menu Commands
            if (interaction.isChatInputCommand() || interaction.isContextMenuCommand()) {
                const command = client.commands.get(interaction.commandName);
                if (!command) return;

                try {
                    await command.execute(interaction, client);
                    await flush();
                    // Ghi nhận log sử dụng lệnh thành công về NOTIFICATION_REPORT_CHANNEL_ID
                    await logCommandUsage(client, interaction);
                } catch (cmdErr) {
                    // Ghi nhận log sử dụng lệnh gặp lỗi
                    await logCommandUsage(client, interaction, cmdErr);
                    throw cmdErr;
                }
                return;
            }

            // 2. Buttons, Select Menus, Modals → match customId prefix
            const customId = interaction.customId;
            if (!customId) return;

            const prefix = customId.split(':')[0];
            const handler = client.interactions.get(prefix);

            if (handler) {
                await handler(interaction, client);
                await flush();
                return;
            }

        } catch (err) {
            console.error('❌ Catch Error tại InteractionHandler:', err);

            if (interaction.deferred || interaction.replied) {
                await interaction.editReply('Có lỗi xảy ra trong quá trình xử lý.').catch(() => {});
            } else {
                await interaction.reply({
                    content: 'Có lỗi xảy ra trong quá trình xử lý.',
                    flags: 64
                }).catch(() => {});
            }
        }
    },
};
