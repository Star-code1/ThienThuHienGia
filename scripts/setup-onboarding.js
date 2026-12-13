/**
 * Cấu hình Onboarding của server (trang câu hỏi cho người mới vào qua link):
 *   node scripts/setup-onboarding.js            # chỉ in cấu hình sẽ gửi (không ghi gì)
 *   node scripts/setup-onboarding.js --apply    # lưu câu hỏi, giữ Onboarding TẮT
 *   node scripts/setup-onboarding.js --enable   # lưu và BẬT Onboarding
 *   node scripts/setup-onboarding.js --disable  # tắt Onboarding (giữ nguyên câu hỏi)
 * Đồng thời lưu/bật form quy định chung (xác minh thành viên: mục Bảo mật nội bộ, Ứng xử) cùng lúc.
 * Câu 1: gia nhập hay Du học sinh (Du học sinh tự nhận role; gia nhập thì nộp đơn để duyệt tay).
 * Câu 2: chọn phái, được chọn nhiều (gán role phái). Bang Chúng KHÔNG gán ở đây, chỉ gán khi ban quản trị duyệt đơn.
 */
require('dotenv').config();
const { CLASSES } = require('../src/features/attendance/constants');

const GUILD = '1438949107573063683';
const GUEST_ROLE = '1477346550173663322';
const APPLY_CHANNEL = '1439920665036849172'; // chọn-phái: nơi đặt nút nộp đơn gia nhập
// Kênh mở cho mọi người (không gồm nhắn-là-ban vì là kênh bẫy)
const DEFAULT_CHANNELS = [
    '1438964283609190574', // chào-mừng
    '1438964369559130252', // luật
    '1438964722836963514', // thông-báo
    '1439210016568774778', // tin-tức
    '1439920665036849172', // chọn-phái
    '1445269895569735692', // chỉnh-voice-room
    '1551461500198191134', // lên-con-beat
];

async function api(method, route, body) {
    const res = await fetch('https://discord.com/api/v10' + route, {
        method, headers: { Authorization: 'Bot ' + process.env.DISCORD_TOKEN, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${route} -> ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
}

const fakeId = (n) => String(BigInt(Date.now()) * 1000n + BigInt(n)); // id tạm cho câu hỏi/lựa chọn mới

function buildOnboarding(roles, enabled) {
    const roleId = (label) => { const r = roles.find((x) => x.name === label); if (!r) throw new Error(`Không thấy role phái "${label}"`); return r.id; };
    return {
        enabled,
        mode: 0,
        default_channel_ids: DEFAULT_CHANNELS,
        prompts: [
            {
                id: fakeId(1), type: 0, title: 'Bạn đến với Thiên Thư Môn để làm gì?', single_select: true, required: true, in_onboarding: true,
                options: [
                    { id: fakeId(2), title: 'Gia nhập Thiên Thư Môn', description: 'Nộp đơn để ban quản trị xét duyệt (làm ở bước sau)', emoji_name: '🏯', role_ids: [], channel_ids: [APPLY_CHANNEL] },
                    { id: fakeId(3), title: 'Du học sinh (khách từ bang khác)', description: 'Vào chơi, giao lưu', emoji_name: '🎒', role_ids: [GUEST_ROLE], channel_ids: [] },
                ],
            },
            {
                id: fakeId(4), type: 0, title: 'Chọn phái của bạn (chọn được nhiều phái)', single_select: false, required: true, in_onboarding: true,
                options: CLASSES.map((c, i) => ({
                    id: fakeId(10 + i), title: c.label, description: '', emoji_id: c.emojiComponent.id, emoji_name: c.emojiComponent.name, emoji_animated: false,
                    role_ids: [roleId(c.label)], channel_ids: [],
                })),
            },
        ],
    };
}

const VERIFICATION = {
    description: 'Chào mừng đến với Thiên Thư Môn! Vui lòng đọc và đồng ý quy định chung trước khi vào server.',
    form_fields: [{
        field_type: 'TERMS', label: 'Tôi đã đọc và đồng ý quy định', required: true,
        values: [
            'Bảo mật nội bộ: không đưa chiến thuật, hình ảnh hay thông tin nội bộ của bang ra ngoài.',
            'Ứng xử: tôn trọng anh em, không spam, không quảng cáo, không lừa đảo. Vi phạm sẽ bị cấm khỏi server.',
        ],
    }],
};

async function main() {
    const flag = process.argv[2];
    const roles = await api('GET', `/guilds/${GUILD}/roles`);
    const verificationRoute = `/guilds/${GUILD}/member-verification`;
    if (flag === '--disable') {
        const cur = await api('GET', `/guilds/${GUILD}/onboarding`);
        await api('PUT', `/guilds/${GUILD}/onboarding`, { ...cur, enabled: false });
        await api('PATCH', verificationRoute, { enabled: false });
        return console.log('✅ Đã tắt Onboarding và form quy định');
    }
    const enabled = flag === '--enable';
    const body = buildOnboarding(roles, enabled);
    if (!['--apply', '--enable'].includes(flag)) return console.log(JSON.stringify({ onboarding: body, memberVerification: VERIFICATION }, null, 1));
    const result = await api('PUT', `/guilds/${GUILD}/onboarding`, body);
    console.log(`✅ Đã lưu Onboarding: enabled=${result.enabled}, ${result.prompts.length} câu hỏi, ${result.default_channel_ids.length} kênh mặc định`);
    const ver = await api('PATCH', verificationRoute, { enabled, ...VERIFICATION });
    console.log(`✅ Đã lưu form quy định: enabled=${ver.enabled}, ${ver.form_fields.length} mục`);
}

main().catch((e) => { console.error('❌', e.message); process.exit(1); });
