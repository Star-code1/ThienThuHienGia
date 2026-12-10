/**
 * Tiểu Hàn (/tieuhan) + phần dùng chung của phiên trò chuyện AI:
 * nút Hỏi tiếp / Phiên mới, form hỏi tiếp, và reply vào tin của bot để hỏi tiếp.
 */
const {
    SlashCommandBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ActionRowBuilder,
    Events,
} = require('discord.js');
const { PERSONAS, runTurn, answerFromMessage } = require('./chatFlow');
const sessions = require('../../services/aiSessionService');
const { getDisplayName, resolveUserMentions } = require('../../shared/utils/nameHelper');
const { pickImages, loadImages, readMention } = require('./images');

const IMAGE_ONLY_QUESTION = 'Xem ảnh và trả lời giúp.';
const IMAGE_ERROR = '⚠️ Hiền Giả không tải được ảnh, đạo hữu gửi lại giúp nhé.';

const keyFor = (ctx, userId, bot) => ({ guildId: ctx.guildId || 'dm', channelId: ctx.channelId, userId, bot });
const askerOf = (ctx, user) => ({ name: getDisplayName(ctx), avatarURL: user.displayAvatarURL() });

/** Hỏi từ slash command hoặc form (interaction đã/chưa defer đều được). */
async function askFromInteraction(bot, interaction, rawQuestion, attachments = []) {
    const question = resolveUserMentions(interaction, rawQuestion || '').trim() || (attachments.length ? IMAGE_ONLY_QUESTION : '');
    if (!interaction.deferred && !interaction.replied) await interaction.deferReply();

    let images = [];
    if (attachments.length) {
        // Gửi tin tạm ngay (tải + đăng lại ảnh có thể quá 3 giây)
        await interaction.fetchReply().catch(() => {});
        images = await loadImages(attachments).catch((e) => { console.warn('[AI] Lỗi tải ảnh:', e.message); return null; });
        if (!images) return interaction.editReply(IMAGE_ERROR);
    }

    await runTurn({
        bot,
        images,
        key: keyFor(interaction, interaction.user.id, bot),
        question,
        asker: askerOf(interaction, interaction.user),
        send: (payload) => interaction.editReply(payload),
        edit: (payload) => interaction.editReply(payload),
    });
}

const tieuhanCommand = {
    data: new SlashCommandBuilder()
        .setName('tieuhan')
        .setDescription('❄️ Hỏi Tiểu Hàn — trợ lý wiki Nghịch Thủy Hàn (build, trang bị, phó bản, nhiệm vụ…)')
        .addStringOption((o) => o.setName('cau_hoi').setDescription('Điều muốn hỏi về game').setRequired(true).setMaxLength(1000)),
    async execute(interaction) {
        await askFromInteraction('tieuhan', interaction, interaction.options.getString('cau_hoi'));
    },
};

function buildAskModal(bot) {
    return new ModalBuilder()
        .setCustomId(`ai:ask:${bot}`)
        .setTitle(`Hỏi tiếp ${PERSONAS[bot].name}`)
        .addComponents(new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId('cau_hoi')
                .setLabel('Câu hỏi')
                .setStyle(TextInputStyle.Paragraph)
                .setMaxLength(1000)
                .setRequired(true)
                .setPlaceholder('Hỏi tiếp, AI nhớ những gì đã trao đổi trong phiên này')
        ));
}

/** customId: ai:more|reset:<bot>:<ownerId>  •  ai:ask:<bot> (form) */
async function handleAiInteraction(interaction) {
    const [, action, bot, ownerId] = interaction.customId.split(':');
    if (!PERSONAS[bot]) return;
    const p = PERSONAS[bot];

    if (action === 'ask' && interaction.isModalSubmit()) {
        return askFromInteraction(bot, interaction, interaction.fields.getTextInputValue('cau_hoi'));
    }

    const notOwner = ownerId && ownerId !== interaction.user.id;
    if (action === 'more') {
        if (notOwner) {
            return interaction.reply({
                content: `💡 Đây là phiên của người khác. Bạn có thể **reply** vào tin này để hỏi tiếp theo phiên của mình, hoặc dùng \`${p.command}\`.`,
                flags: 64,
            });
        }
        return interaction.showModal(buildAskModal(bot));
    }

    if (action === 'reset') {
        if (notOwner) return interaction.reply({ content: 'Chỉ người hỏi mới xóa được phiên này.', flags: 64 });
        await sessions.resetSession(keyFor(interaction, interaction.user.id, bot));
        return interaction.reply({ content: `🧹 Đã bắt đầu phiên mới với **${p.name}** — câu hỏi tiếp theo sẽ không nhớ nội dung cũ.`, flags: 64 });
    }
}

const mentionOf = (message) => readMention(message.content, message.client?.user?.id, message.guild?.members?.me?.roles?.botRole?.id);

/** Reply vào câu trả lời của bot → hỏi tiếp trong phiên (Hiền Giả đọc được cả ảnh). */
const onReplyToAi = {
    name: Events.MessageCreate,
    async execute(message) {
        if (!message.guild || message.author.bot || !message.reference?.messageId) return;
        const rawQuestion = mentionOf(message).text.trim();
        const attachments = pickImages(message);
        if (!rawQuestion && !attachments.length) return;

        const refId = message.reference.messageId;
        const source = await sessions.findByMessageId(refId).catch(() => null);
        if (!source) return;

        const bot = source.bot;
        if (!rawQuestion && bot !== 'hiengia') return;
        const key = keyFor(message, message.author.id, bot);

        // Người khác reply vào câu trả lời → mở phiên riêng, mang theo câu trả lời đó làm ngữ cảnh
        if (source.userId !== message.author.id) {
            const own = await sessions.getSession(key).catch(() => null);
            if (!own?.messageIds?.includes(refId)) {
                const ref = await message.channel.messages.fetch(refId).catch(() => null);
                const answer = answerFromMessage(ref);
                if (answer) await sessions.seedAssistantMessage(key, answer).catch(() => {});
            }
        }

        let sent = null;
        await message.channel.sendTyping().catch(() => {});
        let images = [];
        if (bot === 'hiengia' && attachments.length) {
            images = await loadImages(attachments).catch((e) => { console.warn('[AI] Lỗi tải ảnh:', e.message); return null; });
            if (!images) return message.reply(IMAGE_ERROR);
        }
        await runTurn({
            bot,
            key,
            images,
            question: resolveUserMentions(message, rawQuestion) || IMAGE_ONLY_QUESTION,
            asker: { name: getDisplayName(message), avatarURL: message.author.displayAvatarURL() },
            send: async (payload) => (sent = await message.reply({ ...payload, allowedMentions: { repliedUser: false } })),
            edit: (payload) => sent.edit(payload),
        });
    },
};

/**
 * Reply tin của người khác + tag bot → Hiền Giả trả lời giúp, ngay dưới tin của người đó.
 * (Lệnh "/" không mang theo tin đang reply nên dùng tag.)
 */
const onMentionHelp = {
    name: Events.MessageCreate,
    mentionTrigger: true,
    async execute(message) {
        if (!message.guild || message.author.bot || !message.reference?.messageId) return;
        const { mentioned, text } = mentionOf(message);
        if (!mentioned) return;

        const refId = message.reference.messageId;
        // Reply vào câu trả lời của AI đã có onReplyToAi lo
        if (await sessions.findByMessageId(refId).catch(() => null)) return;
        const ref = await message.channel.messages.fetch(refId).catch(() => null);
        if (!ref) return;

        // Tin được reply có thể đang trả lời một tin khác (thường là tin có ảnh) -> đọc thêm tin đó
        const parentId = ref.reference?.messageId;
        const parent = parentId ? await message.channel.messages.fetch(parentId).catch(() => null) : null;

        const refText = resolveUserMentions(ref, ref.content || '').trim();
        const parentText = parent ? resolveUserMentions(parent, parent.content || '').trim() : '';
        const attachments = pickImages(ref, parent, message);
        if (!refText && !parentText && !attachments.length) {
            return message.reply('🔮 Tin này không có chữ hay ảnh để Hiền Giả đọc.');
        }

        await message.channel.sendTyping().catch(() => {});
        let images = [];
        if (attachments.length) {
            images = await loadImages(attachments).catch((e) => { console.warn('[AI] Lỗi tải ảnh:', e.message); return null; });
            if (!images) return message.reply(IMAGE_ERROR);
        }

        const askerName = getDisplayName(message);
        const targetName = getDisplayName(ref);
        const note = resolveUserMentions(message, text).trim();
        const context = parent && (parentText || pickImages(parent).length)
            ? `(${targetName} đang trả lời tin của ${getDisplayName(parent)}: ${parentText || 'một ảnh'}${pickImages(parent).length ? ' [kèm ảnh]' : ''})`
            : '';
        const question = [
            `Trả lời giúp ${targetName}: ${refText || (attachments.length ? IMAGE_ONLY_QUESTION : parentText)}`,
            context,
            note ? `Lời dặn của ${askerName}: ${note}` : '',
        ].filter(Boolean).join('\n');

        let sent = null;
        const reply = (payload) => ref.reply(payload).catch(() => message.reply(payload)); // tin gốc có thể đã bị xoá
        await runTurn({
            bot: 'hiengia',
            key: keyFor(message, message.author.id, 'hiengia'),
            images,
            question,
            asker: { name: askerName, header: `${askerName} nhờ Thiên Thư Hiền Giả đáp ${targetName}`, avatarURL: message.author.displayAvatarURL() },
            send: async (payload) => (sent = await reply(payload)),
            edit: (payload) => sent.edit(payload),
        });
    },
};

module.exports = {
    commands: [tieuhanCommand],
    interactions: { ai: handleAiInteraction },
    events: [onReplyToAi, onMentionHelp],
    askFromInteraction,
};
