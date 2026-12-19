/**
 * Ticket khám acc:
 * /taoticket  — nhập phái + ghi chú, chọn một hoặc nhiều hướng (PVE/PVP/Push trụ) bằng menu rồi gửi, kèm nút Nhận khám.
 * /xemticket  — xem danh sách: ticket nào ai nhận, ticket nào chưa có người nhận.
 */
const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const Ticket = require('./models/Ticket');
const { CLASSES } = require('../attendance/constants');
const { getDisplayName } = require('../../shared/utils/nameHelper');
const { logoUrl } = require('../../shared/ui/card');
const { isStaff } = require('../../shared/staff');
const { KINDS, phaiOf, ticketUrl, buildTicketCard, buildListCard } = require('./ticketCard');

const TICKET_CHANNEL_ID = '1489583790178172979';
const EPHEMERAL = 64;
const LIST_LIMIT = 200;
const VIEWS = {
    tatca: { label: 'Tất cả', statuses: ['open', 'claimed', 'done'] },
    mo: { label: 'Đang mở', statuses: ['open', 'claimed'] },
    chuanhan: { label: 'Chưa có người nhận', statuses: ['open'] },
    danhan: { label: 'Đã có người nhận (đang khám)', statuses: ['claimed'] },
    xong: { label: 'Đã khám xong', statuses: ['done'] },
};

const kindChoices = KINDS.map((k) => ({ name: k, value: k }));
const phaiChoices = CLASSES.map((c) => ({ name: c.label, value: c.value }));

/** Ticket mới có số thứ tự tăng dần theo server (thử lại nếu hai người tạo cùng lúc). */
async function createTicket(data) {
    for (let attempt = 0; attempt < 5; attempt++) {
        const last = await Ticket.findOne({ guildId: data.guildId }).sort({ number: -1 }).select('number').lean();
        try {
            return await Ticket.create({ ...data, number: (last?.number || 0) + 1 });
        } catch (err) {
            if (err.code !== 11000) throw err;
        }
    }
    throw new Error('Không cấp được số thứ tự ticket');
}

/** Bản nháp chờ người tạo chọn hướng (giữ trong bộ nhớ, tự hết hạn). */
const DRAFT_TTL_MS = 15 * 60 * 1000;
const drafts = new Map();
function newDraft(data) {
    const now = Date.now();
    for (const [k, d] of drafts) if (d.expires < now) drafts.delete(k);
    const id = Math.random().toString(36).slice(2, 10);
    drafts.set(id, { ...data, huongs: [], expires: now + DRAFT_TTL_MS });
    return id;
}

/** Màn chọn hướng (chỉ người tạo thấy): menu chọn 1–3 hướng + nút Gửi. */
function draftPanel(id, d) {
    const menu = new StringSelectMenuBuilder()
        .setCustomId(`accticket:pick:${id}`)
        .setPlaceholder('Chọn một hoặc nhiều hướng khám')
        .setMinValues(1).setMaxValues(KINDS.length)
        .addOptions(KINDS.map((k) => ({ label: k, value: k, default: d.huongs.includes(k) })));
    const send = new ButtonBuilder().setCustomId(`accticket:send:${id}`).setLabel('📨 Gửi ticket')
        .setStyle(ButtonStyle.Success).setDisabled(!d.huongs.length);
    const lines = [`🩺 **Ticket khám acc** · ${phaiOf(d.phai)}`, `**Hướng:** ${d.huongs.length ? d.huongs.join(' + ') : '*(chưa chọn)*'}`];
    if (d.ghichu) lines.push(`**Ghi chú:** ${d.ghichu}`);
    return {
        content: lines.join('\n'),
        components: [new ActionRowBuilder().addComponents(menu), new ActionRowBuilder().addComponents(send)],
    };
}

const taoticketCommand = {
    data: new SlashCommandBuilder()
        .setName('taoticket')
        .setDescription('🩺 Gửi ticket nhờ khám acc (chọn một hoặc nhiều hướng)')
        .addStringOption((o) => o.setName('phai').setDescription('Phái của acc').setRequired(true).addChoices(...phaiChoices))
        .addStringOption((o) => o.setName('ghichu').setDescription('Ghi chú, ví dụ: không động tới tài nguyên nào (không bắt buộc)').setRequired(false).setMaxLength(500)),

    async execute(interaction) {
        if (!interaction.guildId) return interaction.reply({ content: 'Lệnh này chỉ dùng trong server.', flags: EPHEMERAL });
        const draft = {
            userId: interaction.user.id,
            guildId: interaction.guildId,
            creatorName: getDisplayName(interaction),
            phai: interaction.options.getString('phai'),
            ghichu: (interaction.options.getString('ghichu') || '').trim(),
        };
        const id = newDraft(draft);
        await interaction.reply({ ...draftPanel(id, drafts.get(id)), flags: EPHEMERAL });
    },
};

/** Đăng ticket vào kênh ticket chung và trả lời người tạo. */
async function postTicket(interaction, d) {
    const channel = await interaction.client.channels.fetch(TICKET_CHANNEL_ID).catch(() => null);
    if (!channel?.send) return { content: '⚠️ Không tìm thấy kênh ticket (bot chưa vào kênh hoặc thiếu quyền xem).', components: [] };

    const ticket = await createTicket({
        guildId: d.guildId, creatorId: d.userId, creatorName: d.creatorName,
        phai: d.phai, loai: d.huongs[0], huongs: d.huongs, ghichu: d.ghichu,
    });
    try {
        const message = await channel.send(buildTicketCard(ticket, { logo: logoUrl(interaction.client) }));
        ticket.channelId = message.channelId ?? channel.id;
        ticket.messageId = message.id;
        await Ticket.updateOne({ _id: ticket._id }, { $set: { channelId: ticket.channelId, messageId: ticket.messageId } });
        return { content: `✅ Đã gửi ticket **#${ticket.number}**: ${ticketUrl(ticket)}`, components: [] };
    } catch (err) {
        console.error('❌ [Ticket] Không đăng được thẻ ticket:', err);
        await Ticket.updateOne({ _id: ticket._id }, { $set: { status: 'cancelled' } }).catch(() => {});
        return { content: '⚠️ Không đăng được ticket vào kênh ticket (bot thiếu quyền Gửi tin), ticket chưa được tạo.', components: [] };
    }
}

/** accticket:pick:<draft> (menu) và accticket:send:<draft> (nút Gửi). */
async function handleDraft(interaction, action, id) {
    const d = drafts.get(id);
    if (!d || d.expires < Date.now()) {
        drafts.delete(id);
        return interaction.update({ content: '⌛ Phiên tạo ticket đã hết hạn, hãy gõ lại `/taoticket`.', components: [] });
    }
    if (d.userId !== interaction.user.id) return interaction.reply({ content: 'Đây là ticket của người khác.', flags: EPHEMERAL });

    if (action === 'pick') {
        d.huongs = KINDS.filter((k) => interaction.values.includes(k));
        return interaction.update(draftPanel(id, d));
    }
    if (!d.huongs.length) return interaction.update(draftPanel(id, d));
    drafts.delete(id); // chống bấm Gửi hai lần
    await interaction.update({ content: '⏳ Đang gửi ticket…', components: [] });
    await interaction.editReply(await postTicket(interaction, d));
}

const xemticketCommand = {
    data: new SlashCommandBuilder()
        .setName('xemticket')
        .setDescription('📋 Xem danh sách ticket khám acc: ai nhận, ticket nào chưa có người nhận')
        .addStringOption((o) => o.setName('trangthai').setDescription('Lọc theo trạng thái (mặc định: tất cả)').setRequired(false)
            .addChoices(...Object.entries(VIEWS).map(([value, v]) => ({ name: v.label, value }))))
        .addUserOption((o) => o.setName('nguoinhan').setDescription('Chỉ xem ticket do người này nhận khám').setRequired(false))
        .addStringOption((o) => o.setName('phai').setDescription('Chỉ xem một phái').setRequired(false).addChoices(...phaiChoices))
        .addStringOption((o) => o.setName('huong').setDescription('Chỉ xem một hướng').setRequired(false).addChoices(...kindChoices)),

    async execute(interaction) {
        if (!interaction.guildId) return interaction.reply({ content: 'Lệnh này chỉ dùng trong server.', flags: EPHEMERAL });
        const viewKey = interaction.options.getString('trangthai') || 'tatca';
        const claimer = interaction.options.getUser('nguoinhan');
        const phai = interaction.options.getString('phai');
        const huong = interaction.options.getString('huong');

        const query = { guildId: interaction.guildId, status: { $in: VIEWS[viewKey].statuses } };
        if (claimer) query.claimerId = claimer.id;
        if (phai) query.phai = phai;
        if (huong) query.$or = [{ huongs: huong }, { loai: huong }]; // ticket cũ chỉ có `loai`

        // Đang mở: cũ nhất lên trước; đã xong: mới nhất lên trước
        const wantsDone = VIEWS[viewKey].statuses.includes('done');
        const openStatuses = VIEWS[viewKey].statuses.filter((x) => x !== 'done');
        const find = (statuses, sort) => Ticket.find({ ...query, status: { $in: statuses } }).sort({ number: sort }).limit(LIST_LIMIT).lean();
        const tickets = [
            ...(openStatuses.length ? await find(openStatuses, 1) : []),
            ...(wantsDone ? await find(['done'], -1) : []),
        ];
        const parts = [VIEWS[viewKey].label, claimer && `người nhận: ${claimer.username}`, phai && phaiOf(phai).replace(/<:\w+:\d+>\s*/, ''), huong].filter(Boolean);
        const card = buildListCard(tickets, { filterText: parts.join(' · '), logo: logoUrl(interaction.client), viewerId: interaction.user?.id });
        await interaction.reply({ ...card, flags: card.flags | EPHEMERAL });
    },
};

const canManage = (interaction) => isStaff(interaction); // ban quản trị: Đương Gia, Đường/Phó Đường Chủ, Trí Giả Cơ

/** Nhận khám từ menu trong /xemticket: nhận ticket đã chọn rồi cập nhật thẻ gốc trong kênh ticket. */
async function handleTake(interaction) {
    const reply = (content) => interaction.reply({ content, flags: EPHEMERAL });
    const id = interaction.values?.[0];
    const updated = await Ticket.findOneAndUpdate(
        { _id: id, status: 'open' },
        { $set: { status: 'claimed', claimerId: interaction.user.id, claimerName: getDisplayName(interaction), claimedAt: new Date() } },
        { new: true },
    ).lean().catch(() => null);
    if (!updated) return reply('⚠️ Ticket này đã có người nhận hoặc không còn nữa. Gõ lại `/xemticket` để xem danh sách mới.');

    // Đăng lại thẻ ở cuối kênh ticket (mới nhất) để mọi người thấy, xóa thẻ cũ; lỗi thì sửa thẻ cũ tại chỗ
    const card = buildTicketCard(updated, { logo: logoUrl(interaction.client) });
    try {
        const channel = await interaction.client.channels.fetch(updated.channelId);
        const old = await channel.messages.fetch(updated.messageId).catch(() => null);
        try {
            const message = await channel.send(card);
            updated.messageId = message.id;
            updated.channelId = message.channelId ?? channel.id;
            await Ticket.updateOne({ _id: updated._id }, { $set: { channelId: updated.channelId, messageId: updated.messageId } });
            await old?.delete().catch(() => old.edit(card).catch(() => {}));
        } catch (err) {
            console.error('⚠️ [Ticket] Không đăng lại được thẻ ticket:', err.message);
            await old?.edit(card);
        }
    } catch (err) {
        console.error('⚠️ [Ticket] Không cập nhật được thẻ ticket gốc:', err.message);
    }
    return reply(`🔧 Bạn đã nhận khám ticket **#${updated.number}**${ticketUrl(updated) ? `: ${ticketUrl(updated)}` : ''}`);
}

/** customId: accticket:<claim|release|done|cancel>:<ticketId> */
async function handleTicketButton(interaction) {
    const [, action, id] = interaction.customId.split(':');
    if (action === 'pick' || action === 'send') return handleDraft(interaction, action, id);
    if (action === 'take') return handleTake(interaction);
    const reply = (content) => interaction.reply({ content, flags: EPHEMERAL });
    const ticket = await Ticket.findById(id).lean().catch(() => null);
    if (!ticket) return reply('⚠️ Không tìm thấy ticket này.');

    const user = interaction.user;
    const isCreator = ticket.creatorId === user.id;
    const isClaimer = ticket.claimerId === user.id;
    const admin = canManage(interaction);
    let filter; let update;

    if (action === 'claim') {
        filter = { _id: id, status: 'open' };
        update = { status: 'claimed', claimerId: user.id, claimerName: getDisplayName(interaction), claimedAt: new Date() };
    } else if (action === 'release') {
        if (!isClaimer && !admin) return reply('Chỉ người đã nhận khám (hoặc quản trị) mới bỏ nhận được.');
        filter = { _id: id, status: 'claimed' };
        update = { status: 'open', claimerId: null, claimerName: null, claimedAt: null };
    } else if (action === 'done') {
        if (!isClaimer && !isCreator && !admin) return reply('Chỉ người khám, người tạo ticket hoặc quản trị mới đánh dấu xong được.');
        filter = { _id: id, status: 'claimed' };
        update = { status: 'done', doneAt: new Date() };
    } else if (action === 'cancel') {
        if (!isCreator && !admin) return reply('Chỉ người tạo ticket (hoặc quản trị) mới hủy được.');
        filter = { _id: id, status: { $in: ['open', 'claimed'] } };
        update = { status: 'cancelled' };
    } else {
        return;
    }

    const updated = await Ticket.findOneAndUpdate(filter, { $set: update }, { new: true }).lean();
    if (!updated) {
        // Có người thao tác trước: cập nhật thẻ theo trạng thái thật rồi báo
        const fresh = await Ticket.findById(id).lean();
        await interaction.update(buildTicketCard(fresh, { logo: logoUrl(interaction.client) }));
        return interaction.followUp({ content: '⚠️ Ticket vừa được cập nhật bởi người khác, thẻ đã được làm mới.', flags: EPHEMERAL });
    }
    const card = buildTicketCard(updated, { logo: logoUrl(interaction.client) });
    if (action === 'claim' && interaction.channel?.send) return bumpTicket(interaction, updated, card);
    await interaction.update(card);
}

/**
 * Vừa có người nhận khám: đăng lại thẻ ở cuối kênh (mới nhất) để mọi người thấy,
 * xóa thẻ cũ và lưu messageId mới. Gửi lỗi thì sửa tại chỗ như bình thường.
 */
async function bumpTicket(interaction, ticket, card) {
    await interaction.deferUpdate();
    let message;
    try {
        message = await interaction.channel.send(card);
    } catch (err) {
        console.error('❌ [Ticket] Không đăng lại được thẻ ticket:', err);
        return interaction.editReply(card);
    }
    const channelId = message.channelId ?? interaction.channel.id;
    await Ticket.updateOne({ _id: ticket._id }, { $set: { channelId, messageId: message.id } });
    await interaction.message?.delete().catch(() => interaction.editReply(card).catch(() => {}));
}

module.exports = {
    commands: [taoticketCommand, xemticketCommand],
    interactions: { accticket: handleTicketButton },
    _internals: { TICKET_CHANNEL_ID, drafts, createTicket, handleTicketButton, VIEWS },
};
