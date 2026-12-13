/**
 * /taotran — tạo bài đăng trận (Bang chiến / Scrim) trong kênh diễn đàn.
 * /themvideo — gửi link YouTube vào một bài đăng đã có (chọn từ danh sách).
 */
const { SlashCommandBuilder, ChannelFlags } = require('discord.js');
const { STAFF_COMMAND_PERMISSION, isStaff, requireStaff } = require('../../shared/staff');
const { DEFAULT_TEAM, clip, squash, parseDate, buildTitle, parseYoutube } = require('./helpers');

const BAI_TRAN_CHANNEL_ID = '1567164714734067732';
const KINDS = ['BANG CHIẾN', 'SCRIM'];
const NO_MENTIONS = { parse: [] };
const LIST_CACHE_MS = 15 * 1000;
const MAX_CHOICES = 25;

const idNum = (id) => BigInt(id);
let listCache = { at: 0, posts: [] };

async function getForum(client) {
    const channel = await client.channels.fetch(BAI_TRAN_CHANNEL_ID).catch(() => null);
    return channel?.threads ? channel : null;
}

/** Các bài đăng của kênh (đang mở + đã lưu trữ), mới nhất trước. */
async function listPosts(client) {
    if (Date.now() - listCache.at < LIST_CACHE_MS) return listCache.posts;
    const forum = await getForum(client);
    if (!forum) return [];
    const [active, archived] = await Promise.all([
        forum.threads.fetchActive().catch(() => null),
        forum.threads.fetchArchived({ type: 'public', limit: 100 }).catch(() => null),
    ]);
    const all = new Map();
    for (const t of [...(active?.threads?.values() || []), ...(archived?.threads?.values() || [])]) {
        if (t.parentId === BAI_TRAN_CHANNEL_ID) all.set(t.id, t);
    }
    const posts = [...all.values()].sort((a, b) => (idNum(b.id) > idNum(a.id) ? 1 : -1));
    listCache = { at: Date.now(), posts };
    return posts;
}

/** Gắn tag trùng tên với loại trận (BANG CHIẾN / SCRIM); diễn đàn bắt buộc tag mà không có tag khớp thì lấy tag đầu. */
function pickTags(forum, kind) {
    const tags = forum.availableTags || [];
    const match = tags.find((t) => squash(t.name).toUpperCase() === kind);
    if (match) return [match];
    return forum.flags?.has?.(ChannelFlags.RequireTag) ? tags.slice(0, 1) : [];
}

const taotranCommand = {
    data: new SlashCommandBuilder()
        .setName('taotran')
        .setDescription('🏟️ Tạo bài đăng trận Bang chiến / Scrim trong kênh diễn đàn')
        .setDefaultMemberPermissions(STAFF_COMMAND_PERMISSION)
        .addStringOption((o) => o.setName('ngay').setDescription('Ngày thi đấu DD/MM/YYYY, ví dụ 21/11/2026').setRequired(true).setMaxLength(10))
        .addStringOption((o) => o.setName('loai').setDescription('Loại trận').setRequired(true)
            .addChoices(...KINDS.map((k) => ({ name: k, value: k }))))
        .addStringOption((o) => o.setName('doi2').setDescription('Tên đối thủ').setRequired(true).setMaxLength(40))
        .addStringOption((o) => o.setName('doi1').setDescription(`Đội nhà (bỏ trống = ${DEFAULT_TEAM})`).setRequired(false).setMaxLength(40)),

    async execute(interaction) {
        if (!(await requireStaff(interaction))) return;
        const date = parseDate(interaction.options.getString('ngay'));
        if (!date) return interaction.reply({ content: '⚠️ Ngày không hợp lệ, nhập dạng DD/MM/YYYY (ví dụ 21/11/2026).', flags: 64 });
        const team2 = squash(interaction.options.getString('doi2'));
        if (!team2) return interaction.reply({ content: '⚠️ Cần nhập tên đối thủ.', flags: 64 });
        const kind = interaction.options.getString('loai');
        const team1 = squash(interaction.options.getString('doi1')) || DEFAULT_TEAM;

        await interaction.deferReply({ flags: 64 });
        const forum = await getForum(interaction.client);
        if (!forum) return interaction.editReply('⚠️ Không tìm thấy kênh diễn đàn (bot chưa vào kênh hoặc thiếu quyền xem).');

        const title = buildTitle({ date, kind, team1, team2 });
        const tags = pickTags(forum, kind);
        try {
            const thread = await forum.threads.create({
                name: title,
                message: {
                    content: `🏟️ **${kind}** · ${date}\n**${team1}** ⚔️ **${team2}**\n\n🎬 Video / link trận đấu sẽ được thêm vào bài này bằng lệnh \`/themvideo\`.`,
                    allowedMentions: NO_MENTIONS,
                },
                ...(tags?.length ? { appliedTags: tags.map((t) => t.id) } : {}),
            });
            listCache.at = 0;
            await interaction.editReply(`✅ Đã tạo bài: ${thread.url}`);
        } catch (err) {
            console.error('❌ [TaoTran] Tạo bài lỗi:', err);
            await interaction.editReply('⚠️ Không tạo được bài (kiểm tra quyền Tạo bài viết / Gửi tin trong kênh diễn đàn).');
        }
    },
};

const themvideoCommand = {
    data: new SlashCommandBuilder()
        .setName('themvideo')
        .setDescription('🎬 Gửi link YouTube vào một bài đăng trận')
        .setDefaultMemberPermissions(STAFF_COMMAND_PERMISSION)
        .addStringOption((o) => o.setName('baidang').setDescription('Chọn bài đăng trong danh sách').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('link').setDescription('Link YouTube').setRequired(true).setMaxLength(300))
        .addStringOption((o) => o.setName('ghichu').setDescription('Ghi chú cho video (không bắt buộc)').setRequired(false).setMaxLength(200)),

    async autocomplete(interaction) {
        if (!isStaff(interaction)) return interaction.respond([]);
        const query = squash(interaction.options.getFocused()).toLowerCase();
        const posts = await listPosts(interaction.client);
        const choices = posts
            .filter((t) => !query || t.name.toLowerCase().includes(query))
            .slice(0, MAX_CHOICES)
            .map((t) => ({ name: clip(t.name, 100), value: t.id }));
        await interaction.respond(choices);
    },

    async execute(interaction) {
        if (!(await requireStaff(interaction))) return;
        const url = parseYoutube(interaction.options.getString('link'));
        if (!url) return interaction.reply({ content: '⚠️ Đây không phải link YouTube hợp lệ.', flags: 64 });
        const note = squash(interaction.options.getString('ghichu'));

        await interaction.deferReply({ flags: 64 });
        const id = interaction.options.getString('baidang');
        const thread = /^\d{17,20}$/.test(id) ? await interaction.client.channels.fetch(id).catch(() => null) : null;
        if (!thread || thread.parentId !== BAI_TRAN_CHANNEL_ID) {
            return interaction.editReply('⚠️ Hãy chọn bài đăng từ danh sách gợi ý (không tự gõ tay).');
        }
        if (thread.locked) return interaction.editReply('⚠️ Bài đăng này đã bị khóa, không gửi thêm được.');

        try {
            await thread.send({
                content: `🎬 ${note ? `**${note}**\n` : ''}${url}\n-# Thêm bởi <@${interaction.user.id}>`,
                allowedMentions: NO_MENTIONS,
            });
            await interaction.editReply(`✅ Đã gửi video vào: ${thread.url}`);
        } catch (err) {
            console.error('❌ [ThemVideo] Gửi lỗi:', err);
            await interaction.editReply('⚠️ Không gửi được vào bài đăng (kiểm tra quyền Gửi tin trong bài viết).');
        }
    },
};

module.exports = {
    commands: [taotranCommand, themvideoCommand],
    interactions: {},
    _internals: { listPosts, pickTags, BAI_TRAN_CHANNEL_ID, resetCache: () => { listCache = { at: 0, posts: [] }; } },
};
