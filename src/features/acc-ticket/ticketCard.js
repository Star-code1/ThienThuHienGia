/** Thẻ hiển thị ticket khám acc và danh sách ticket (hàm thuần, dễ test). */
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { buildCard, GOLD, WINE } = require('../../shared/ui/card');
const { CLASSES } = require('../attendance/constants');

const KINDS = ['PVE', 'PVP', 'PUSH TRỤ'];
const MAX_PER_SECTION = 20;

const STATUS = {
    open: { icon: '🆕', label: 'Chưa có người nhận khám', color: GOLD },
    claimed: { icon: '🔧', label: 'Đang được khám', color: 0x4FC3F7 },
    done: { icon: '✅', label: 'Đã khám xong', color: 0x2ECC71 },
    cancelled: { icon: '🚫', label: 'Đã hủy', color: WINE },
};

const clip = (t, max) => (String(t).length <= max ? String(t) : String(t).slice(0, max - 1) + '…');
const unix = (d) => Math.floor(new Date(d || Date.now()).getTime() / 1000);

const phaiOf = (value) => {
    const c = CLASSES.find((x) => x.value === value);
    return c ? `${c.emoji} ${c.label}` : String(value);
};
/** Các hướng khám của ticket (ticket cũ chỉ có `loai`). */
const huongsOf = (t) => (t.huongs?.length ? t.huongs : [t.loai]).filter(Boolean);
const ticketUrl = (t) => (t.channelId && t.messageId ? `https://discord.com/channels/${t.guildId}/${t.channelId}/${t.messageId}` : null);

function buttonsFor(ticket) {
    const id = String(ticket._id);
    const btn = (action, label, style) => new ButtonBuilder().setCustomId(`accticket:${action}:${id}`).setLabel(label).setStyle(style);
    if (ticket.status === 'open') {
        return [new ActionRowBuilder().addComponents(btn('claim', '🔧 Nhận khám', ButtonStyle.Success), btn('cancel', 'Hủy', ButtonStyle.Danger))];
    }
    if (ticket.status === 'claimed') {
        return [new ActionRowBuilder().addComponents(
            btn('done', '✅ Khám xong', ButtonStyle.Success),
            btn('release', 'Bỏ nhận', ButtonStyle.Secondary),
            btn('cancel', 'Hủy', ButtonStyle.Danger),
        )];
    }
    return [];
}

function statusLine(t) {
    const s = STATUS[t.status];
    if (t.status === 'claimed') return `${s.icon} **${s.label}:** <@${t.claimerId}> · <t:${unix(t.claimedAt)}:R>`;
    if (t.status === 'done') return `${s.icon} **${s.label}** bởi <@${t.claimerId}> · <t:${unix(t.doneAt)}:R>`;
    return `${s.icon} **${s.label}**`;
}

function buildTicketCard(t, { logo = null } = {}) {
    const s = STATUS[t.status];
    return buildCard({
        accent: s.color,
        logo,
        title: `🩺 TICKET KHÁM ACC #${t.number}`,
        subtitle: `${t.creatorName || 'Thành viên'} gửi`,
        sections: [
            [`**Phái:** ${phaiOf(t.phai)}`, `**Hướng đi:** ${huongsOf(t).join(' + ')}`, `**Ghi chú:** ${t.ghichu ? clip(t.ghichu, 500) : '*(không có)*'}`].join('\n'),
            statusLine(t),
        ],
        rows: buttonsFor(t),
    });
}

function listLine(t) {
    const link = ticketUrl(t);
    const head = link ? `[#${t.number}](${link})` : `#${t.number}`;
    const owner = t.status === 'claimed' ? ` → 🔧 <@${t.claimerId}>` : '';
    const note = t.ghichu ? `\n-# ${clip(t.ghichu.replace(/\s+/g, ' '), 60)}` : '';
    return `• ${head} · ${phaiOf(t.phai)} · **${huongsOf(t).join(' + ')}** · <@${t.creatorId}>${owner}${note}`;
}

/** Danh sách ticket chia nhóm: chưa có người nhận / đang khám / đã xong. */
function buildListCard(tickets, { filterText = '', logo = null } = {}) {
    const groups = ['open', 'claimed', 'done'].map((status) => ({ status, items: tickets.filter((t) => t.status === status) })).filter((g) => g.items.length);
    const sections = groups.map(({ status, items }) => {
        const s = STATUS[status];
        const shown = items.slice(0, MAX_PER_SECTION).map(listLine).join('\n');
        const more = items.length > MAX_PER_SECTION ? `\n-# … và ${items.length - MAX_PER_SECTION} ticket nữa` : '';
        return `### ${s.icon} ${s.label.toUpperCase()} (${items.length})\n${shown}${more}`;
    });
    const unclaimed = tickets.filter((t) => t.status === 'open').length;
    return buildCard({
        accent: unclaimed ? GOLD : 0x2ECC71,
        logo,
        title: '🩺 DANH SÁCH TICKET KHÁM ACC',
        subtitle: filterText || 'Đang mở',
        sections: sections.length ? sections : ['Không có ticket nào.'],
        footer: `${tickets.length} ticket${unclaimed ? ` · ${unclaimed} chưa có người nhận` : ''}`,
    });
}

module.exports = { KINDS, huongsOf, STATUS, phaiOf, ticketUrl, buttonsFor, buildTicketCard, buildListCard, listLine };
