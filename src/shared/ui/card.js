/**
 * Thẻ tin nhắn theo phong cách web Thiên Thư Môn (Discord Components V2):
 * viền vàng / đỏ rượu, tiêu đề lớn kèm logo, đường kẻ chia khối, nút nằm trong thẻ.
 */
const {
    ContainerBuilder, SectionBuilder, TextDisplayBuilder, ThumbnailBuilder,
    SeparatorBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags,
} = require('discord.js');

const GOLD = 0xC8A04A;
const WINE = 0x9B1C31;
const MAX_TEXT = 3900; // Discord giới hạn 4000 ký tự cho toàn bộ chữ trong một tin
const DANGER_COLORS = new Set([0xE74C3C, WINE]);

/** Logo bang = biểu tượng server. */
function logoUrl(client) {
    if (process.env.LOGO_URL) return process.env.LOGO_URL;
    const guild = client?.guilds?.cache?.get(process.env.GUILD_ID) || client?.guilds?.cache?.first?.();
    return guild?.iconURL?.({ size: 256, extension: 'png' }) || null;
}

const text = (content) => new TextDisplayBuilder().setContent(content);

/** Cắt khối dài nhất cho tới khi tổng chữ nằm trong giới hạn. */
function fit(blocks) {
    const out = [...blocks];
    const total = () => out.reduce((n, b) => n + b.length, 0);
    while (total() > MAX_TEXT) {
        const i = out.reduce((best, b, j) => (b.length > out[best].length ? j : best), 0);
        out[i] = `${out[i].slice(0, Math.max(20, out[i].length - (total() - MAX_TEXT) - 1))}…`;
    }
    return out;
}

/**
 * @param {object} o  top: dòng trên cùng; title, subtitle, quote: phần đầu (cạnh logo);
 *   sections: các khối chữ; images: url ảnh; footer: dòng nhỏ cuối; rows: ActionRow; edit: đang sửa tin cũ
 */
function buildCard({ accent = GOLD, logo = null, top = '', title = '', subtitle = '', quote = '', sections = [], images = [], footer = '', rows = [], edit = false }) {
    const head = [title && `## ${title}`, subtitle && `-# ✦ ${subtitle}`, quote].filter(Boolean);
    const body = sections.filter(Boolean);
    const tail = footer ? [footer.split('\n').map((l) => `-# ${l}`).join('\n')] : [];
    const all = fit([...(top ? [top] : []), ...head, ...body, ...tail]);
    let i = 0;
    const takeText = (n) => all.slice(i, (i += n));

    const box = new ContainerBuilder().setAccentColor(accent);
    const line = () => box.addSeparatorComponents(new SeparatorBuilder());

    if (top) box.addTextDisplayComponents(text(takeText(1)[0]));
    const headText = takeText(head.length).map(text);
    if (headText.length && logo) {
        box.addSectionComponents(new SectionBuilder().addTextDisplayComponents(headText).setThumbnailAccessory(new ThumbnailBuilder().setURL(logo)));
    } else if (headText.length) {
        box.addTextDisplayComponents(headText);
    }
    const bodyText = takeText(body.length);
    if (bodyText.length || images.length) {
        line();
        if (bodyText.length) box.addTextDisplayComponents(bodyText.map(text));
        if (images.length) {
            box.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(images.map((url) => new MediaGalleryItemBuilder().setURL(url))));
        }
    }
    if (tail.length) {
        line();
        box.addTextDisplayComponents(text(takeText(1)[0]));
    }
    if (rows.length) box.addActionRowComponents(rows);

    return {
        flags: MessageFlags.IsComponentsV2,
        components: [box],
        allowedMentions: { parse: [] }, // chữ trong thẻ có tag thành viên cũng không ping
        ...(edit ? { content: null, embeds: [] } : {}),
    };
}

/** Toàn bộ chữ của một thẻ (đọc lại câu trả lời, kiểm tra). Nhận cả tin nhắn Discord. */
function cardText(message) {
    const walk = (c) => {
        const j = typeof c?.toJSON === 'function' ? c.toJSON() : c;
        if (!j) return [];
        return [...(typeof j.content === 'string' ? [j.content] : []), ...(j.components || []).flatMap(walk)];
    };
    return (message?.components || []).flatMap(walk).join('\n');
}

function embedSections(fields = []) {
    const out = [];
    let inline = [];
    const flush = () => {
        if (inline.length) out.push(inline.join('\n'));
        inline = [];
    };
    for (const f of fields) {
        const name = f.name.replace(/​/g, '').trim();
        if (f.inline && name && !f.value.includes('\n')) {
            inline.push(`**${name}** · ${f.value}`);
        } else {
            flush();
            out.push(name ? `### ${name}\n${f.value}` : f.value);
        }
    }
    flush();
    return out;
}

/** Chuyển payload kiểu cũ { content, embeds, components } thành thẻ. */
function cardFromPayload(payload, { logo = null, edit = false } = {}) {
    const p = typeof payload === 'string' ? { content: payload } : payload;
    const embed = p.embeds?.[0] ? (p.embeds[0].toJSON?.() ?? p.embeds[0]) : null;
    const rows = p.components || [];
    if (!embed) {
        return { ...buildCard({ logo, sections: [p.content], rows, edit }), ...(p.allowedMentions ? { allowedMentions: p.allowedMentions } : {}) };
    }
    const author = embed.author?.name || '';
    const unix = embed.timestamp ? Math.floor(Date.parse(embed.timestamp) / 1000) : null;
    return buildCard({
        accent: DANGER_COLORS.has(embed.color) ? WINE : GOLD,
        logo,
        top: p.content || '',
        title: (embed.title || author).trim(),
        subtitle: embed.title ? author : '',
        sections: [embed.description, ...embedSections(embed.fields)],
        images: embed.image?.url ? [embed.image.url] : [],
        footer: [embed.footer?.text, unix && `<t:${unix}:f>`].filter(Boolean).join(' · '),
        rows,
        edit,
    });
}

module.exports = { buildCard, cardFromPayload, cardText, logoUrl, GOLD, WINE, MAX_TEXT };
