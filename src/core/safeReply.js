/**
 * Tránh đường webhook của interaction (editReply / fetchReply): trên máy chủ chạy bot, đường này
 * hay bị Discord giữ lại khiến lệnh kẹt "đang suy nghĩ". Đường phản hồi đầu tiên (callback) và
 * đường tin nhắn thường vẫn chạy tốt, nên:
 * - deferReply / deferUpdate chưa gửi ngay. Nếu editReply tới trước delayMs -> gửi thẳng bằng reply / update.
 * - Quá delayMs: công khai -> gửi tin "đang xử lý" rồi sửa bằng message.edit; riêng tư -> defer thật
 *   (tin riêng tư chỉ sửa được qua webhook).
 * Code của lệnh không cần đổi.
 */
const { MessagePayload, Routes } = require('discord.js');

const DEFAULT_DELAY_MS = 2000; // Discord cho 3 giây để phản hồi đầu tiên
const PLACEHOLDER = '⏳ Đang xử lý…';
const EPHEMERAL = 64;

const toOptions = (payload) => (typeof payload === 'string' ? { content: payload } : { ...(payload || {}) });
const isEphemeral = (o) => Boolean(o.ephemeral) || Boolean(Number(o.flags?.bitfield ?? o.flags ?? 0) & EPHEMERAL);

// Sửa tin bằng đường tin nhắn thường. message.edit cần kênh có trong cache; nếu chưa có thì gọi REST trực tiếp.
async function editViaChannel(message, options) {
    if (message.channel !== null) return message.edit(options);
    const payload = await MessagePayload.create(message, options).resolveBody().resolveFiles();
    return message.client.rest.patch(Routes.channelMessage(message.channelId, message.id), { body: payload.body, files: payload.files });
}

function wrapInteraction(interaction, { delayMs = DEFAULT_DELAY_MS } = {}) {
    if (typeof interaction.reply !== 'function') return { flush: async () => {} };

    const original = {};
    for (const name of ['reply', 'deferReply', 'update', 'deferUpdate', 'editReply', 'followUp', 'fetchReply']) {
        if (typeof interaction[name] === 'function') original[name] = interaction[name].bind(interaction);
    }

    let pending = null;      // { type: 'reply' | 'update', options, timer }
    let acking = null;       // Promise của lần xác nhận đã bắt đầu
    let message = null;      // tin công khai có thể sửa qua đường tin nhắn thường
    let placeholder = false; // tin đang là "đang xử lý"

    const take = () => {
        const p = pending;
        pending = null;
        if (p) {
            clearTimeout(p.timer);
            interaction.deferred = false; // trả cờ về thật trước khi gọi hàm gốc
        }
        return p;
    };

    const sendReply = async (options) => {
        const res = await original.reply({ ...options, withResponse: true });
        if (!isEphemeral(options)) message = res?.resource?.message || null;
        return res;
    };

    // Gửi xác nhận cho Discord (chỉ 1 lần)
    const materialize = () => {
        const p = take();
        if (!p) return acking || Promise.resolve();
        acking = (async () => {
            if (p.type === 'update') {
                await original.deferUpdate(p.options);
                message = interaction.message || null;
            } else if (isEphemeral(p.options)) {
                await original.deferReply(p.options);
            } else {
                await sendReply({ content: PLACEHOLDER });
                placeholder = true;
            }
        })();
        return acking;
    };

    const defer = (type) => async (options = {}) => {
        pending = { type, options: toOptions(options) };
        pending.timer = setTimeout(() => {
            materialize().catch((e) => console.error('[safeReply] Không xác nhận được interaction:', e.message));
        }, delayMs);
        interaction.deferred = true;
    };

    if (original.deferReply) interaction.deferReply = defer('reply');
    if (original.deferUpdate) interaction.deferUpdate = defer('update');

    interaction.reply = (payload) => sendReply(toOptions(payload));

    if (original.update) {
        interaction.update = async (payload) => {
            const res = await original.update(payload);
            message = interaction.message || null;
            return res;
        };
    }

    interaction.editReply = async (payload) => {
        const options = toOptions(payload);
        // Chưa xác nhận gì: gửi luôn kết quả trong phản hồi đầu tiên
        const p = take();
        if (p?.type === 'update') {
            await original.update(options);
            message = interaction.message || null;
            return message;
        }
        if (p) {
            const res = await sendReply({ ...options, ...(isEphemeral(p.options) ? { flags: EPHEMERAL } : {}) });
            return res?.resource?.message;
        }
        await acking;
        if (message) {
            const edit = placeholder ? { content: '', ...options } : options;
            try {
                const edited = await editViaChannel(message, edit);
                placeholder = false;
                return edited;
            } catch (e) {
                console.warn('[safeReply] Không sửa được tin qua kênh, dùng webhook:', e.message);
            }
        }
        return original.editReply(payload);
    };

    interaction.followUp = async (payload) => {
        await materialize();
        return original.followUp(payload);
    };

    interaction.fetchReply = async (...args) => {
        await materialize();
        return message || original.fetchReply(...args);
    };

    return { flush: materialize };
}

module.exports = { wrapInteraction };
