/**
 * ChatGPT Chat Navigator - Background Service Worker
 * Handles optional AI summary requests directly through the DeepSeek API.
 */

import { DEEPSEEK_API_BASE, DEEPSEEK_CHAT_COMPLETIONS_PATH } from './config.js';

const AI_SETTINGS_KEY = 'chatanchor_ai_settings';
const DEFAULT_AI_SETTINGS = {
    enabled: false,
    apiBase: DEEPSEEK_API_BASE,
    apiKey: '',
    model: 'deepseek-v4-flash',
};
const ALLOWED_API_BASE = DEEPSEEK_API_BASE;
const ALLOWED_MODELS = new Set(['deepseek-v4-flash', 'deepseek-v4-pro']);
const SUMMARY_MAX_TOKENS = 120;

const SYSTEM_PROMPT = `你是一个对话标题生成助手。根据用户和 ChatGPT 的对话内容，生成一个简洁的中文标题。
要求：
- 不超过 15 个字
- 输出语言与 ChatGPT 的回复一致
- 概括对话的核心主题
- 不要加引号或标点
- 直接输出标题，不要任何解释`;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'AI_SUMMARIZE') {
        handleSummarize(message.text)
            .then(sendResponse)
            .catch((e) => sendResponse({ error: e.message }));
        return true;
    }
});

async function getAiSettings() {
    const result = await chrome.storage.local.get(AI_SETTINGS_KEY);
    return { ...DEFAULT_AI_SETTINGS, ...(result[AI_SETTINGS_KEY] || {}) };
}

function normalizeApiBase(apiBase) {
    return String(apiBase || '').trim().replace(/\/+$/, '');
}

function validateSettings(settings) {
    if (!settings.enabled) {
        throw new Error('AI 摘要未启用，请先在侧边栏 AI 设置中启用。');
    }

    const apiBase = normalizeApiBase(settings.apiBase);
    if (apiBase !== ALLOWED_API_BASE) {
        throw new Error('当前版本仅允许使用 DeepSeek 官方 API 地址。');
    }

    const apiKey = String(settings.apiKey || '').trim();
    if (!apiKey) {
        throw new Error('请先填写 DeepSeek API Key。');
    }

    const model = String(settings.model || DEFAULT_AI_SETTINGS.model).trim();
    if (!ALLOWED_MODELS.has(model)) {
        throw new Error('DeepSeek 模型配置无效。');
    }

    return { apiBase, apiKey, model };
}

async function handleSummarize(text) {
    if (!text || !String(text).trim()) {
        throw new Error('没有可摘要的对话内容。');
    }

    const settings = validateSettings(await getAiSettings());
    const response = await fetch(`${settings.apiBase}${DEEPSEEK_CHAT_COMPLETIONS_PATH}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${settings.apiKey}`,
        },
        body: JSON.stringify({
            model: settings.model,
            messages: [
                { role: 'system', content: SYSTEM_PROMPT },
                { role: 'user', content: text },
            ],
            max_tokens: SUMMARY_MAX_TOKENS,
            temperature: 0.3,
            stream: false,
            thinking: { type: 'disabled' },
        }),
    });

    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        const message = err?.error?.message || err?.message || `DeepSeek 请求失败 (${response.status})`;
        throw new Error(message);
    }

    const data = await response.json();
    const message = data.choices?.[0]?.message || {};
    const summary = message.content?.trim() || '';
    if (!summary) {
        if (message.reasoning_content) {
            throw new Error('DeepSeek 返回了推理内容但没有最终摘要，请刷新扩展后重试。');
        }
        throw new Error('DeepSeek 未返回摘要内容。');
    }

    return { summary };
}
