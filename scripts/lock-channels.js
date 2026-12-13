/**
 * Khóa quyền xem kênh theo role (mặc định CHỈ CHẠY THỬ, không ghi gì):
 *   node scripts/lock-channels.js                 # chạy thử: in kế hoạch + lưu bản sao lưu
 *   node scripts/lock-channels.js --apply         # áp dụng thật
 *   node scripts/lock-channels.js --rollback <file-sao-lưu>   # khôi phục từ bản sao lưu
 *
 * Quy tắc: mọi danh mục/kênh mà người có role MEMBER hoặc role GUEST đang xem được thì
 *   - @everyone: cấm Xem kênh; MEMBER: cho Xem kênh;
 *   - riêng danh mục GUEST_CATEGORY và các kênh trong đó: cho thêm GUEST.
 * Danh mục/kênh mà cả hai role đều không xem được (kênh riêng tư) giữ nguyên.
 * Chỉ đổi đúng bit "Xem kênh"; mọi quyền khác của overwrite giữ nguyên.
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');

const GUILD = '1438949107573063683';
const MEMBER = '1438967271149146302';
const GUEST = '1477346550173663322';
const GUEST_CATEGORY = '1481859325654990848';
// Giữ công khai (không đụng tới): các danh mục này cùng mọi kênh bên trong, và các kênh lẻ bên dưới
const PUBLIC_CATEGORIES = ['1438963616102613142' /* Chào mừng */, '1445269892768075798' /* Phòng Voice Tự Động */];
const PUBLIC_CHANNELS = ['1439920665036849172' /* chọn-phái */, '1438964369559130252' /* luật */, '1438964722836963514' /* thông-báo */];
const VIEW = 1n << 10n;
const ADMIN = 1n << 3n;
const BACKUP_DIR = path.join(__dirname, '..', 'backups');

async function api(method, route, body, reason) {
    for (let attempt = 0; attempt < 6; attempt++) {
        const res = await fetch('https://discord.com/api/v10' + route, {
            method,
            headers: { Authorization: 'Bot ' + process.env.DISCORD_TOKEN, 'Content-Type': 'application/json', ...(reason ? { 'X-Audit-Log-Reason': encodeURIComponent(reason) } : {}) },
            body: body ? JSON.stringify(body) : undefined,
        });
        if (res.status === 429) { const j = await res.json(); await new Promise((r) => setTimeout(r, (j.retry_after + 0.2) * 1000)); continue; }
        if (!res.ok) throw new Error(`${method} ${route} -> ${res.status} ${await res.text()}`);
        return res.status === 204 ? null : res.json();
    }
    throw new Error(`${method} ${route}: quá giới hạn tốc độ`);
}

/** Người chỉ có các role này có xem được kênh không (theo thuật toán quyền của Discord). */
function canView(channel, roleIds, roles, everyoneId) {
    const perm = (id) => BigInt(roles.find((r) => r.id === id)?.permissions || 0);
    let base = perm(everyoneId);
    for (const id of roleIds) base |= perm(id);
    if (base & ADMIN) return true;
    const ow = (id) => channel.permission_overwrites.find((o) => o.id === id && o.type === 0);
    const apply = (p, o) => (o ? (p & ~BigInt(o.deny)) | BigInt(o.allow) : p);
    let p = apply(base, ow(everyoneId));
    let deny = 0n; let allow = 0n;
    for (const id of roleIds) { const o = ow(id); if (o) { deny |= BigInt(o.deny); allow |= BigInt(o.allow); } }
    p = (p & ~deny) | allow;
    return Boolean(p & VIEW);
}

const withView = (ow, id, allowView) => {
    const allow = BigInt(ow?.allow || 0); const deny = BigInt(ow?.deny || 0);
    return allowView
        ? { id, type: 0, allow: String(allow | VIEW), deny: String(deny & ~VIEW) }
        : { id, type: 0, allow: String(allow & ~VIEW), deny: String(deny | VIEW) };
};

function buildPlan(channels, roles) {
    const plan = []; const untouched = []; const kept = [];
    for (const ch of channels) {
        if (PUBLIC_CATEGORIES.includes(ch.id) || PUBLIC_CATEGORIES.includes(ch.parent_id) || PUBLIC_CHANNELS.includes(ch.id)) { kept.push(ch); continue; }
        if (!canView(ch, [MEMBER], roles, GUILD) && !canView(ch, [GUEST], roles, GUILD)) { untouched.push(ch); continue; }
        const inGuest = ch.id === GUEST_CATEGORY || ch.parent_id === GUEST_CATEGORY;
        const wanted = [[GUILD, false], [MEMBER, true], ...(inGuest ? [[GUEST, true]] : [])];
        const changes = [];
        for (const [id, allowView] of wanted) {
            const old = ch.permission_overwrites.find((o) => o.id === id && o.type === 0) || null;
            const next = withView(old, id, allowView);
            const same = old && old.allow === next.allow && old.deny === next.deny;
            if (!same) changes.push({ id, old, next });
        }
        plan.push({ ch, changes });
    }
    return { plan, untouched, kept };
}

const TYPES = { 0: 'text', 2: 'voice', 4: 'DANH MỤC', 5: 'news', 13: 'stage', 15: 'forum', 16: 'media' };
const label = (c) => `${TYPES[c.type] || c.type} ${c.name} (${c.id})`;

async function main() {
    const args = process.argv.slice(2);
    if (args[0] === '--rollback') return rollback(args[1]);
    const apply = args.includes('--apply');

    const [roles, channels, bot] = await Promise.all([api('GET', `/guilds/${GUILD}/roles`), api('GET', `/guilds/${GUILD}/channels`), api('GET', '/users/@me')]);
    const member = await api('GET', `/guilds/${GUILD}/members/${bot.id}`);
    const botPerms = member.roles.reduce((n, id) => n | BigInt(roles.find((r) => r.id === id)?.permissions || 0), BigInt(roles.find((r) => r.id === GUILD).permissions));
    const botIsAdmin = Boolean(botPerms & ADMIN);
    console.log(`Role MEMBER: ${roles.find((r) => r.id === MEMBER)?.name} | GUEST: ${roles.find((r) => r.id === GUEST)?.name}`);
    console.log(`Bot: Administrator=${botIsAdmin} ManageRoles=${Boolean(botPerms & (1n << 28n))} ManageChannels=${Boolean(botPerms & (1n << 4n))}`);

    const { plan, untouched, kept } = buildPlan(channels, roles);
    const todo = plan.filter((p) => p.changes.length);
    console.log(`\nTổng ${channels.length} danh mục/kênh: sẽ sửa ${todo.length}, đã đúng sẵn ${plan.length - todo.length}, giữ nguyên (kênh riêng tư) ${untouched.length}, để công khai ${kept.length}`);
    console.log('\n=== ĐỂ CÔNG KHAI (không đụng tới) ===');
    for (const c of kept) console.log('  ' + label(c));
    console.log('\n=== GIỮ NGUYÊN (cả hai role đều không xem được) ===');
    for (const c of untouched) console.log('  ' + label(c));
    console.log('\n=== SẼ SỬA ===');
    for (const { ch, changes } of todo) console.log(`  ${label(ch)}: ${changes.map((c) => `${c.id === GUILD ? '@everyone' : c.id === MEMBER ? 'MEMBER' : 'GUEST'}->${c.next.deny & 1024 || BigInt(c.next.deny) & VIEW ? 'cấm' : 'cho'}`).join(', ')}`);

    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const file = path.join(BACKUP_DIR, `channel-perms-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify({ guild: GUILD, savedAt: new Date().toISOString(), channels: todo.map(({ ch, changes }) => ({ id: ch.id, name: ch.name, changes: changes.map((c) => ({ id: c.id, old: c.old })) })) }, null, 1));
    console.log(`\nĐã lưu bản sao lưu: ${file}`);

    if (!apply) return console.log('\n(Chạy thử, chưa ghi gì. Thêm --apply để áp dụng.)');
    if (!botIsAdmin) throw new Error('Bot không có quyền Administrator: dừng để tránh tự khóa mình khỏi các kênh.');

    let done = 0;
    for (const { ch, changes } of todo) {
        for (const c of changes) await api('PUT', `/channels/${ch.id}/permissions/${c.id}`, { type: 0, allow: c.next.allow, deny: c.next.deny }, 'Khóa kênh theo role thành viên');
        done++;
        if (done % 10 === 0) console.log(`  ... ${done}/${todo.length}`);
    }
    console.log(`\n✅ Đã sửa ${done} danh mục/kênh. Khôi phục: node scripts/lock-channels.js --rollback "${file}"`);
}

async function rollback(file) {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    let n = 0;
    for (const ch of data.channels) {
        for (const c of ch.changes) {
            if (c.old) await api('PUT', `/channels/${ch.id}/permissions/${c.id}`, { type: 0, allow: c.old.allow, deny: c.old.deny }, 'Khôi phục quyền kênh');
            else await api('DELETE', `/channels/${ch.id}/permissions/${c.id}`, null, 'Khôi phục quyền kênh').catch(() => {});
        }
        n++;
    }
    console.log(`✅ Đã khôi phục ${n} danh mục/kênh từ ${file}`);
}

main().catch((e) => { console.error('❌', e.message); process.exit(1); });
