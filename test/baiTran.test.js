const test = require('node:test');
const assert = require('node:assert');
const { parseDate, buildTitle, parseYoutube } = require('../src/features/bai-tran/helpers');
const feature = require('../src/features/bai-tran');
const [taotran, themvideo] = feature.commands;
const { BAI_TRAN_CHANNEL_ID } = feature._internals;

test('parseDate: chuẩn hóa DD/MM/YYYY, loại ngày không có thật', () => {
    assert.strictEqual(parseDate('21/11/2026'), '21/11/2026');
    assert.strictEqual(parseDate(' 5/3/2026 '), '05/03/2026');
    for (const bad of ['31/02/2026', '21/13/2026', '21-11-2026', '21/11/26', '', 'abc']) assert.strictEqual(parseDate(bad), null, bad);
});

test('buildTitle: đối 1 mặc định Thiên Thư Môn, cắt 100 ký tự', () => {
    assert.strictEqual(buildTitle({ date: '21/11/2026', kind: 'BANG CHIẾN', team1: '', team2: 'Thiên Tuyết' }), '21/11/2026 BANG CHIẾN THIÊN THƯ MÔN VS Thiên Tuyết');
    assert.strictEqual(buildTitle({ date: '21/11/2026', kind: 'SCRIM', team1: ' Bang  A ', team2: 'B' }), '21/11/2026 SCRIM Bang A VS B');
    assert.strictEqual(buildTitle({ date: '21/11/2026', kind: 'SCRIM', team1: 'x'.repeat(40), team2: 'y'.repeat(80) }).length, 100);
});

test('parseYoutube: nhận các dạng link YouTube, từ chối link khác', () => {
    const want = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ?si=abc', 'https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share',
        'https://www.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/live/dQw4w9WgXcQ?feature=share']) assert.strictEqual(parseYoutube(u), want, u);
    assert.strictEqual(parseYoutube('https://youtu.be/dQw4w9WgXcQ?t=90'), want + '&t=90');
    for (const u of ['https://vimeo.com/123456', 'https://evil.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)', 'abc', 'https://www.youtube.com/']) assert.strictEqual(parseYoutube(u), null, u);
});

const staffMember = { roles: { cache: new Set(['1438966724082012290']) } }; // Đường/ Phó Đường Chủ (không có Quản lý Server)
const opts = (map) => ({ getString: (k) => map[k] ?? null, getFocused: () => map.focused ?? '' });

test('/taotran: tạo bài diễn đàn đúng tiêu đề; ngày sai thì từ chối', async () => {
    let created; const replies = [];
    const forum = { threads: { create: async (o) => { created = o; return { url: 'https://t' }; } }, flags: { has: () => true }, availableTags: [{ id: '1', name: 'BANG CHIẾN' }, { id: '2', name: 'SCRIM' }, { id: '3', name: 'Thắng' }] };
    const interaction = {
        member: staffMember,
        options: opts({ ngay: '21/11/2026', loai: 'SCRIM', doi2: 'Thiên Tuyết' }),
        client: { channels: { fetch: async () => forum } },
        reply: async (m) => replies.push(m), deferReply: async () => {}, editReply: async (m) => replies.push(m),
    };
    await taotran.execute(interaction);
    assert.strictEqual(created.name, '21/11/2026 SCRIM THIÊN THƯ MÔN VS Thiên Tuyết');
    assert.match(replies[0], /https:\/\/t/);

    replies.length = 0;
    await taotran.execute({ ...interaction, options: opts({ ngay: '99/99/2026', loai: 'SCRIM', doi2: 'X' }) });
    assert.match(replies[0].content, /Ngày không hợp lệ/);
});

test('/themvideo: autocomplete lọc theo chữ gõ; gửi link vào đúng bài, chặn bài ngoài kênh', async () => {
    feature._internals.resetCache();
    const mk = (id, name) => ({ id, name, parentId: BAI_TRAN_CHANNEL_ID });
    const threads = [mk('100000000000000001', '01/11/2026 SCRIM A VS B'), mk('100000000000000002', '21/11/2026 BANG CHIẾN TTM VS TT'), { id: '3', name: 'lạ', parentId: 'khac' }];
    const forum = { threads: { fetchActive: async () => ({ threads: new Map(threads.map((t) => [t.id, t])) }), fetchArchived: async () => ({ threads: new Map() }) } };
    const sentTo = []; const sent = [];
    const target = { ...mk('100000000000000002', 'x'), locked: false, url: 'https://t2', send: async (m) => sent.push(m) };
    const client = { channels: { fetch: async (id) => (id === BAI_TRAN_CHANNEL_ID ? forum : id === target.id ? target : { parentId: 'khac' }) } };

    let responded;
    await themvideo.autocomplete({ member: staffMember, options: opts({ focused: 'bang' }), client, respond: async (c) => { responded = c; } });
    assert.deepStrictEqual(responded, [{ name: '21/11/2026 BANG CHIẾN TTM VS TT', value: '100000000000000002' }]);

    const replies = [];
    const base = { member: staffMember, client, deferReply: async () => {}, editReply: async (m) => replies.push(m), reply: async (m) => replies.push(m), user: { id: '9' } };
    await themvideo.execute({ ...base, options: opts({ baidang: target.id, link: 'https://youtu.be/dQw4w9WgXcQ', ghichu: 'Full trận' }) });
    assert.match(sent[0].content, /Full trận/);
    assert.match(sent[0].content, /watch\?v=dQw4w9WgXcQ/);

    replies.length = 0;
    await themvideo.execute({ ...base, options: opts({ baidang: '100000000000000009', link: 'https://youtu.be/dQw4w9WgXcQ' }) });
    assert.match(replies[0], /chọn bài đăng/);
    await themvideo.execute({ ...base, options: opts({ baidang: target.id, link: 'https://evil.com/x' }) });
    assert.match(replies[1].content, /không phải link YouTube/);
});
