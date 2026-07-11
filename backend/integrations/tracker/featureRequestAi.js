const axios = require('axios');
const {
    MAX_FEATURE_REQUEST_INPUT_CHARS,
    FR_HTML_TEMPLATE_EXAMPLE,
    validateFrDescriptionHtml,
} = require('./featureRequestTemplate');

function getOpenAiConfig() {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
        const err = new Error('OPENAI_API_KEY is not configured');
        err.code = 'OPENAI_NOT_CONFIGURED';
        throw err;
    }
    return {
        apiKey,
        model: process.env.OPENAI_MODEL || 'gpt-4.1',
        baseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
        timeoutMs: Number(process.env.OPENAI_TIMEOUT_MS || 120000),
        maxCompletionTokens: Number(process.env.OPENAI_MAX_COMPLETION_TOKENS || 4096),
        reasoningEffort: process.env.OPENAI_REASONING_EFFORT || 'low',
    };
}

/** GPT-5 / o-series spend hidden reasoning tokens and need special params. */
function isReasoningModel(model) {
    const m = String(model || '').toLowerCase();
    return /^(gpt-5|o[0-9])/.test(m) || m.includes('reasoning');
}

function buildSystemPrompt() {
    return `You help product teams turn rough feature ideas into Portfolio Feature Requests for Redmine.

Output MUST be valid JSON only (no markdown fence) with this shape:
{
  "subject": "short English title, max 120 chars",
  "descriptionHtml": "full HTML description",
  "missing": ["human-readable gaps still to fill"],
  "notes": "HTML coaching for the user in English"
}

Rules:
- Rewrite everything in English only.
- descriptionHtml MUST use HTML only. Section titles use <p><strong>Section name</strong></p> — never Markdown ## headers.
- Include ALL sections from the template example below.
- Do NOT invent customer quotes, ticket numbers, or evidence. If the input lacks evidence, leave Evidence minimal and list "Evidence" in missing.
- Be strict: add items to missing only when the user must supply more detail before submit. Do not list a gap in missing if descriptionHtml already contains honest content for that area.
- Expected outcome: use one bold section header only, then plain prose for the desired result (no second bold "Desired result" sub-header). End with: "Please provide the technical solution, just the desired result."
- Business value is NOT set here.
- notes MUST be HTML. Use <p> for a short intro when needed, then <ul><li> for each follow-up item. Never cram numbered items (1) 2) 3)) into one paragraph.
- Be concise in notes; keep descriptionHtml complete but avoid redundant wording.

Template example:
${FR_HTML_TEMPLATE_EXAMPLE}`;
}

function buildCompletionPayload(model, messages, config) {
    const payload = {
        model,
        response_format: { type: 'json_object' },
        messages,
    };

    const tokenBudget = config.maxCompletionTokens;
    if (Number.isFinite(tokenBudget) && tokenBudget > 0) {
        if (isReasoningModel(model)) {
            payload.max_completion_tokens = tokenBudget;
        } else {
            payload.max_tokens = tokenBudget;
        }
    }

    if (isReasoningModel(model)) {
        payload.reasoning_effort = config.reasoningEffort;
        payload.verbosity = process.env.OPENAI_VERBOSITY || 'low';
    }

    return payload;
}

function openAiError(code, message, extra = {}) {
    const err = new Error(message);
    err.code = code;
    Object.assign(err, extra);
    return err;
}

/**
 * @param {string} rawText
 */
async function analyzeFeatureRequestDraft(rawText) {
    const input = String(rawText || '').trim();
    if (!input) {
        return { success: false, error: 'EMPTY_INPUT' };
    }
    if (input.length > MAX_FEATURE_REQUEST_INPUT_CHARS) {
        return {
            success: false,
            error: 'INPUT_TOO_LONG',
            maxChars: MAX_FEATURE_REQUEST_INPUT_CHARS,
        };
    }

    const config = getOpenAiConfig();
    const { apiKey, model, baseUrl, timeoutMs } = config;
    const messages = [
        { role: 'system', content: buildSystemPrompt() },
        {
            role: 'user',
            content: `Analyze and rewrite this feature request attempt:\n\n${input}`,
        },
    ];

    let res;
    try {
        res = await axios.post(
            `${baseUrl}/chat/completions`,
            buildCompletionPayload(model, messages, config),
            {
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                timeout: timeoutMs,
                validateStatus: () => true,
            }
        );
    } catch (err) {
        if (err.code === 'ECONNABORTED') {
            throw openAiError(
                'OPENAI_TIMEOUT',
                `OpenAI request timed out after ${timeoutMs}ms. Try OPENAI_MODEL=gpt-4.1 or OPENAI_REASONING_EFFORT=low with gpt-5.`
            );
        }
        throw err;
    }

    if (res.status < 200 || res.status >= 300) {
        const detail =
            typeof res.data === 'string'
                ? res.data.slice(0, 300)
                : JSON.stringify(res.data || {}).slice(0, 300);
        throw openAiError(
            'OPENAI_ERROR',
            `OpenAI request failed: HTTP ${res.status} — ${detail}`,
            { status: res.status }
        );
    }

    const choice = res.data?.choices?.[0];
    const content = choice?.message?.content;
    const finishReason = choice?.finish_reason;

    if (!content || !String(content).trim()) {
        const hint =
            finishReason === 'length'
                ? 'Model hit the token limit before producing output. Increase OPENAI_MAX_COMPLETION_TOKENS or use gpt-4.1.'
                : 'Model returned no content.';
        throw openAiError('OPENAI_EMPTY_RESPONSE', hint, { finishReason });
    }

    let parsed;
    try {
        parsed = JSON.parse(content);
    } catch {
        throw openAiError('OPENAI_PARSE_ERROR', 'OpenAI returned invalid JSON');
    }

    const subject = String(parsed.subject || '').trim();
    const descriptionHtml = String(parsed.descriptionHtml || '').trim();
    const validation = validateFrDescriptionHtml(descriptionHtml);
    const missing = Array.isArray(parsed.missing) ? parsed.missing.map(String) : [];
    if (!validation.ok && validation.missing.length) {
        for (const m of validation.missing) {
            if (!missing.includes(m)) missing.push(m);
        }
    }

    const ready = validation.ok && subject.length > 0 && missing.length === 0;

    return {
        success: true,
        subject,
        descriptionHtml,
        missing,
        notes: String(parsed.notes || '').trim(),
        ready,
        validation,
        model,
    };
}

module.exports = {
    analyzeFeatureRequestDraft,
    getOpenAiConfig,
    isReasoningModel,
    buildCompletionPayload,
};
