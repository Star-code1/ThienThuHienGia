/**
 * Gọi AI chat qua DeepSeek (nhà cung cấp duy nhất).
 * - Model chính deepseek-flash, dự phòng deepseek-v4-pro; đều tắt "thinking" cho nhanh và rẻ.
 * - 429: cooldown model (Retry-After). 401/403/402: tạm khóa DeepSeek (kiểm tra key / số dư).
 * - 5xx/timeout/trả rỗng: cho model nghỉ ngắn rồi chuyển ngay model kế tiếp.
 * - Hedging: model đang gọi chậm quá HEDGE_DELAY_MS thì gọi song song model kế tiếp.
 * Key cần trong .env: DEEPSEEK_API_KEY.
 */
const RETRYABLE_STATUSES = [500, 502, 503, 504];
const REQUEST_TIMEOUT_MS = 15000;
const RETRY_BACKOFF_MS = 500;
// Tổng thời gian tối đa cho 1 lượt gọi qua toàn bộ pool (tránh người dùng chờ vài phút)
const DEFAULT_CALL_DEADLINE_MS = 45000;
// Còn ít hơn mức này thì không bắt đầu request mới
const MIN_ATTEMPT_TIME_MS = 3000;
// Sau bấy lâu chưa có kết quả thì gọi song song thêm model kế tiếp.
// flash thường trả lời ~1s (đo 12/2026) nên quá 3s là bất thường.
const HEDGE_DELAY_MS = 3000;
const MAX_PARALLEL_REQUESTS = 2;

/**
 * Trích JSON hợp lệ ra khỏi phần text trả về của model, kể cả khi model:
 * - Bọc trong ```json ... ``` hoặc ``` ... ```
 * - Thêm lời dẫn/giải thích trước hoặc sau khối JSON
 * - Chèn reasoning trace phía trước (<think>...</think> hoặc tương tự)
 */
function extractJsonObject(rawText) {
    if (!rawText) throw new Error('Nội dung rỗng, không có gì để parse JSON');

    if (typeof rawText === 'object' && rawText !== null) {
        return rawText;
    }

    let text = typeof rawText === 'string' ? rawText.trim() : String(rawText).trim();

    // Loại bỏ khối reasoning kiểu <think>...</think> nếu có
    text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

    // Nếu thẻ <think> dở dang (không có </think>), tìm xem có { sau nó không
    if (text.includes('<think>')) {
        const thinkIdx = text.indexOf('<think>');
        const firstBrace = text.indexOf('{', thinkIdx);
        if (firstBrace !== -1) {
            text = text.slice(firstBrace);
        } else {
            throw new Error('Mô hình đang suy nghĩ dở trong <think> và chưa sinh JSON');
        }
    }

    // Loại bỏ code fence ```json ... ``` hoặc ``` ... ```
    const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch) {
        text = fenceMatch[1].trim();
    }

    // Nếu vẫn còn text thừa quanh JSON, cắt từ dấu { đầu tiên đến } cuối cùng
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace >= firstBrace) {
        text = text.slice(firstBrace, lastBrace + 1);
    } else if (firstBrace !== -1 && (lastBrace === -1 || lastBrace < firstBrace)) {
        // Có { mở nhưng chưa có } đóng (bị cắt ngắn giữa chừng do hết maxTokens)
        text = text.slice(firstBrace);
        if ((text.match(/"/g) || []).length % 2 === 1) {
            text += '"';
        }
        text += '\n}';
    }

    try {
        return JSON.parse(text);
    } catch (primaryErr) {
        // Thử clean các lỗi cú pháp JSON phổ biến
        let cleaned = text
            .replace(/,\s*([}\]])/g, '$1') // Xóa trailing comma
            .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'\s*:/g, '"$1":') // Chuyển single-quoted key thành double-quoted
            .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":'); // Chuyển unquoted key thành double-quoted

        try {
            return JSON.parse(cleaned);
        } catch (secondaryErr) {
            throw primaryErr;
        }
    }
}

/**
 * fetch có timeout để tránh 1 provider "treo" kéo dài toàn bộ pipeline fallback
 */
async function fetchWithTimeout(url, options, timeoutMs = REQUEST_TIMEOUT_MS, externalSignal = null) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    // Hủy từ bên ngoài (request hedging khác đã thắng) cũng hủy fetch này
    const onExternalAbort = () => {
        const err = new Error('Đã hủy vì model khác trả lời trước');
        err.name = 'CancelledError';
        controller.abort(err);
    };
    if (externalSignal) {
        if (externalSignal.aborted) onExternalAbort();
        else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } catch (e) {
        if (controller.signal.reason?.name === 'CancelledError') throw controller.signal.reason;
        throw e;
    } finally {
        clearTimeout(timer);
        externalSignal?.removeEventListener('abort', onExternalAbort);
    }
}

function parseRetryAfterMs(res) {
    const header = res.headers?.get?.('retry-after');
    if (!header) return null;
    const seconds = Number(header);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const date = Date.parse(header);
    return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
}

/**
 * POST JSON với retry ngắn: chỉ retry 1 lần cho lỗi mạng (ECONNRESET, DNS...).
 * 429 / 5xx / timeout KHÔNG retry tại chỗ -> để pool cooldown và chuyển model khác ngay.
 */
async function postJsonWithRetry({ url, headers, body, extractText, timeoutMs = REQUEST_TIMEOUT_MS, attemptTimeoutMs = REQUEST_TIMEOUT_MS, signal = null }) {
    let lastErr = null;
    const deadline = Date.now() + timeoutMs;

    for (let attempt = 0; attempt < 2; attempt++) {
        const remaining = deadline - Date.now();
        if (attempt > 0 && remaining < MIN_ATTEMPT_TIME_MS) break;
        const attemptTimeout = Math.min(attemptTimeoutMs, remaining);
        try {
            const res = await fetchWithTimeout(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...headers },
                body: JSON.stringify(body)
            }, attemptTimeout, signal);

            if (!res.ok) {
                const textErr = await res.text().catch(() => '');
                const err = new Error(`Status ${res.status}: ${textErr.slice(0, 500)}`);
                err.status = res.status;
                err.body = textErr;
                err.retryAfterMs = parseRetryAfterMs(res);
                throw err;
            }

            const data = await res.json();
            const text = extractText(data);
            if (typeof text === 'string' && text.trim()) return text.trim();
            const emptyErr = new Error('Nội dung trả về rỗng');
            emptyErr.isEmpty = true;
            throw emptyErr;
        } catch (e) {
            lastErr = e;
            if (e.name === 'CancelledError') throw e;
            if (e.name === 'AbortError' || e.name === 'TimeoutError') {
                lastErr = new Error(`Timeout sau ${attemptTimeout}ms`);
                lastErr.isTimeout = true;
            }
            const networkError = !lastErr.status && !lastErr.isEmpty && !lastErr.isTimeout && !(e instanceof SyntaxError);
            const timeLeftAfterBackoff = deadline - Date.now() - RETRY_BACKOFF_MS;
            if (networkError && attempt === 0 && timeLeftAfterBackoff >= MIN_ATTEMPT_TIME_MS) {
                await new Promise(r => setTimeout(r, RETRY_BACKOFF_MS));
                continue;
            }
            break;
        }
    }
    throw lastErr;
}

function buildMessages(systemPrompt, userPrompt, images = []) {
    const content = images.length
        ? [{ type: 'text', text: userPrompt }, ...images.map(url => ({ type: 'image_url', image_url: { url } }))]
        : userPrompt;
    return [
        ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
        { role: 'user', content }
    ];
}

function callDeepSeek({ key, model, systemPrompt, userPrompt, images, jsonMode, maxTokens, temperature, timeoutMs, requestTimeoutMs, signal }) {
    // DeepSeek yêu cầu prompt có chữ "json" khi dùng response_format json_object
    const system = jsonMode && !/json/i.test(`${systemPrompt} ${userPrompt}`)
        ? `${systemPrompt}
Trả lời bằng đúng một đối tượng JSON.`.trim()
        : systemPrompt;
    return postJsonWithRetry({
        url: 'https://api.deepseek.com/chat/completions',
        timeoutMs,
        ...(requestTimeoutMs ? { attemptTimeoutMs: requestTimeoutMs } : {}),
        signal,
        headers: { 'Authorization': `Bearer ${key}` },
        body: {
            model,
            messages: buildMessages(system, userPrompt, images),
            temperature,
            max_tokens: maxTokens,
            thinking: { type: 'disabled' },
            ...(jsonMode ? { response_format: { type: 'json_object' } } : {})
        },
        extractText: data => data.choices?.[0]?.message?.content
    });
}

// ---------------------------------------------------------------------------
// Pool model DeepSeek
// ---------------------------------------------------------------------------

/**
 * Provider định nghĩa cách gọi + phạm vi quota:
 * cooldownScope 'model': 429 chỉ khóa model đó.
 */
const PROVIDERS = {
    deepseek: {
        name: 'DeepSeek',
        envKey: () => process.env.DEEPSEEK_API_KEY,
        cooldownScope: 'model',
        call: (model, key, opts) => callDeepSeek({ key, model, ...opts })
    }
};

const FALLBACK_POOL = [
    ['deepseek', 'deepseek-flash'],
    ['deepseek', 'deepseek-v4-pro'],
].map(([provider, model, options = {}]) => ({ provider, model, options }));

// Giới hạn số request thực sự gửi đi trong 1 lượt gọi (không retry vô hạn)
const MAX_ATTEMPTS_PER_CALL = 8;

const RATE_LIMIT_COOLDOWN_MS = 60 * 1000;
// Chỉ có một nhà cung cấp nên cooldown ngắn, tránh AI "câm" lâu sau một lỗi thoáng qua
const OVERLOAD_COOLDOWN_MS = 30 * 1000;
const EMPTY_RESPONSE_COOLDOWN_MS = 30 * 1000;
const AUTH_ERROR_COOLDOWN_MS = 10 * 60 * 1000;
const MODEL_NOT_FOUND_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const MAX_TRANSIENT_COOLDOWN_MS = 10 * 60 * 1000;

// key -> { until, reason }
const cooldowns = new Map();

function cooldownKey(providerId, model) {
    return model ? `${providerId}::${model}` : providerId;
}

function getCooldown(providerId, model) {
    const now = Date.now();
    for (const key of [cooldownKey(providerId), cooldownKey(providerId, model)]) {
        const entry = cooldowns.get(key);
        if (!entry) continue;
        if (entry.until > now) return entry;
        cooldowns.delete(key);
    }
    return null;
}

function setCooldown(providerId, model, ms, reason) {
    const until = Date.now() + ms;
    const key = cooldownKey(providerId, model);
    const prev = cooldowns.get(key);
    if (!prev || prev.until < until) cooldowns.set(key, { until, reason });
    const scope = model ? `${providerId} -> ${model}` : providerId;
    console.warn(`⏸️ [AI cooldown] ${scope} tạm nghỉ đến ${new Date(until).toISOString()} (${reason})`);
}

function msUntilNextUtcMidnight() {
    const now = new Date();
    const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    return next - now.getTime();
}

function isDailyQuotaError(err) {
    const text = (err.body || err.message || '').toLowerCase();
    return /per[-_ ]?day|daily|free-models-per-day|requests per day|rpd/.test(text);
}

/**
 * Áp quy tắc mục 4 của tài liệu cho 1 lỗi.
 * Trả về true nếu đã đặt cooldown cấp provider (=> bỏ qua các model còn lại cùng provider).
 */
function handleTargetError(target, provider, err) {
    const status = err.status;
    const modelScoped = provider.cooldownScope === 'model';
    const cdModel = modelScoped ? target.model : null;

    if (status === 429) {
        const daily = isDailyQuotaError(err);
        const ms = daily
            ? msUntilNextUtcMidnight()
            : Math.min(err.retryAfterMs ?? RATE_LIMIT_COOLDOWN_MS, 60 * 60 * 1000);
        setCooldown(target.provider, cdModel, ms, daily ? 'hết quota ngày' : '429 rate limit');
        return !modelScoped;
    }
    if (status === 401 || status === 403) {
        setCooldown(target.provider, null, AUTH_ERROR_COOLDOWN_MS, `${status} - kiểm tra API key / quyền truy cập`);
        return true;
    }
    if (status === 402) {
        setCooldown(target.provider, null, AUTH_ERROR_COOLDOWN_MS, '402 - hết số dư DeepSeek, cần nạp thêm');
        return true;
    }
    if (status === 404) {
        setCooldown(target.provider, target.model, MODEL_NOT_FOUND_COOLDOWN_MS, '404 - model ID không tồn tại');
        return false;
    }
    if (RETRYABLE_STATUSES.includes(status) || err.isTimeout) {
        // Không retry tại chỗ; cho model này nghỉ rồi chuyển tiếp ngay
        setCooldown(target.provider, target.model, Math.min(OVERLOAD_COOLDOWN_MS, MAX_TRANSIENT_COOLDOWN_MS), err.isTimeout ? 'timeout' : `${status}`);
        return false;
    }
    if (err.isEmpty) {
        // Trả rỗng (thường do model reasoning nghĩ hết token) -> lần sau nhiều khả năng vẫn rỗng,
        // nghỉ một lúc để không tốn thời gian chờ vô ích mỗi lượt hỏi
        setCooldown(target.provider, target.model, EMPTY_RESPONSE_COOLDOWN_MS, 'trả về rỗng');
        return false;
    }
    // 400 (tham số không tương thích, vd response_format):
    // không cooldown, chỉ bỏ qua model này trong lượt gọi hiện tại.
    return false;
}

/**
 * Gọi AI theo fallback pool: giữ nguyên system prompt + nội dung khi chuyển model,
 * quản lý cooldown theo provider/model, giới hạn số lần thử mỗi lượt.
 *
 * Hedging: lỗi -> gọi model kế tiếp ngay; model đang chạy quá hedgeDelayMs chưa xong ->
 * gọi song song thêm model kế tiếp (tối đa MAX_PARALLEL_REQUESTS). Kết quả đầu tiên
 * hợp lệ thắng, các request còn lại bị hủy.
 */
function callMultiProviderAI({
    systemPrompt = '', userPrompt, images = [], jsonMode = false, maxTokens = 250, temperature = 0.3,
    deadlineMs = DEFAULT_CALL_DEADLINE_MS, hedgeDelayMs = HEDGE_DELAY_MS, requestTimeoutMs = null
}) {
    // requestTimeoutMs: nâng mức chờ mỗi request (mặc định 15s) cho bài dài như Chiến Báo
    const baseOpts = { systemPrompt, userPrompt, images, jsonMode, maxTokens, temperature, requestTimeoutMs };
    const errorLog = [];
    const skippedProviders = new Set();
    const startedAt = Date.now();
    const deadline = startedAt + deadlineMs;
    const cancel = new AbortController();
    let poolIndex = 0;
    let attempts = 0;
    let inFlight = 0;
    let settled = false;
    let hedgeTimer = null;

    return new Promise((resolve, reject) => {
        const finish = (err, result) => {
            if (settled) return;
            settled = true;
            clearTimeout(hedgeTimer);
            cancel.abort(); // hủy các request còn đang chạy
            if (err) reject(err); else resolve(result);
        };

        const failAll = () => {
            const aggregateErr = new Error('Tất cả AI Providers đều chưa cấu hình key, đang cooldown hoặc không thể đáp ứng.');
            aggregateErr.details = errorLog;
            finish(aggregateErr);
        };

        // Lấy target kế tiếp còn dùng được trong pool (kiểm tra cooldown tại thời điểm gọi)
        const nextTarget = () => {
            while (poolIndex < FALLBACK_POOL.length) {
                const target = FALLBACK_POOL[poolIndex++];
                const provider = PROVIDERS[target.provider];
                const key = provider.envKey();
                if (!key || skippedProviders.has(target.provider)) continue;
                if (getCooldown(target.provider, target.model)) continue;
                return { target, provider, key };
            }
            return null;
        };

        const scheduleHedge = () => {
            clearTimeout(hedgeTimer);
            if (settled || inFlight === 0 || inFlight >= MAX_PARALLEL_REQUESTS) return;
            hedgeTimer = setTimeout(() => {
                if (!settled && inFlight < MAX_PARALLEL_REQUESTS) launch();
            }, hedgeDelayMs);
        };

        // Bắt đầu 1 request mới; trả về false nếu không còn gì để thử
        const launch = () => {
            if (settled) return false;
            if (attempts >= MAX_ATTEMPTS_PER_CALL) {
                errorLog.push(`Đã đạt giới hạn ${MAX_ATTEMPTS_PER_CALL} lần thử trong 1 lượt`);
                return false;
            }
            const remaining = deadline - Date.now();
            if (remaining < MIN_ATTEMPT_TIME_MS) {
                errorLog.push(`Hết thời gian ${deadlineMs}ms cho 1 lượt gọi`);
                return false;
            }
            const next = nextTarget();
            if (!next) return false;

            const { target, provider, key } = next;
            attempts++;
            inFlight++;

            Promise.resolve()
                .then(() => provider.call(target.model, key, {
                    ...baseOpts, ...target.options, timeoutMs: remaining, signal: cancel.signal
                }))
                .then(result => {
                    if (result && result.trim()) {
                        if (!settled) console.log(`✅ [AI] ${provider.name} -> ${target.model} trả lời sau ${Date.now() - startedAt}ms (lần thử ${attempts})`);
                        return finish(null, result.trim());
                    }
                    const emptyErr = new Error('Nội dung trả về rỗng');
                    emptyErr.isEmpty = true;
                    throw emptyErr;
                })
                .catch(err => {
                    if (settled || err.name === 'CancelledError') return;
                    errorLog.push(`${provider.name} -> ${target.model}: ${err.message}`);
                    console.warn(`⚠️ [AI ${provider.name} -> ${target.model}] status=${err.status ?? '-'} lúc ${new Date().toISOString()}: ${err.message}. Đang chuyển tiếp...`);
                    if (handleTargetError(target, provider, err)) skippedProviders.add(target.provider);
                })
                .finally(() => {
                    inFlight--;
                    if (settled) return;
                    // Request này lỗi -> thay ngay bằng model kế tiếp
                    if (!launch() && inFlight === 0) failAll();
                    else scheduleHedge();
                });

            scheduleHedge();
            return true;
        };

        if (!launch()) failAll();
    });
}

/**
 * Gọi callMultiProviderAI ở jsonMode và tự động parse + tự retry 1 lần với
 * prompt "ép JSON nghiêm ngặt hơn" nếu lần đầu parse thất bại (model trả JSON
 * lỗi định dạng khá thường xuyên, nhất là các model free-tier nhỏ).
 */
async function callMultiProviderAIJson(options) {
    const rawFirst = await callMultiProviderAI({ ...options, jsonMode: true });
    try {
        return extractJsonObject(rawFirst);
    } catch (parseErr) {
        console.warn(`⚠️ Parse JSON lần 1 thất bại (${parseErr.message}), thử lại với prompt siết chặt hơn...`);
        const strictPrompt = `${options.userPrompt}\n\nCHỈ trả về đúng một đối tượng JSON hợp lệ, không thêm bất kỳ ký tự, lời dẫn, hay code fence nào khác.`;
        const rawSecond = await callMultiProviderAI({
            ...options,
            userPrompt: strictPrompt,
            jsonMode: true,
            maxTokens: Math.max(options.maxTokens || 250, 400)
        });
        return extractJsonObject(rawSecond);
    }
}

module.exports = {
    callMultiProviderAI,
    callMultiProviderAIJson,
    extractJsonObject,
    FALLBACK_POOL,
    _cooldowns: cooldowns,
};
