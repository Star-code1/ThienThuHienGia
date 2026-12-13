/**
 * Đăng 3 bản hướng dẫn (docs/*.md) vào mục HDSD Discordbot, mỗi bản một thẻ tin nhắn:
 *   node scripts/post-guides.js           # chạy thử: kiểm tra độ dài và xem kênh, không ghi gì
 *   node scripts/post-guides.js --apply   # đăng (nếu bot đã có tin hướng dẫn trong kênh thì SỬA tin đó, không đăng trùng)
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { REST, Routes } = require('discord.js');
const { buildCard, GOLD, WINE } = require('../src/shared/ui/card');

const GUILD = '1438949107573063683';
const MAX_CHARS = 4000; // giới hạn chữ của một tin dạng thẻ
const GUIDES = [
    { file: 'huong-dan-du-hoc-sinh.md', channelId: '1581616822678192138', accent: 0x4FC3F7 }, // ┃du-học-sinh
    { file: 'huong-dan-bang-chung.md', channelId: '1581616903326015528', accent: GOLD },      // ┃bang-chúng
    { file: 'huong-dan-ban-quan-tri.md', channelId: '1581617025439236187', accent: WINE },    // ┃quản-trị
];

/** "# Tiêu đề", dòng *phụ đề*, rồi các khối bắt đầu bằng "### ". */
function parseGuide(markdown) {
    const text = markdown.replace(/\r\n/g, '\n').trim();
    const lines = text.split('\n');
    const title = lines[0].replace(/^#\s*/, '').trim();
    const rest = lines.slice(1).join('\n').trim();
    const sub = rest.match(/^\*(.+)\*\n/);
    const body = sub ? rest.slice(sub[0].length) : rest;
    const sections = body.split(/\n(?=### )/).map((s) => s.trim()).filter(Boolean);
    return { title, subtitle: sub ? sub[1] : '', sections };
}

const cardChars = (c) => [c.title && `## ${c.title}`, c.subtitle && `-# ✦ ${c.subtitle}`, ...c.sections].filter(Boolean).join('').length;

async function main() {
    const apply = process.argv.includes('--apply');
    const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
    const [bot, guild] = await Promise.all([rest.get(Routes.user('@me')), rest.get(Routes.guild(GUILD))]);
    const logo = guild.icon ? `https://cdn.discordapp.com/icons/${GUILD}/${guild.icon}.png?size=256` : null;

    for (const g of GUIDES) {
        const markdown = fs.readFileSync(path.join(__dirname, '..', 'docs', g.file), 'utf8');
        const guide = parseGuide(markdown);
        const chars = cardChars(guide);
        if (markdown.length >= MAX_CHARS || chars >= MAX_CHARS) throw new Error(`${g.file}: ${markdown.length} ký tự, phải dưới ${MAX_CHARS}`);

        const channel = await rest.get(Routes.channel(g.channelId));
        const payload = buildCard({ accent: g.accent, logo, title: guide.title, subtitle: guide.subtitle, sections: guide.sections });
        const recent = await rest.get(Routes.channelMessages(g.channelId), { query: new URLSearchParams({ limit: '50' }) });
        const existing = recent.find((m) => m.author.id === bot.id && JSON.stringify(m.components || []).includes(guide.title));
        console.log(`${g.file}: ${markdown.length} ký tự → #${channel.name} (${channel.id}) | ${existing ? `đã có tin ${existing.id} (sẽ sửa)` : 'chưa có tin (sẽ đăng mới)'} | ${recent.length} tin trong kênh`);

        if (!apply) continue;
        const sent = existing
            ? await rest.patch(Routes.channelMessage(g.channelId, existing.id), { body: payload })
            : await rest.post(Routes.channelMessages(g.channelId), { body: payload });
        console.log(`  ✅ ${existing ? 'Đã sửa' : 'Đã đăng'}: https://discord.com/channels/${GUILD}/${g.channelId}/${sent.id}`);
    }
    if (!apply) console.log('\n(Chạy thử, chưa đăng gì. Thêm --apply để đăng.)');
}

main().catch((e) => { console.error('❌', e.message); process.exit(1); });
