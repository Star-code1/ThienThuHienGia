/** Thẻ hiển thị ticket khám acc và danh sách ticket (hàm thuần, dễ test). */
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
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

/** Menu nhận khám ngay trong danh sách: các ticket chưa có người nhận (tối đa 25). */
function takeMenu(tickets) {
    const open = tickets.filter((t) => t.status === 'open').slice(0, 25);
    if (!open.length) return [];
    const plain = (v) => { const c = CLASSES.find((x) => x.value === v); return c ? c.label : String(v); };
    const menu = new StringSelectMenuBuilder()
        .setCustomId('accticket:take:list')
        .setPlaceholder('🔧 Nhận khám một ticket chưa có người nhận')
        .addOptions(open.map((t) => {
            const o = { label: clip(`#${t.number} · ${plain(t.phai)} · ${huongsOf(t).join(' + ')}`, 100), value: String(t._id) };
            if (t.ghichu) o.description = clip(t.ghichu.replace(/\s+/g, ' '), 100);
            return o;
        }));
    return [new ActionRowBuilder().addComponents(menu)];
}

/** Phần riêng cho người xem: ticket mình đang nhận khám và ticket mình đã gửi (còn mở). */
function mineSections(tickets, viewerId) {
    const block = (title, items) => {
        if (!items.length) return null;
        const lines = items.slice(0, MAX_PER_SECTION).map((t) => {
            const link = ticketUrl(t);
            const owner = t.status === 'claimed' ? (t.claimerId === viewerId ? ' · 🔧 bạn đang khám' : ` · 🔧 <@${t.claimerId}> đang khám`) : ' · 🆕 chưa có người nhận';
            return `• ${link ? `[#${t.number}](${link})` : `#${t.number}`} · ${phaiOf(t.phai)} · **${huongsOf(t).join(' + ')}**${owner}`;
        });
        const more = items.length > MAX_PER_SECTION ? `\n-# … và ${items.length - MAX_PER_SECTION} ticket nữa` : '';
        return `### ${title} (${items.length})\n${lines.join('\n')}${more}`;
    };
    const claiming = tickets.filter((t) => t.status === 'claimed' && t.claimerId === viewerId);
    const sent = tickets.filter((t) => ['open', 'claimed'].includes(t.status) && t.creatorId === viewerId);
    return [block('🔧 BẠN ĐANG NHẬN KHÁM', claiming), block('📨 BẠN ĐÃ GỬI', sent)].filter(Boolean);
}

/** Danh sách ticket chia nhóm: chưa có người nhận / đang khám / đã xong. */
function buildListCard(tickets, { filterText = '', logo = null, viewerId = null } = {}) {
    const groups = ['open', 'claimed', 'done'].map((status) => ({ status, items: tickets.filter((t) => t.status === status) })).filter((g) => g.items.length);
    const sections = groups.map(({ status, items }) => {
        const s = STATUS[status];
        const shown = items.slice(0, MAX_PER_SECTION).map(listLine).join('\n');
        const more = items.length > MAX_PER_SECTION ? `\n-# … và ${items.length - MAX_PER_SECTION} ticket nữa` : '';
        return `### ${s.icon} ${s.label.toUpperCase()} (${items.length})\n${shown}${more}`;
    });
    const mine = viewerId ? mineSections(tickets, viewerId) : [];
    const unclaimed = tickets.filter((t) => t.status === 'open').length;
    return buildCard({
        accent: unclaimed ? GOLD : 0x2ECC71,
        logo,
        title: '🩺 DANH SÁCH TICKET KHÁM ACC',
        subtitle: filterText || 'Đang mở',
        sections: sections.length ? [...mine, ...sections] : ['Không có ticket nào.'],
        rows: takeMenu(tickets),
        footer: `${tickets.length} ticket${unclaimed ? ` · ${unclaimed} chưa có người nhận` : ''}`,
    });
}

module.exports = { KINDS, huongsOf, STATUS, phaiOf, ticketUrl, buttonsFor, buildTicketCard, buildListCard, listLine };
