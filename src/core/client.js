const dns = require('dns');
const { Client, GatewayIntentBits, Partials, Collection, RESTEvents } = require('discord.js');

// Ép DNS Google
try {
    dns.setServers(['8.8.8.8', '8.8.4.4']);
} catch (e) {
    console.warn('⚠️ Không thể đổi DNS Servers:', e.message);
}

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers,
    ],
    partials: [Partials.Channel, Partials.Message, Partials.Reaction],
});

// Collections để loader đăng ký commands & interactions
client.commands = new Collection();
client.interactions = new Collection();
client.drainPrefixes = new Set(); // customId prefix của các nút vẫn hoạt động khi bot đang tắt êm
client.shutdownHooks = []; // { name, fn } — chạy khi bot tắt (SIGTERM/SIGINT)
client.roomListers = [];   // { name, fn(channelId) } — liệt kê bàn chơi đang mở (cho /banchoi)

// Global Error Handlers
client.on('error', (err) => console.error('========== DISCORD CLIENT ERROR ==========\n', err));
client.on('warn', (info) => console.warn('[Discord Warning]', info));

// discord.js âm thầm chờ khi bị rate-limit -> ghi log để biết route nào đang bị chặn và chờ bao lâu.
// Che token webhook/interaction trong đường dẫn.
client.rest.on(RESTEvents.RateLimited, (info) => {
    console.warn(`[RateLimit] ${info.method} ${info.route} — chờ ${Math.ceil(info.timeToReset / 1000)}s (global: ${info.global}, scope: ${info.scope})`);
});

module.exports = client;
