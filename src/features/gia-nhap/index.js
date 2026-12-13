/**
 * Đơn gia nhập: người mới (đã chọn phái ở Onboarding) bấm nút nộp đơn → ban quản trị duyệt tay
 * trong kênh duyệt → bot gán role Bang Chúng.
 * /panelgianhap — đăng bảng có nút "Nộp đơn" vào kênh hiện tại (chạy một lần ở kênh chọn-phái).
 */
const {
    SlashCommandBuilder, PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle,
    ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const App = require('./models/JoinApplication');
const { CLASSES } = require('../attendance/constants');
const { buildCard, logoUrl, GOLD, WINE } = require('../../shared/ui/card');
const { getDisplayName } = require('../../shared/utils/nameHelper');

const MEMBER_ROLE_ID = '1438967271149146302';   // Bang Chúng
const GUEST_ROLE_ID = '1477346550173663322';    // Du học sinh
const REVIEW_CHANNEL_ID = '1446717128769278083'; // ┃duyệt-gia-nhập
const REVIEWER_ROLE_IDS = [
    '1438965974345842768', // Đương Gia
    '1438966724082012290', // Đường/ Phó Đường Chủ
    '1438967478200963237', // Trí Giả Cơ
];
const WELCOME_CHANNEL_ID = '1438949109343191144';    // ┃chung: chào mừng người vừa được duyệt
const ATTENDANCE_CHANNEL_ID = '1515709357856264212'; // ┃điểm-danh-bang-chiến
const EPHEMERAL = 64;

/** Tiêu chí gia nhập (hiện trên bảng nộp đơn). Mục 3, 4 áp dụng cho cả Du học sinh. */
const CRITERIA = [
    '**1. Chuyên cần bang chiến:** online đúng khung giờ bang chiến và điểm danh bằng bot trước trận. Vắng không báo nhiều lần sẽ bị ban quản trị xem xét.',
    '**2. Nghe call:** có vào voice nghe call khi đánh bang chiến. Mic không bắt buộc.',
    '**3. Bảo mật nội bộ:** không đưa chiến thuật, hình ảnh hay thông tin nội bộ của bang ra ngoài.',
    '**4. Ứng xử:** tôn trọng anh em, không spam, không quảng cáo, không lừa đảo. Vi phạm sẽ bị cấm khỏi server.',
];
const NO_MENTIONS = { parse: [] };
const clip = (t, n) => (String(t).length <= n ? String(t) : String(t).slice(0, n - 1) + '…');
const unix = (d) => Math.floor(new Date(d || Date.now()).getTime() / 1000);

const isReviewer = (interaction) => Boolean(
    interaction.memberPermissions?.has?.(PermissionFlagsBits.Administrator)
    || REVIEWER_ROLE_IDS.some((id) => interaction.member?.roles?.cache?.has?.(id)),
);

/** Phái của người nộp = role trùng tên phái (do Onboarding gán). */
const classesOf = (member) => CLASSES.filter((c) => member?.roles?.cache?.some?.((r) => r.name === c.label)).map((c) => `${c.emoji} ${c.label}`);

function buildPanel(client) {
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('gianhap:apply').setLabel('📝 Nộp đơn gia nhập').setStyle(ButtonStyle.Success),
    );
    return buildCard({
        accent: GOLD,
        logo: logoUrl(client),
        title: '📝 GIA NHẬP THIÊN THƯ MÔN',
        subtitle: 'Dành cho người muốn vào bang',
        sections: [
            `### 📜 Tiêu chí gia nhập\n${CRITERIA.join('\n')}\n-# Du học sinh chỉ cần tuân thủ mục 3 và 4.`,
            'Đã chọn phái xong và đồng ý tiêu chí? Bấm nút bên dưới, điền thông tin để ban quản trị xét duyệt.\nKết quả được báo qua **tin nhắn riêng**, hãy mở DM từ thành viên server.',
        ],
        rows: [row],
    });
}

function buildReviewCard(app, { classes = [], client = null } = {}) {
    const done = app.status !== 'pending';
    const statusLine = app.status === 'approved'
        ? `✅ **Đã duyệt** bởi <@${app.reviewerId}> · <t:${unix(app.reviewedAt)}:R>`
        : app.status === 'rejected'
            ? `❌ **Đã từ chối** bởi <@${app.reviewerId}> · <t:${unix(app.reviewedAt)}:R>${app.reason ? `\n> ${clip(app.reason, 300)}` : ''}`
            : '🆕 **Đang chờ duyệt**';
    const rows = done ? [] : [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`gianhap:approve:${app._id}`).setLabel('✅ Duyệt').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`gianhap:reject:${app._id}`).setLabel('❌ Từ chối').setStyle(ButtonStyle.Danger),
    )];
    return buildCard({
        accent: app.status === 'approved' ? 0x2ECC71 : app.status === 'rejected' ? WINE : GOLD,
        logo: client ? logoUrl(client) : null,
        title: '📝 ĐƠN GIA NHẬP',
        subtitle: `${app.userName || 'Thành viên'} nộp đơn`,
        sections: [
            [
                `**Người nộp:** <@${app.userId}>`,
                `**Tên nhân vật:** ${clip(app.inGameName, 60)}`,
                `**Phái chính:** ${clip(app.mainClass, 40)}`,
                `**Phái đã chọn (Onboarding):** ${classes.length ? classes.join(', ') : '*(chưa chọn)*'}`,
                `**Giờ online & nghe call:** ${clip(app.online, 100)}`,
                `**Giới thiệu:** ${app.intro ? clip(app.intro, 600) : '*(không có)*'}`,
            ].join('\n'),
            statusLine,
        ],
        rows,
    });
}

const field = (id, label, style, { max, required = true, placeholder } = {}) => new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(required).setPlaceholder(placeholder || ''),
);

const applyModal = () => new ModalBuilder().setCustomId('gianhap:form').setTitle('Đơn gia nhập Thiên Thư Môn').addComponents(
    field('ten', 'Tên nhân vật trong game', TextInputStyle.Short, { max: 40 }),
    field('phai', 'Phái chính (acc chính)', TextInputStyle.Short, { max: 40, placeholder: 'Ví dụ: Huyền Cơ' }),
    field('gio', 'Khung giờ online & có nghe call được không', TextInputStyle.Short, { max: 100, placeholder: 'Ví dụ: 20h-24h, nghe call được' }),
    field('gioithieu', 'Giới thiệu ngắn (không bắt buộc)', TextInputStyle.Paragraph, { max: 500, required: false, placeholder: 'Kinh nghiệm bang chiến, ai giới thiệu…' }),
);

const rejectModal = (id) => new ModalBuilder().setCustomId(`gianhap:rejform:${id}`).setTitle('Từ chối đơn gia nhập').addComponents(
    field('lydo', 'Lý do (gửi cho người nộp, không bắt buộc)', TextInputStyle.Paragraph, { max: 300, required: false }),
);

const panelCommand = {
    data: new SlashCommandBuilder()
        .setName('panelgianhap')
        .setDescription('📝 Đăng bảng có nút "Nộp đơn gia nhập" vào kênh này')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
        await interaction.channel.send(buildPanel(interaction.client));
        await interaction.reply({ content: '✅ Đã đăng bảng nộp đơn gia nhập vào kênh này.', flags: EPHEMERAL });
    },
};

async function handleApply(interaction) {
    if (interaction.member?.roles?.cache?.has(MEMBER_ROLE_ID)) {
        return interaction.reply({ content: 'Đạo hữu đã là Bang Chúng rồi, không cần nộp đơn nữa.', flags: EPHEMERAL });
    }
    const pending = await App.findOne({ guildId: interaction.guildId, userId: interaction.user.id, status: 'pending' }).lean();
    if (pending) return interaction.reply({ content: '⏳ Đơn của đạo hữu đang chờ ban quản trị duyệt, vui lòng đợi nhé.', flags: EPHEMERAL });
    return interaction.showModal(applyModal());
}

async function handleForm(interaction) {
    await interaction.deferReply({ flags: EPHEMERAL });
    const pending = await App.findOne({ guildId: interaction.guildId, userId: interaction.user.id, status: 'pending' }).lean();
    if (pending) return interaction.editReply('⏳ Đơn của đạo hữu đang chờ ban quản trị duyệt, vui lòng đợi nhé.');

    const channel = await interaction.client.channels.fetch(REVIEW_CHANNEL_ID).catch(() => null);
    if (!channel?.send) return interaction.editReply('⚠️ Hiện chưa gửi được đơn (không tìm thấy kênh duyệt). Đạo hữu báo ban quản trị giúp nhé.');

    const app = await App.create({
        guildId: interaction.guildId,
        userId: interaction.user.id,
        userName: getDisplayName(interaction),
        inGameName: interaction.fields.getTextInputValue('ten').trim(),
        mainClass: interaction.fields.getTextInputValue('phai').trim(),
        online: interaction.fields.getTextInputValue('gio').trim(),
        intro: (interaction.fields.getTextInputValue('gioithieu') || '').trim(),
    });
    try {
        const message = await channel.send(buildReviewCard(app, { classes: classesOf(interaction.member), client: interaction.client }));
        await App.updateOne({ _id: app._id }, { $set: { channelId: channel.id, messageId: message.id } });
    } catch (err) {
        console.error('❌ [GiaNhap] Không gửi được đơn vào kênh duyệt:', err);
        await App.deleteOne({ _id: app._id }).catch(() => {});
        return interaction.editReply('⚠️ Không gửi được đơn, đạo hữu thử lại sau hoặc báo ban quản trị nhé.');
    }
    await interaction.editReply('✅ Đã gửi đơn! Ban quản trị sẽ xét duyệt và báo kết quả qua tin nhắn riêng. Đạo hữu nhớ mở DM nhé.');
}

/** Tin chào mừng gia nhập, theo form tin chào của Sapphire ở kênh chào-mừng (có avatar người mới làm ảnh thẻ). */
function buildWelcome(member, app) {
    const card = buildCard({
        accent: GOLD,
        logo: member.user?.displayAvatarURL?.({ size: 256, extension: 'png' }) || null,
        title: '🎉 CHÀO MỪNG GIA NHẬP',
        subtitle: 'Thiên Thư Môn',
        sections: [
            `Chào mừng <@${app.userId}> chính thức gia nhập **Thiên Thư Môn** – nơi chữ nghĩa hóa thành võ đạo, tâm sáng dẫn đường giang hồ. Từ nay, chúng ta chung chí hướng, đồng hành luyện đạo.`,
            `• Đổi biệt danh thành tên Ingame (**${clip(app.inGameName, 40)}**) để mọi người dễ nhận biết bạn hơn!\n• Nhớ điểm danh bang chiến ở <#${ATTENDANCE_CHANNEL_ID}> và vào voice nghe call nhá.`,
        ],
    });
    return { ...card, allowedMentions: { users: [app.userId] } }; // chỉ tag người mới
}

async function sendWelcome(client, member, app) {
    try {
        const channel = await client.channels.fetch(WELCOME_CHANNEL_ID);
        await channel.send(buildWelcome(member, app));
    } catch (err) {
        console.warn('[GiaNhap] Không gửi được tin chào mừng:', err.message);
    }
}

async function dm(user, content) {
    await user.send({ content, allowedMentions: NO_MENTIONS }).catch(() => {});
}

async function refreshCard(interaction, app, { asModal = false } = {}) {
    const member = await interaction.guild?.members?.fetch?.(app.userId).catch(() => null);
    const card = buildReviewCard(app, { classes: classesOf(member), client: interaction.client });
    if (asModal && !interaction.isFromMessage?.()) {
        const channel = await interaction.client.channels.fetch(app.channelId).catch(() => null);
        const message = channel?.messages ? await channel.messages.fetch(app.messageId).catch(() => null) : null;
        await message?.edit(card);
        return interaction.reply({ content: 'Đã từ chối đơn.', flags: EPHEMERAL });
    }
    return interaction.update(card);
}

async function handleApprove(interaction, id) {
    const app = await App.findOneAndUpdate({ _id: id, status: 'pending' }, { $set: { status: 'approved', reviewerId: interaction.user.id, reviewedAt: new Date() } }, { new: true }).lean();
    if (!app) {
        const fresh = await App.findById(id).lean();
        if (fresh) await refreshCard(interaction, fresh);
        return interaction.followUp({ content: '⚠️ Đơn này đã được xử lý trước đó, thẻ đã được làm mới.', flags: EPHEMERAL });
    }
    const member = await interaction.guild.members.fetch(app.userId).catch(() => null);
    if (!member) {
        await App.updateOne({ _id: id }, { $set: { status: 'pending', reviewerId: null, reviewedAt: null } });
        return interaction.reply({ content: '⚠️ Người nộp đơn đã rời server, không gán role được.', flags: EPHEMERAL });
    }
    try {
        await member.roles.add(MEMBER_ROLE_ID, `Duyệt đơn gia nhập bởi ${interaction.user.tag || interaction.user.id}`);
        if (member.roles.cache.has(GUEST_ROLE_ID)) await member.roles.remove(GUEST_ROLE_ID, 'Đã trở thành Bang Chúng').catch(() => {});
    } catch (err) {
        console.error('❌ [GiaNhap] Không gán được role Bang Chúng:', err);
        await App.updateOne({ _id: id }, { $set: { status: 'pending', reviewerId: null, reviewedAt: null } });
        return interaction.reply({ content: '⚠️ Bot không gán được role Bang Chúng (kiểm tra quyền và thứ tự role của bot). Đơn vẫn đang chờ.', flags: EPHEMERAL });
    }
    await dm(member.user, '🎉 Đơn gia nhập **Thiên Thư Môn** của đạo hữu đã được **duyệt**! Chào mừng đạo hữu, giờ đạo hữu đã thấy toàn bộ server.');
    await sendWelcome(interaction.client, member, app);
    await refreshCard(interaction, app);
}

async function handleRejectForm(interaction, id) {
    const reason = (interaction.fields.getTextInputValue('lydo') || '').trim();
    const app = await App.findOneAndUpdate({ _id: id, status: 'pending' }, { $set: { status: 'rejected', reviewerId: interaction.user.id, reviewedAt: new Date(), reason } }, { new: true }).lean();
    if (!app) return interaction.reply({ content: '⚠️ Đơn này đã được xử lý trước đó.', flags: EPHEMERAL });
    const user = await interaction.client.users.fetch(app.userId).catch(() => null);
    if (user) await dm(user, `Đơn gia nhập **Thiên Thư Môn** của đạo hữu chưa được duyệt${reason ? `:\n> ${reason}` : '.'}\nĐạo hữu có thể liên hệ ban quản trị hoặc nộp lại sau.`);
    await refreshCard(interaction, app, { asModal: true });
}

/** customId: gianhap:apply | form | approve:<id> | reject:<id> | rejform:<id> */
async function handleJoinInteraction(interaction) {
    const [, action, id] = interaction.customId.split(':');
    if (action === 'apply') return handleApply(interaction);
    if (action === 'form') return handleForm(interaction);
    if (!['approve', 'reject', 'rejform'].includes(action)) return;
    if (!isReviewer(interaction)) return interaction.reply({ content: 'Chỉ ban quản trị (Đương Gia, Đường/Phó Đường Chủ, Trí Giả Cơ) mới duyệt được đơn.', flags: EPHEMERAL });
    if (action === 'approve') return handleApprove(interaction, id);
    if (action === 'reject') return interaction.showModal(rejectModal(id));
    return handleRejectForm(interaction, id);
}

module.exports = {
    commands: [panelCommand],
    interactions: { gianhap: handleJoinInteraction },
    _internals: { CRITERIA, WELCOME_CHANNEL_ID, buildWelcome, handleJoinInteraction, buildReviewCard, buildPanel, isReviewer, REVIEW_CHANNEL_ID, MEMBER_ROLE_ID, REVIEWER_ROLE_IDS },
};
