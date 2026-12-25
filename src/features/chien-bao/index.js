/**
 * /chienbao — đọc ảnh tổng kết Bang chiến bằng AI, viết bài Chiến Báo và đăng vào kênh Chiến Báo
 * (kênh diễn đàn: mỗi bài là một chủ đề; kênh chữ: đăng thành các tin liên tiếp).
 */
const { SlashCommandBuilder, AttachmentBuilder, ChannelType, ChannelFlags } = require('discord.js');
const { STAFF_COMMAND_PERMISSION, requireStaff } = require('../../shared/staff');
const { callMultiProviderAI } = require('../../services/aiProviders');
const { loadImages } = require('../ai-chat/images');
const { SYSTEM_PROMPT } = require('./prompt');
const { ensureVietnamese } = require('./review');
const { extractResult, saveMatchRecord } = require('./matchRecord');
const { cropHalves, toDataUrl, parseReport, normalizeTitle, splitChunks, clip, THREAD_NAME_MAX } = require('./report');

const CHIENBAO_CHANNEL_ID = '1443807812085092453';
const MAX_MATCHES = 2;
const AI_OPTIONS = {
    temperature: 0.4, // khóa chặt độ chính xác số liệu và tên nhân vật
    maxTokens: 4000,
    deadlineMs: 150000,
    requestTimeoutMs: 120000,
    hedgeDelayMs: 100000, // đọc ảnh + viết bài dài rất lâu, đừng gọi song song model dự phòng quá sớm
};
const NO_MENTIONS = { parse: [] };

let running = false;

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

function buildUserPrompt({ date, matches, cropped, note }) {
    const dateLine = date ? `Ngày thi đấu: ${date}.` : 'Không có ngày thi đấu, hãy ghi "BANG CHIẾN" trong tiêu đề.';
    const what = cropped
        ? `ảnh đã cắt đôi (Trái -> Phải) của ${matches} trận (${matches * 2} ảnh, theo đúng thứ tự: trái trận 1, phải trận 1${matches > 1 ? ', trái trận 2, phải trận 2' : ''})`
        : `ảnh đầy đủ của ${matches} trận`;
    const noteLine = note ? ` Ghi chú bối cảnh từ quản trị (dùng làm cảm hứng cho bài, không bịa thêm): ${note}.` : '';
    return `${dateLine}${noteLine} Dưới đây là ${what}:`;
}

/** Đăng bài: tiêu đề + ảnh gốc ở tin đầu, phần còn lại nối tiếp. Trả về link bài. */
async function postReport(channel, { title, body, files }) {
    const isForum = channel.type === ChannelType.GuildForum || channel.type === ChannelType.GuildMedia;

    if (isForum) {
        const chunks = splitChunks(body);
        const required = channel.flags?.has?.(ChannelFlags.RequireTag) ? channel.availableTags?.slice(0, 1) : [];
        const thread = await channel.threads.create({
            name: clip(title, THREAD_NAME_MAX),
            message: { content: chunks[0] || title, files, allowedMentions: NO_MENTIONS },
            ...(required?.length ? { appliedTags: required.map((t) => t.id) } : {}),
        });
        for (const chunk of chunks.slice(1)) await thread.send({ content: chunk, allowedMentions: NO_MENTIONS });
        return thread.url;
    }

    if (!channel.isTextBased?.() || !channel.send) throw new Error('Kênh Chiến Báo không đăng bài được');
    const chunks = splitChunks(`# ${title}\n\n${body}`);
    const first = await channel.send({ content: chunks[0], files, allowedMentions: NO_MENTIONS });
    for (const chunk of chunks.slice(1)) await channel.send({ content: chunk, allowedMentions: NO_MENTIONS });
    return first.url;
}

const chienbaoCommand = {
    data: new SlashCommandBuilder()
        .setName('chienbao')
        .setDescription('📜 Sử Quan đọc ảnh tổng kết Bang chiến và đăng bài Chiến Báo')
        .setDefaultMemberPermissions(STAFF_COMMAND_PERMISSION)
        .addAttachmentOption((o) => o.setName('anh1').setDescription('Ảnh tổng kết trận 1').setRequired(true))
        .addAttachmentOption((o) => o.setName('anh2').setDescription('Ảnh tổng kết trận 2 (nếu có)').setRequired(false))
        .addStringOption((o) => o.setName('ngay').setDescription('Ngày thi đấu, ví dụ 19/12 (không bắt buộc)').setRequired(false).setMaxLength(20))
        .addStringOption((o) => o.setName('ghichu').setDescription('Bối cảnh cho bài viết, ví dụ: trận "Đại chiến Làng Lá" (không bắt buộc)').setRequired(false).setMaxLength(300)),

    async execute(interaction) {
        if (!(await requireStaff(interaction))) return;
        if (running) {
            return interaction.reply({ content: '⏳ Sử Quan đang viết một bài Chiến Báo khác, đạo hữu chờ chút nhé.', flags: 64 });
        }
        const attachments = ['anh1', 'anh2'].map((n) => interaction.options.getAttachment(n)).filter(Boolean);
        const valid = attachments.filter((a) => IMAGE_TYPES.includes(String(a.contentType || '').split(';')[0]) && (a.size || 0) <= 8 * 1024 * 1024);
        if (valid.length !== attachments.length) {
            return interaction.reply({ content: '⚠️ Chỉ nhận ảnh PNG, JPG, WEBP tối đa 8MB.', flags: 64 });
        }

        running = true;
        try {
            await interaction.deferReply({ flags: 64 });
            const date = interaction.options.getString('ngay')?.trim() || '';
            const note = interaction.options.getString('ghichu')?.trim() || '';

            const channel = await interaction.client.channels.fetch(CHIENBAO_CHANNEL_ID).catch(() => null);
            if (!channel) return interaction.editReply('⚠️ Không tìm thấy kênh Chiến Báo (bot chưa vào kênh hoặc thiếu quyền xem).');

            await interaction.editReply('📜 Sử Quan đang đọc ảnh và soạn Chiến Báo, đạo hữu đợi chút (khoảng 30–60 giây)…');

            const originals = await loadImages(valid).catch((e) => { console.warn('[ChienBao] Lỗi tải ảnh:', e.message); return null; });
            if (!originals) return interaction.editReply('⚠️ Không tải được ảnh, đạo hữu gửi lại giúp nhé.');

            // Cắt đôi từng ảnh; nếu có ảnh nào không cắt được thì dùng ảnh gốc cho cả bài
            const halves = await Promise.all(originals.map((img) => cropHalves(img.buffer)));
            const cropped = halves.every(Boolean);
            const aiImages = cropped ? halves.flat().map((b) => toDataUrl(b)) : originals.map((img) => img.dataUrl);

            let raw;
            try {
                raw = await callMultiProviderAI({
                    systemPrompt: SYSTEM_PROMPT,
                    userPrompt: buildUserPrompt({ date, matches: Math.min(originals.length, MAX_MATCHES), cropped, note }),
                    images: aiImages,
                    ...AI_OPTIONS,
                });
            } catch (err) {
                console.error('❌ [ChienBao] AI lỗi:', err.message, err.details || '');
                return interaction.editReply('⚠️ Sử Quan chưa viết được bài (AI đang bận hoặc lỗi), đạo hữu thử lại sau ít phút nhé.');
            }

            // Bước cuối: rà soát để toàn bài là tiếng Việt (không lẫn chữ Trung/Nhật/Hàn)
            const outcome = extractResult(raw);
            raw = await ensureVietnamese(outcome.text);
            const parsed = parseReport(raw);
            const title = normalizeTitle(parsed.title, date);
            const body = parsed.body;
            // Đính kèm ảnh gốc theo đúng thứ tự gửi vào (ảnh quá giới hạn tải lên của Discord thì bỏ qua)
            const files = originals.filter((img) => img.show).map((img) => new AttachmentBuilder(img.buffer, { name: img.fileName }));

            let url;
            try {
                url = await postReport(channel, { title, body, files });
            } catch (err) {
                console.error('❌ [ChienBao] Đăng bài lỗi:', err);
                return interaction.editReply('⚠️ Soạn xong nhưng bot không đăng được vào kênh Chiến Báo (kiểm tra quyền Gửi tin / Tạo bài viết / Đính kèm tệp).');
            }

            // Lưu lên web; lỗi ở đây không ảnh hưởng bài đã đăng
            let saved = true;
            try {
                await saveMatchRecord({
                    title, body, url, date,
                    result: outcome.result,
                    author: {
                        discordId: interaction.user.id,
                        name: interaction.member?.displayName || interaction.user.username,
                        avatar: interaction.user.displayAvatarURL?.() || '',
                    },
                });
            } catch (err) {
                saved = false;
                console.error('❌ [ChienBao] Không lưu được vào Dữ Liệu Trận Đấu:', err.message);
            }
            await interaction.editReply(`✅ Chiến Báo đã đăng: ${url}\n${saved ? '📚 Đã lưu vào trang Dữ Liệu Trận Đấu trên web.' : '⚠️ Chưa lưu được vào trang Dữ Liệu Trận Đấu trên web.'}`);
        } finally {
            running = false;
        }
    },
};

module.exports = {
    commands: [chienbaoCommand],
    interactions: {},
    // Để test
    _internals: { postReport, buildUserPrompt, CHIENBAO_CHANNEL_ID },
};
