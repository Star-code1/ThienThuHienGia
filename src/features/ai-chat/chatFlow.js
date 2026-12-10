/**
 * Luồng hỏi-đáp dùng chung cho Thiên Thư Hiền Giả và Tiểu Hàn:
 * giao diện câu trả lời, hiện chữ dần (Tiểu Hàn), lưu phiên, nút Hỏi tiếp / Phiên mới.
 */
const {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    AttachmentBuilder,
} = require('discord.js');
const { generateSageResponseWithContext } = require('../../services/aiService');
const { askTieuHan, StaminaExhaustedError } = require('../../services/tieuHanService');
const sessions = require('../../services/aiSessionService');
const { buildVoiceButtonsRow } = require('../../shared/voiceChannels');
const { buildCard, cardText, logoUrl, GOLD, WINE } = require('../../shared/ui/card');
const { SESSION_TTL_SECONDS } = require('../../shared/models/AiSession');

const STREAM_EDIT_INTERVAL_MS = 1200;
const VOICE_QUESTION_RE = /voice|phòng (thoại|nói)|kênh (thoại|nói)|link (vào )?(trận|team)|\b(push|mid|def)\b/i;

const PERSONAS = {
    hiengia: {
        name: 'Thiên Thư Hiền Giả',
        title: '🏯 THIÊN THƯ HIỀN GIẢ',
        command: '/hiengia',
        color: GOLD,
        footer: '☯️ Thiên Thư Hiền Giả',
        thinking: '🔮 *Hiền Giả đang suy ngẫm…*',
        errorText: '🧙‍♂️ Bản tôn đang nhập định bế quan, tạm thời chưa thể đáp lời đạo hữu. Thử lại sau ít khắc nhé!',
    },
    tieuhan: {
        name: 'Tiểu Hàn',
        title: '❄️ TIỂU HÀN',
        command: '/tieuhan',
        color: 0x4FC3F7,
        footer: '❄️ Tiểu Hàn • wikinghichthuyhan.com',
        thinking: '❄️ *Tiểu Hàn đang lật sách bí kíp…*',
        errorText: '❄️ Tiểu Hàn đang bận chút xíu, chủ nhân hỏi lại sau giây lát nha!',
        siteUrl: 'https://wikinghichthuyhan.com',
    },
};

const clip = (text, max) => {
    const t = String(text ?? '');
    return t.length <= max ? t : t.slice(0, max - 1) + '…';
};

const quote = (question) => clip(question, 300).split('\n').map((l) => `> ${l}`).join('\n');

const ANSWER_HEADING = '### 📜 Lời giải';

/** Bỏ phần trích dẫn câu hỏi ở đầu mô tả embed (tin kiểu cũ), chỉ lấy câu trả lời. */
function answerFromEmbedDescription(description) {
    return String(description || '').split('\n').filter((l) => !l.startsWith('> ')).join('\n').trim();
}

/** Câu trả lời của AI trong một tin (thẻ mới hoặc embed cũ). */
function answerFromMessage(message) {
    const text = cardText(message);
    const at = text.indexOf(ANSWER_HEADING);
    if (at === -1) return answerFromEmbedDescription(message?.embeds?.[0]?.description);
    // Bỏ phần chân thẻ (các dòng nhỏ -#) và mục "Xem thêm"
    return text.slice(at + ANSWER_HEADING.length).split('\n### 📚')[0].split('\n-#')[0].trim();
}

function buildAnswerCard({ bot, asker, question, body, turn, people = 1, sources = [], state = 'done', imageNames = [], hiddenNote = '', rows = [], logo = null, edit = false }) {
    const p = PERSONAS[bot];
    const ttlHours = SESSION_TTL_SECONDS / 3600;
    const turnText = state === 'done' && turn ? ` · lượt ${turn}${people > 1 ? ` · ${people} người` : ''}` : '';
    return buildCard({
        accent: state === 'error' ? WINE : p.color,
        logo,
        title: p.title,
        subtitle: `${asker.header || `${asker.name} thỉnh giáo`}${turnText}`,
        quote: quote(question),
        sections: [
            `${ANSWER_HEADING}\n${body}`,
            sources.length ? `### 📚 Xem thêm\n${sources.map((s) => `• [${clip(s.title, 80)}](${s.url})`).join('\n')}` : '',
        ],
        images: imageNames.map((n) => `attachment://${n}`),
        footer: [hiddenNote && `📎 ${hiddenNote}`, state === 'done' ? `❖ ${p.footer} • phiên tự xóa sau ${ttlHours} giờ không dùng` : `❖ ${p.footer}`].filter(Boolean).join('\n'),
        rows,
        edit,
    });
}

function buildButtons({ bot, ownerId, question }) {
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`ai:more:${bot}:${ownerId}`).setLabel('Hỏi tiếp').setEmoji('💬').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`ai:reset:${bot}:${ownerId}`).setLabel('Phiên mới').setEmoji('🧹').setStyle(ButtonStyle.Secondary)
    );
    if (PERSONAS[bot].siteUrl) {
        row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(PERSONAS[bot].siteUrl).setLabel('Wiki').setEmoji('🌐'));
    }
    const rows = [row];
    if (bot === 'hiengia' && VOICE_QUESTION_RE.test(question)) rows.push(buildVoiceButtonsRow());
    return rows;
}

// Lưu tạm câu trả lời của Tiểu Hàn cho câu hỏi trùng (tránh tốn lượt stamina)
const ANSWER_CACHE_TTL_MS = 2 * 60 * 60 * 1000;
const answerCache = new Map(); // normQuestion -> { answer, at }
const normQuestion = (q) => q.trim().toLowerCase().replace(/\s+/g, ' ');

function getCachedAnswer(question) {
    const hit = answerCache.get(normQuestion(question));
    if (hit && Date.now() - hit.at < ANSWER_CACHE_TTL_MS) return hit;
    return null;
}
function setCachedAnswer(question, answer, links) {
    answerCache.set(normQuestion(question), { answer, links, at: Date.now() });
    if (answerCache.size > 500) answerCache.delete(answerCache.keys().next().value);
}

/** "phút/giờ còn lại" từ mốc epoch milli. */
function refillText(nextRefillAt) {
    if (!nextRefillAt) return '';
    const ms = nextRefillAt - Date.now();
    if (ms <= 0) return 'sắp hồi';
    const mins = Math.ceil(ms / 60000);
    if (mins < 60) return `~${mins} phút nữa`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `~${h} giờ ${m} phút nữa` : `~${h} giờ nữa`;
}

async function sageAnswer({ question, history, key, displayName, images }) {
    return generateSageResponseWithContext({
        images,
        question,
        guildId: key.guildId,
        channelId: key.channelId,
        displayName,
        history,
    });
}

/** Gọi AI tương ứng. onDelta chỉ có với Tiểu Hàn (hiện chữ dần). */
async function generate(bot, { question, history, key, displayName, onDelta, images, shared = false, askerName }) {
    if (bot !== 'tieuhan') {
        return sageAnswer({ question, history, key, displayName, images });
    }

    // Chỉ dùng cache cho câu hỏi mới (không có lịch sử) để tránh trả lời lệch ngữ cảnh phiên
    if (history.length === 0) {
        const cached = getCachedAnswer(question);
        if (cached) {
            if (onDelta) onDelta(cached.answer);
            return { answer: cached.answer, sources: cached.links || [] };
        }
    }

    try {
        // API ngoài chỉ nhận role + content; phiên nhiều người thì gắn tên vào nội dung câu hỏi
        const tag = (name, text) => (shared && name ? `[${name}]: ${text}` : text);
        const messages = [
            ...history.map((m) => ({ role: m.role, content: m.role === 'user' ? tag(m.name, m.content) : m.content })),
            { role: 'user', content: tag(askerName, question) },
        ];
        const { answer, links } = await askTieuHan(messages, { onDelta });
        if (history.length === 0) setCachedAnswer(question, answer, links);
        return { answer, sources: links };
    } catch (err) {
        if (!(err instanceof StaminaExhaustedError)) throw err;
        // Hết lượt -> nhờ Hiền Giả trả lời thay bằng kho kiến thức wiki
        const when = refillText(err.stamina?.nextRefillAt);
        const note = `❄️ *Tiểu Hàn đang nghỉ lấy sức${when ? ` (hồi lượt ${when})` : ''} — Hiền Giả xin luận thay:*\n\n`;
        const sage = await sageAnswer({ question, history, key, displayName });
        return { answer: note + sage.answer, sources: sage.sources, fellBack: true };
    }
}

/**
 * Chạy 1 lượt hỏi-đáp.
 * @param send  (payload) => Promise<Message>  gửi tin đầu tiên (đang suy nghĩ)
 * @param edit  (payload) => Promise<any>      sửa tin đó
 */
async function runTurn({ bot, key, question, asker, send, edit, images = [] }) {
    const session = await sessions.getSession(key).catch(() => null);
    const history = session?.messages || [];
    const turn = (session?.turns || 0) + 1;
    // Phiên chung: những người đã hỏi + người đang hỏi (phiên cũ chưa lưu participants thì chỉ tính người hỏi)
    const people = new Set([...(session?.participants || []), ...(asker.id ? [asker.id] : [])]).size;
    const shared = people > 1;
    const p = PERSONAS[bot];

    // show === false: ảnh quá giới hạn tải lên, AI vẫn đọc nhưng không đăng lại
    const shown = images.filter((i) => i.show !== false);
    const imageNames = shown.map((i) => i.fileName);
    const hiddenNote = shown.length < images.length ? `Đã đọc ${images.length} ảnh, hiển thị ${shown.length}` : '';
    const logo = logoUrl(require('../../core/client'));
    const view = (options) => buildAnswerCard({ bot, asker, question, imageNames, hiddenNote, logo, people, edit: true, ...options });
    const message = await send({
        ...view({ body: p.thinking, state: 'thinking', edit: false }),
        ...(shown.length ? { files: shown.map((i) => new AttachmentBuilder(i.buffer, { name: i.fileName })) } : {}),
    });

    // Hiện chữ dần: gom lại, tối đa 1 lần sửa mỗi STREAM_EDIT_INTERVAL_MS
    let latest = '';
    let lastEdit = 0;
    let editing = null;
    const onDelta = (text) => {
        latest = text;
        if (editing || Date.now() - lastEdit < STREAM_EDIT_INTERVAL_MS) return;
        lastEdit = Date.now();
        editing = edit(view({ body: `${latest} ▌`, state: 'streaming' }))
            .catch(() => {})
            .finally(() => { editing = null; });
    };

    try {
        const { answer, sources } = await generate(bot, { question, history, key, displayName: asker.name, onDelta, images: images.map((i) => i.dataUrl), shared, askerName: asker.name });
        await editing;
        await edit(view({ body: answer, turn, sources, rows: buildButtons({ bot, ownerId: key.userId, question }) }));
        const asked = images.length ? `${question} [kèm ${images.length} ảnh]` : question;
        await sessions.appendTurn(key, { question: asked, answer, messageId: message?.id, askerId: asker.id, askerName: asker.name }).catch((e) => console.warn('[AI Session] Lỗi lưu phiên:', e.message));
    } catch (err) {
        console.error(`❌ [${bot}] Lỗi trả lời:`, err.message);
        await editing;
        await edit(view({ body: latest ? `${latest}\n\n*(bị ngắt giữa chừng)*` : p.errorText, state: 'error' })).catch(() => {});
    }
}

module.exports = { PERSONAS, runTurn, generate, refillText, buildAnswerCard, buildButtons, answerFromMessage, answerFromEmbedDescription, VOICE_QUESTION_RE };
