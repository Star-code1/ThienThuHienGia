/**
 * Chào người mới vào server (thay bot Sapphire đã bị gỡ). Chào chung cho cả Du học sinh và người
 * muốn vào bang, rồi hướng người vào bang qua kênh chọn-phái để ghi danh (nộp đơn gia nhập).
 * Có form quy định nên chỉ chào sau khi họ đồng ý xong (không chào người bỏ dở giữa chừng).
 */
const { Events } = require('discord.js');
const { buildCard, GOLD } = require('../../shared/ui/card');

const WELCOME_CHANNEL_ID = '1438964283609190574'; // ╭chào-mừng
const APPLY_CHANNEL_ID = '1439920665036849172';   // ┃chọn-phái: nơi đặt nút nộp đơn gia nhập
const REWELCOME_COOLDOWN_MS = 60 * 60 * 1000;     // thoát vào lại liên tục không bị chào lặp

const recent = new Map(); // userId -> thời điểm chào gần nhất
const awaiting = new Set(); // người đang chờ xác minh (sự kiện cập nhật không phải lúc nào cũng có trạng thái cũ)

function buildWelcome(member) {
    const id = member.id ?? member.user?.id;
    const card = buildCard({
        accent: GOLD,
        logo: member.user?.displayAvatarURL?.({ size: 256, extension: 'png' }) || null,
        title: '🎉 CHÀO MỪNG ĐẾN VỚI THIÊN THƯ MÔN',
        subtitle: 'Giang hồ rộng mở',
        sections: [
            `Chào mừng <@${id}> đến với **Thiên Thư Môn** – nơi chữ nghĩa hóa thành võ đạo, tâm sáng dẫn đường giang hồ. Từ nay, chúng ta chung chí hướng, đồng hành luyện đạo.`,
            [
                `• 🏯 **Nếu bạn là Bang Chúng:** ghé <#${APPLY_CHANNEL_ID}> bấm **📝 Nộp đơn gia nhập** để ghi danh, ban quản trị sẽ xét duyệt.`,
                '• 🎒 **Nếu bạn là Du học sinh:** cứ thoải mái giao lưu, vui chơi cùng anh em nhé!',
                '• Đổi biệt danh thành tên Ingame để mọi người dễ nhận biết bạn hơn!',
            ].join('\n'),
        ],
    });
    return { ...card, allowedMentions: { users: [id] } }; // chỉ tag người mới
}

async function welcome(member) {
    if (member.user?.bot) return;
    const last = recent.get(member.id);
    if (last && Date.now() - last < REWELCOME_COOLDOWN_MS) return;
    recent.set(member.id, Date.now());
    try {
        const channel = await member.client.channels.fetch(WELCOME_CHANNEL_ID);
        await channel.send(buildWelcome(member));
    } catch (err) {
        recent.delete(member.id);
        console.warn('[Welcome] Không gửi được tin chào mừng:', err.message);
    }
}

const events = [
    // Vào thẳng (không cần xác minh)
    { name: Events.GuildMemberAdd, once: false, async execute(member) { if (member.pending) awaiting.add(member.id); else await welcome(member); } },
    // Vừa đồng ý form quy định xong
    { name: Events.GuildMemberUpdate, once: false, async execute(oldMember, newMember) {
        const wasPending = oldMember?.pending === true || awaiting.has(newMember.id);
        if (wasPending && newMember.pending === false) { awaiting.delete(newMember.id); await welcome(newMember); }
    } },
];

module.exports = { events, buildWelcome, welcome, WELCOME_CHANNEL_ID, APPLY_CHANNEL_ID, _recent: recent, _awaiting: awaiting };
