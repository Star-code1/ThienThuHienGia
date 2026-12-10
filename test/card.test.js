const test = require('node:test');
const assert = require('node:assert');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { buildCard, cardFromPayload, cardText, GOLD, WINE, MAX_TEXT } = require('../src/shared/ui/card');
const { VOICE_CHANNELS } = require('../src/shared/voiceChannels');

const row = () => new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('x').setLabel('X').setStyle(ButtonStyle.Primary));
const container = (m) => m.components[0].toJSON();

test('thẻ: cờ Components V2, viền vàng, không ping ai, nút nằm trong thẻ', () => {
    const m = buildCard({ title: 'T', subtitle: 's', sections: ['nội dung'], footer: 'cuối', rows: [row()], logo: 'https://x/logo.png' });
    assert.strictEqual(m.flags, MessageFlags.IsComponentsV2);
    assert.deepStrictEqual(m.allowedMentions, { parse: [] });
    assert.strictEqual(m.content, undefined);
    assert.strictEqual(container(m).accent_color, GOLD);
    assert.strictEqual(container(m).components.at(-1).type, 1, 'ActionRow ở cuối');
    assert.match(cardText(m), /## T[\s\S]*nội dung[\s\S]*cuối/);
});

test('sửa tin cũ: xoá content và embed cũ', () => {
    const m = buildCard({ title: 'T', edit: true });
    assert.strictEqual(m.content, null);
    assert.deepStrictEqual(m.embeds, []);
});

test('cắt bớt để không vượt giới hạn chữ của Discord', () => {
    const m = buildCard({ title: 'T', sections: ['a'.repeat(5000), 'b'.repeat(2000)], footer: 'f' });
    assert.ok(cardText(m).length <= 4000, String(cardText(m).length));
    assert.ok(MAX_TEXT < 4000);
});

test('chuyển embed thông báo thành thẻ: giữ tiêu đề, mô tả, field, nút', () => {
    const embed = new EmbedBuilder().setColor(0xE74C3C).setAuthor({ name: 'Tác giả' }).setTitle('Tiêu đề').setDescription('Mô tả')
        .addFields({ name: '🗓️ Ngày', value: '12/12', inline: true }, { name: '🕗 Giờ', value: '20:00', inline: true }, { name: 'Đồng đội', value: 'A\nB' })
        .setFooter({ text: 'Chân' }).setTimestamp(new Date('2026-12-10T00:00:00Z'));
    const m = cardFromPayload({ content: '🔔 Cập nhật', embeds: [embed], components: [row()] });
    const text = cardText(m);
    for (const s of ['🔔 Cập nhật', '## Tiêu đề', 'Tác giả', 'Mô tả', '🗓️ Ngày', '12/12', '20:00', 'Đồng đội', 'A\nB', 'Chân', '<t:1796860800:f>']) assert.ok(text.includes(s), s);
    assert.strictEqual(container(m).accent_color, WINE, 'tin cảnh báo dùng đỏ rượu');
});

test('tin chỉ có chữ cũng thành thẻ', () => {
    assert.match(cardText(cardFromPayload({ content: 'xin chào' })), /xin chào/);
});

test('link voice là link kênh mới', () => {
    assert.deepStrictEqual(VOICE_CHANNELS.map((v) => v.url.split('/').pop()), ['1551450503592808538', '1551450574690721832', '1551450712775335987', '1551450640041906246']);
    assert.ok(VOICE_CHANNELS.every((v) => v.url.startsWith('https://discord.com/channels/1438949107573063683/')));
});
