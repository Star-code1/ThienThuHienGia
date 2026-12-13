const test = require('node:test');
const assert = require('node:assert');
const { ChannelType } = require('discord.js');
const { normalizeTitle, parseReport, splitChunks, cropHalves } = require('../src/features/chien-bao/report');
const { _internals } = require('../src/features/chien-bao');

test('parseReport: dòng # đầu tiên là tiêu đề, nội dung bắt đầu từ câu dẫn dắt', () => {
    const r = parseReport('# 🔥 [CHIẾN BÁO 19/12] THIÊN THƯ MÔN: THẮNG LỚN 🔥\n\nCâu dẫn dắt.\n\n---\n\n### Phần 2');
    assert.strictEqual(r.title, '🔥 [CHIẾN BÁO 19/12] THIÊN THƯ MÔN: THẮNG LỚN 🔥');
    assert.ok(r.body.startsWith('Câu dẫn dắt.'));
    assert.ok(!r.body.includes('THẮNG LỚN'));
});

test('parseReport: bỏ khối code bao ngoài, không có tiêu đề thì dùng tiêu đề mặc định', () => {
    assert.strictEqual(parseReport('```markdown\n# Tiêu đề\nNội dung\n```').title, 'Tiêu đề');
    const r = parseReport('Chỉ có nội dung');
    assert.strictEqual(r.hasTitle, false);
    assert.strictEqual(r.body, 'Chỉ có nội dung');
});

test('splitChunks: mỗi tin không quá giới hạn và không mất chữ', () => {
    const text = Array.from({ length: 60 }, (_, i) => `Dòng số ${i} ${'x'.repeat(60)}`).join('\n') + `\n---\n${'y'.repeat(2500)}`;
    const chunks = splitChunks(text, 1900);
    assert.ok(chunks.length > 1);
    assert.ok(chunks.every((c) => c.length <= 1900));
    assert.strictEqual(chunks.join('').replace(/[\s-]/g, ''), text.replace(/[\s-]/g, ''));
});

test('splitChunks: bài ngắn giữ nguyên một tin', () => {
    assert.deepStrictEqual(splitChunks('a\n\n---\n\nb'), ['a\n\n---\n\nb']);
});

test('cropHalves: ra hai nửa gối nhau (0-45% và 42-100%)', async () => {
    const sharp = require('sharp');
    const img = await sharp({ create: { width: 1000, height: 400, channels: 3, background: '#888' } }).png().toBuffer();
    const [left, right] = await cropHalves(img);
    assert.strictEqual((await sharp(left).metadata()).width, 450);
    assert.strictEqual((await sharp(right).metadata()).width, 580);
    assert.strictEqual((await sharp(right).metadata()).height, 400);
});

test('cropHalves: ảnh hỏng thì trả null để dùng ảnh gốc', async () => {
    assert.strictEqual(await cropHalves(Buffer.from('không phải ảnh')), null);
});

test('buildUserPrompt: nêu ngày và thứ tự ảnh', () => {
    const p = _internals.buildUserPrompt({ date: '19/12', matches: 2, cropped: true });
    assert.match(p, /19\/12/);
    assert.match(p, /4 ảnh/);
    assert.match(_internals.buildUserPrompt({ date: '', matches: 1, cropped: false }), /BANG CHIẾN/);
});

test('postReport: kênh diễn đàn -> tạo bài có tiêu đề, ảnh ở tin đầu, phần còn lại nối tiếp', async () => {
    const sent = [];
    let created;
    const channel = {
        type: ChannelType.GuildForum,
        threads: { create: async (o) => { created = o; return { url: 'https://thread', send: async (m) => sent.push(m) }; } },
    };
    const body = `${'a'.repeat(1500)}\n---\n${'b'.repeat(1500)}`;
    const url = await _internals.postReport(channel, { title: 'T'.repeat(150), body, files: ['f1', 'f2'] });
    assert.strictEqual(url, 'https://thread');
    assert.strictEqual(created.name.length, 100);
    assert.deepStrictEqual(created.message.files, ['f1', 'f2']);
    assert.strictEqual(sent.length, 1);
});

test('postReport: kênh chữ -> tin đầu có tiêu đề + ảnh', async () => {
    const sent = [];
    const channel = {
        type: ChannelType.GuildText,
        isTextBased: () => true,
        send: async (m) => { sent.push(m); return { url: 'https://msg' }; },
    };
    const url = await _internals.postReport(channel, { title: 'Tiêu đề', body: 'Nội dung', files: ['f1'] });
    assert.strictEqual(url, 'https://msg');
    assert.ok(sent[0].content.startsWith('# Tiêu đề'));
    assert.deepStrictEqual(sent[0].files, ['f1']);
});

test('normalizeTitle: luôn ra dạng 🔥 [CHIẾN BÁO ngày] ...', () => {
    assert.strictEqual(normalizeTitle('🔥 CHIẾN BÁO 21/11 THIÊN THƯ MÔN vs THIÊN TUYẾT: X 🔥', '21/11'), '🔥 [CHIẾN BÁO 21/11] THIÊN THƯ MÔN vs THIÊN TUYẾT: X 🔥');
    assert.strictEqual(normalizeTitle('🔥 [CHIẾN BÁO 21/11] THIÊN THƯ MÔN vs A: X 🔥', '21/11'), '🔥 [CHIẾN BÁO 21/11] THIÊN THƯ MÔN vs A: X 🔥');
    assert.strictEqual(normalizeTitle('CHIẾN BÁO BANG CHIẾN THIÊN THƯ MÔN vs A', ''), '🔥 [CHIẾN BÁO BANG CHIẾN] THIÊN THƯ MÔN vs A');
    assert.strictEqual(normalizeTitle('[CHIẾN BÁO 5/12] THIÊN THƯ MÔN', '19/12'), '🔥 [CHIẾN BÁO 19/12] THIÊN THƯ MÔN');
    assert.strictEqual(normalizeTitle('Tiêu đề lạ', '21/11'), 'Tiêu đề lạ');
});

// ---- Rà soát tiếng Việt ----
const { ensureVietnamese, hasForeignScript, normalizePunctuation, stripForeignScript } = require('../src/features/chien-bao/review');
const BAI = '# 🔥 [CHIẾN BÁO 21/11] TTM vs A 🔥\n\nTrận này anh em đánh rất hăng, giữ vững phòng tuyến đến phút cuối cùng nhé.';

test('hasForeignScript: nhận ra Hán/Nhật/Hàn, bỏ qua tiếng Việt và emoji', () => {
    assert.ok(hasForeignScript('bang 帮会 mạnh'));
    assert.ok(hasForeignScript('ひらがな'));
    assert.ok(hasForeignScript('한국어'));
    assert.ok(!hasForeignScript('Tiếng Việt có dấu 🔥 ⚔️ ò ó S1l3nc3'));
});

test('normalizePunctuation / stripForeignScript', () => {
    assert.strictEqual(normalizePunctuation('Xin chào，anh em！'), 'Xin chào, anh em! ');
    assert.strictEqual(stripForeignScript('Bang 帮会 (战) rất mạnh'), 'Bang rất mạnh');
});

test('ensureVietnamese: bài sạch thì không gọi AI', async () => {
    let called = false;
    assert.strictEqual(await ensureVietnamese(BAI, { callAI: async () => { called = true; return ''; } }), BAI);
    assert.strictEqual(called, false);
});

test('ensureVietnamese: có chữ Trung thì dùng bản AI viết lại', async () => {
    const bad = BAI.replace('phòng tuyến', 'phòng tuyến 防线');
    const good = BAI;
    assert.strictEqual(await ensureVietnamese(bad, { callAI: async () => good }), good);
});

test('ensureVietnamese: AI vẫn sót, trả bản hỏng hoặc lỗi thì xóa thẳng ký tự lạ', async () => {
    const bad = BAI.replace('phòng tuyến', 'phòng tuyến 防线');
    for (const callAI of [async () => bad, async () => 'ngắn', async () => { throw new Error('AI lỗi'); }]) {
        const out = await ensureVietnamese(bad, { callAI });
        assert.ok(!hasForeignScript(out));
        assert.match(out, /^# 🔥 \[CHIẾN BÁO 21\/11\]/);
        assert.ok(out.includes('phòng tuyến'));
    }
});
