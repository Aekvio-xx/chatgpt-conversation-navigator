/**
 * ChatGPT Navigator - ChatGPT 对话导航扩展
 * 为 ChatGPT 网页对话提供右侧目录，支持跳转到提问与回复
 */

(function () {
    'use strict';

    if (window.location.hostname !== 'chatgpt.com') return;

    const USER_MESSAGE_SELECTOR = '[data-chatgpt-search-unit-key$=":user"], [data-message-author-role="user"]';
    const ASSISTANT_MESSAGE_SELECTOR = '[data-chatgpt-assistant-response], [data-message-author-role="assistant"]';

    // ============================================================
    // 配置常量
    // ============================================================
    const CONFIG = {
        SELECTORS: {
            TURN: `[data-testid^="conversation-turn-"], ${USER_MESSAGE_SELECTOR}, ${ASSISTANT_MESSAGE_SELECTOR}`,
            USER_MESSAGE: USER_MESSAGE_SELECTOR,
            ASSISTANT_MESSAGE: ASSISTANT_MESSAGE_SELECTOR,
            SCROLL_CONTAINER: '[data-app-action-timeline-scroll], [data-scroll-root]',
            USER_CONTENT: '.whitespace-pre-wrap',
            ASSISTANT_CONTENT: '[data-response-body], .markdown.prose',
        },
        // 摘要最大字符数
        SUMMARY_MAX_LENGTH: 30,
        // Tooltip 最大字符数
        TOOLTIP_MAX_LENGTH: 150,
        // 重命名最大字符数
        RENAME_MAX_LENGTH: 50,
        // 面板宽度
        PANEL_WIDTH: 280,
        PANEL_MIN_WIDTH: 160,
        PANEL_MAX_WIDTH: 520,
        PANEL_WIDTH_STORAGE_KEY: 'chatanchor-panel-width',
        // 防抖延迟
        DEBOUNCE_DELAY: 200,
        // 节流延迟
        THROTTLE_DELAY: 100,
        // Tooltip 悬停延迟
        TOOLTIP_DELAY: 500,
        // 存储键前缀
        STORAGE_KEY: 'chatanchor_renames',
        AI_SETTINGS_KEY: 'chatanchor_ai_settings',
        DEEPSEEK_API_BASE: 'https://api.deepseek.com',
        DEEPSEEK_DEFAULT_MODEL: 'deepseek-v4-flash',
        // AI 摘要输入文本最大字符数
        AI_SUMMARY_MAX_LENGTH: 1000,
        // AI 摘要截断时首尾保留字符数
        AI_SUMMARY_HALF_LENGTH: 500,
    };

    // ============================================================
    // 工具函数
    // ============================================================

    /**
     * 防抖函数
     */
    function debounce(fn, delay) {
        let timer = null;
        return function (...args) {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => fn.apply(this, args), delay);
        };
    }

    /**
     * 节流函数
     */
    function throttle(fn, delay) {
        let lastTime = 0;
        return function (...args) {
            const now = Date.now();
            if (now - lastTime >= delay) {
                lastTime = now;
                fn.apply(this, args);
            }
        };
    }

    /**
     * 生成唯一 ID
     */
    function generateId() {
        return 'ca-' + Math.random().toString(36).substr(2, 9);
    }

    /**
     * 提取文本摘要
     */
    function extractSummary(element, maxLength = CONFIG.SUMMARY_MAX_LENGTH) {
        if (!element) return '(无内容)';
        const text = element.textContent?.trim() || '';
        if (text.length <= maxLength) return text;
        return text.substring(0, maxLength) + '...';
    }

    /**
     * 提取完整文本（用于 tooltip）
     */
    function extractFullText(element, maxLength = CONFIG.TOOLTIP_MAX_LENGTH) {
        if (!element) return '';
        const text = element.textContent?.trim() || '';
        if (text.length <= maxLength) return text;
        return text.substring(0, maxLength) + '...';
    }

    function safeQuerySelectorAll(root, selector) {
        if (!root || !selector) return [];
        try {
            return Array.from(root.querySelectorAll(selector));
        } catch (e) {
            console.warn('AI Chat Navigator: 选择器不可用', selector, e);
            return [];
        }
    }

    function safeMatches(element, selector) {
        if (!element || !selector) return false;
        try {
            return element.matches(selector);
        } catch (e) {
            return false;
        }
    }

    function querySelfOrDescendant(element, selector) {
        if (!element || !selector) return null;
        if (safeMatches(element, selector)) return element;
        return safeQuerySelectorAll(element, selector)[0] || null;
    }

    function inferRole(element) {
        const role = element.getAttribute('data-turn')?.toLowerCase();
        if (role === 'user' || role === 'assistant') return role;

        const message = querySelfOrDescendant(element, `${USER_MESSAGE_SELECTOR}, ${ASSISTANT_MESSAGE_SELECTOR}`);
        if (!message) return null;
        return safeMatches(message, USER_MESSAGE_SELECTOR) ? 'user' : 'assistant';
    }

    function getRoleElement(turn, type) {
        const selector = type === 'user' ? CONFIG.SELECTORS.USER_MESSAGE : CONFIG.SELECTORS.ASSISTANT_MESSAGE;
        return querySelfOrDescendant(turn, selector) || turn;
    }

    function getContentElement(turn, type) {
        const roleElement = getRoleElement(turn, type);
        const selector = type === 'user' ? CONFIG.SELECTORS.USER_CONTENT : CONFIG.SELECTORS.ASSISTANT_CONTENT;
        return querySelfOrDescendant(roleElement, selector) || roleElement || turn;
    }

    function isVisibleElement(element) {
        if (!element || !(element instanceof Element)) return false;
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }

    function getStableMessageId(element) {
        if (!element.dataset.caAnchorId) {
            element.dataset.caAnchorId = generateId();
        }
        return (
            element.getAttribute('data-testid') ||
            element.getAttribute('data-test-id') ||
            element.getAttribute('data-message-id') ||
            element.getAttribute('data-chatgpt-search-unit-key') ||
            element.id ||
            element.dataset.caAnchorId
        );
    }

    function isScrollableElement(element) {
        if (!element || !(element instanceof Element)) return false;
        const style = window.getComputedStyle(element);
        const canScroll = /(auto|scroll|overlay)/.test(style.overflowY);
        return canScroll && element.scrollHeight > element.clientHeight + 16;
    }

    function findScrollContainer() {
        const configured = safeQuerySelectorAll(document, CONFIG.SELECTORS.SCROLL_CONTAINER);
        const configuredScrollable = configured.find(isScrollableElement);
        if (configuredScrollable) return configuredScrollable;

        const likelyScrollable = safeQuerySelectorAll(document, 'main, [role="main"], [class*="conversation"], [class*="chat"], [class*="scroll"], [class*="overflow"]')
            .find(isScrollableElement);
        return likelyScrollable || window;
    }

    function getScrollTop(scrollContainer) {
        return scrollContainer === window
            ? (window.scrollY || document.documentElement.scrollTop || 0)
            : scrollContainer.scrollTop;
    }

    function setScrollTop(scrollContainer, value) {
        if (scrollContainer === window) {
            window.scrollTo(0, value);
        } else {
            scrollContainer.scrollTop = value;
        }
    }

    function getScrollPaddingTop(scrollContainer) {
        const styleTarget = scrollContainer === window ? document.documentElement : scrollContainer;
        const style = window.getComputedStyle(styleTarget);
        const scrollPadding = parseFloat(style.scrollPaddingTop) || 0;
        if (styleTarget.hasAttribute('data-app-action-timeline-scroll')) {
            // 新版 ChatGPT 通过容器内边距为聊天标题栏留出空间。
            return Math.max(scrollPadding, parseFloat(style.paddingTop) || 0);
        }
        return scrollPadding;
    }

    // ============================================================
    // 文本预处理器
    // ============================================================

    /**
     * 文本预处理器 - 将对话内容格式化为 AI 摘要所需的输入
     *
     * 扩展点说明：
     * - formatForSummarization 的 userTextReducer / assistantTextReducer 参数
     *   支持自定义文本缩减策略
     * - 当前默认策略为直接截断（truncateText）
     * - 未来可替换为 AI 摘要策略，例如：
     *   const aiReducer = async (text) => await aiService.summarize(text);
     *   TextPreprocessor.formatForSummarization({ ..., userTextReducer: aiReducer });
     */
    const TextPreprocessor = {
        /**
         * 默认文本缩减策略：直接截断
         * 超过 maxLength 时，保留首尾各 halfLength 个字符，中间用 "……" 连接
         */
        truncateText(text, maxLength = CONFIG.AI_SUMMARY_MAX_LENGTH, halfLength = CONFIG.AI_SUMMARY_HALF_LENGTH) {
            if (!text || text.length <= maxLength) return text || '';
            return text.substring(0, halfLength) + '……' + text.substring(text.length - halfLength);
        },

        /**
         * 从用户轮次 DOM 元素中提取对话对（用户提问 + AI 回答）
         */
        extractConversationPair(userTurnElement) {
            const userContent = getContentElement(userTurnElement, 'user');
            const userText = userContent?.textContent?.trim() || '';

            let assistantText = '';
            let nextTurn = userTurnElement.nextElementSibling;
            while (nextTurn && !inferRole(nextTurn)) {
                nextTurn = nextTurn.nextElementSibling;
            }
            if (nextTurn && inferRole(nextTurn) === 'assistant') {
                const assistantContent = getContentElement(nextTurn, 'assistant');
                assistantText = assistantContent?.textContent?.trim() || '';
            }

            return { userText, assistantText };
        },

        /**
         * 格式化对话文本，用于发送给 AI 摘要
         * @param {Object} options
         * @param {string} options.userText - 用户提问文本
         * @param {string} options.assistantText - AI 回答文本
         * @param {Function} [options.userTextReducer] - 用户文本缩减策略（扩展点，可替换为 AI 摘要）
         * @param {Function} [options.assistantTextReducer] - AI 回答文本缩减策略（扩展点）
         * @returns {string} 格式化后的文本
         */
        formatForSummarization({ userText, assistantText, userTextReducer, assistantTextReducer }) {
            const uReducer = userTextReducer || this.truncateText.bind(this);
            const aReducer = assistantTextReducer || this.truncateText.bind(this);

            const processedUser = uReducer(userText);
            const processedAssistant = aReducer(assistantText);

            return `User's Prompt:\n${processedUser}\nAI's Answer:\n${processedAssistant}`;
        },
    };

    // ============================================================
    // AI 摘要服务
    // ============================================================

    /**
     * AI 摘要服务 - 通过 background service worker 调用后端代理
     */
    const AISummarizerService = {
        /**
         * 检查服务是否可用
         */
        async isAvailable() {
            return typeof chrome !== 'undefined' && !!chrome.runtime?.sendMessage;
        },

        /**
         * 对文本进行摘要（通过 background service worker 调用 DeepSeek API）
         */
        async summarize(text) {
            return new Promise((resolve, reject) => {
                chrome.runtime.sendMessage({ type: 'AI_SUMMARIZE', text }, (response) => {
                    if (chrome.runtime.lastError) {
                        reject(new Error(chrome.runtime.lastError.message));
                        return;
                    }
                    if (response?.error) {
                        reject(new Error(response.error));
                        return;
                    }
                    resolve(response?.summary || '');
                });
            });
        },
    };

    // ============================================================
    // 目录数据管理
    // ============================================================
    class TocManager {
        constructor() {
            this.items = [];
            this.activeItemId = null;
        }

        /**
         * 扫描页面消息并生成目录
         * 每个目录项对应一个可滚动的用户或 AI 消息节点
         */
        scan() {
            const turns = safeQuerySelectorAll(document, CONFIG.SELECTORS.TURN);
            const newItems = [];

            for (const turn of turns) {
                if (turn.closest('#chatanchor-panel')) continue;

                const type = inferRole(turn);
                if (!type || newItems.some((item) => item.type === type && item.element.contains(turn))) continue;

                const contentElement = getContentElement(turn, type);
                if (!isVisibleElement(contentElement)) continue;

                const summary = extractSummary(contentElement);
                if (!summary) continue;
                const fullText = extractFullText(contentElement);

                newItems.push({
                    id: getStableMessageId(turn),
                    index: newItems.length + 1,
                    type,
                    summary,
                    fullText,
                    element: turn,
                });
            }

            this.items = newItems;
            return this.items;
        }

        /**
         * 获取所有目录项
         */
        getItems() {
            return this.items;
        }

        /**
         * 设置当前活跃的目录项
         */
        setActiveItem(id) {
            this.activeItemId = id;
        }

        /**
         * 获取当前活跃的目录项 ID
         */
        getActiveItemId() {
            return this.activeItemId;
        }
    }

    // ============================================================
    // 目录面板 UI
    // ============================================================
    class TocPanel {
        constructor(tocManager) {
            this.tocManager = tocManager;
            this.panel = null;
            this.listContainer = null;
            this.railContainer = null;
            this.searchInput = null;
            this.isCollapsed = false;
            this.searchTerm = '';
            this.isScrolling = false;      // 滚动状态标记
            this.scrollTargetId = null;    // 目标目录项 ID
            this.scrollEndTimer = null;    // 滚动结束检测计时器
            this.boundScrollEndHandler = null; // 滚动结束处理函数引用
            this.jumpTargetId = null;      // 跳转目标 ID
            this.tooltip = null;           // Tooltip 元素
            this.tooltipTimer = null;      // Tooltip 延迟计时器
            this.customNames = {};         // 自定义名称缓存
            this.editingItemId = null;     // 当前正在编辑的项目 ID
            this.summarizingItemId = null; // 当前正在 AI 摘要的项目 ID
            this.conversationId = this.getConversationId(); // 当前对话 ID
            this.aiSettings = this.getDefaultAiSettings();
            this.isSettingsOpen = false;
            this.settingsPanel = null;
            this.settingsStatus = null;
            this.resizeHandle = null;
            this.isResizing = false;
            this.eventsBound = false;
        }

        /**
         * 获取当前对话 ID
         */
        getConversationId() {
            const path = window.location.pathname;
            const routeId = path.match(/\/c\/([a-zA-Z0-9-]+)/)?.[1] || `${path}${window.location.search}`;
            return `chatgpt:${routeId}`;
        }

        getDefaultAiSettings() {
            return {
                enabled: false,
                apiBase: CONFIG.DEEPSEEK_API_BASE,
                apiKey: '',
                model: CONFIG.DEEPSEEK_DEFAULT_MODEL,
            };
        }

        async loadAiSettings() {
            try {
                const result = await chrome.storage.local.get(CONFIG.AI_SETTINGS_KEY);
                this.aiSettings = {
                    ...this.getDefaultAiSettings(),
                    ...(result[CONFIG.AI_SETTINGS_KEY] || {}),
                };
                this.updateAiSettingsUI();
                this.render();
            } catch (e) {
                console.warn('AI Chat Navigator: 加载 AI 设置失败', e);
                this.aiSettings = this.getDefaultAiSettings();
            }
        }

        async saveAiSettings(settings) {
            const nextSettings = {
                ...this.getDefaultAiSettings(),
                ...settings,
                apiBase: CONFIG.DEEPSEEK_API_BASE,
                apiKey: (settings.apiKey || '').trim(),
            };

            try {
                await chrome.storage.local.set({ [CONFIG.AI_SETTINGS_KEY]: nextSettings });
                this.aiSettings = nextSettings;
                this.updateAiSettingsUI();
                this.render();
                this.setSettingsStatus('AI 设置已保存');
            } catch (e) {
                console.warn('AI Chat Navigator: 保存 AI 设置失败', e);
                this.setSettingsStatus('AI 设置保存失败', true);
            }
        }

        updateAiSettingsUI() {
            if (!this.settingsPanel) return;

            const enabledInput = this.settingsPanel.querySelector('.ca-ai-enabled');
            const apiBaseInput = this.settingsPanel.querySelector('.ca-ai-api-base');
            const apiKeyInput = this.settingsPanel.querySelector('.ca-ai-api-key');
            const modelSelect = this.settingsPanel.querySelector('.ca-ai-model');

            if (enabledInput) enabledInput.checked = !!this.aiSettings.enabled;
            if (apiBaseInput) apiBaseInput.value = CONFIG.DEEPSEEK_API_BASE;
            if (apiKeyInput && document.activeElement !== apiKeyInput) apiKeyInput.value = this.aiSettings.apiKey || '';
            if (modelSelect) modelSelect.value = this.aiSettings.model || CONFIG.DEEPSEEK_DEFAULT_MODEL;
        }

        setSettingsStatus(message, isError = false) {
            if (!this.settingsStatus) return;
            this.settingsStatus.textContent = message || '';
            this.settingsStatus.classList.toggle('ca-ai-settings-error', !!isError);
        }

        /**
         * 加载自定义名称
         */
        async loadCustomNames() {
            try {
                const result = await chrome.storage.local.get(CONFIG.STORAGE_KEY);
                const allRenames = result[CONFIG.STORAGE_KEY] || {};
                this.customNames = allRenames[this.conversationId] || {};
                this.render(); // 加载完成后更新 UI
            } catch (e) {
                console.warn('AI Chat Navigator: 加载自定义名称失败', e);
                this.customNames = {};
            }
        }

        /**
         * 保存自定义名称
         */
        async saveCustomName(itemId, newName) {
            try {
                const result = await chrome.storage.local.get(CONFIG.STORAGE_KEY);
                const allRenames = result[CONFIG.STORAGE_KEY] || {};

                if (!allRenames[this.conversationId]) {
                    allRenames[this.conversationId] = {};
                }

                if (newName && newName.trim()) {
                    allRenames[this.conversationId][itemId] = newName.trim();
                    this.customNames[itemId] = newName.trim();
                } else {
                    // 空名称则删除自定义名称
                    delete allRenames[this.conversationId][itemId];
                    delete this.customNames[itemId];
                }

                await chrome.storage.local.set({ [CONFIG.STORAGE_KEY]: allRenames });
            } catch (e) {
                console.warn('AI Chat Navigator: 保存自定义名称失败', e);
            }
        }

        /**
         * 获取显示名称（自定义名称优先）
         */
        getDisplayName(item) {
            return item.summary;
        }

        ensureFloatingMarkup() {
            if (!this.panel) return;
            if (this.panel.querySelector('.ca-rail') && this.panel.querySelector('.ca-popover .ca-list')) {
                return;
            }

            this.panel.innerHTML = `
        <div class="ca-rail" aria-hidden="true"></div>
        <div class="ca-popover" role="navigation" aria-label="Conversation navigation">
          <div class="ca-list"></div>
        </div>
      `;
        }

        /**
         * 创建面板 DOM
         */
        create() {
            if (document.getElementById('chatanchor-panel')) {
                this.panel = document.getElementById('chatanchor-panel');
                this.ensureFloatingMarkup();
                this.insertPanelIntoLayout();
                this.insertExpandButton();
                this.listContainer = this.panel.querySelector('.ca-list');
                this.railContainer = this.panel.querySelector('.ca-rail');
                this.bindEvents();
                return;
            }

            this.panel = document.createElement('div');
            this.panel.id = 'chatanchor-panel';
            this.ensureFloatingMarkup();
            this.insertPanelIntoLayout();
            this.insertExpandButton();

            this.listContainer = this.panel.querySelector('.ca-list');
            this.railContainer = this.panel.querySelector('.ca-rail');
            this.bindEvents();
        }

        /**
         * 移除旧版展开按钮
         */
        insertExpandButton() {
            const oldButton = document.getElementById('chatanchor-expand-btn');
            if (oldButton?.parentElement) {
                oldButton.remove();
            }
        }

        /**
         * 将面板插入到当前聊天页面
         * 找到主内容区的 flex 容器，将面板作为其最后一个子元素插入，
         * 利用 flex 布局自动压缩主内容区宽度
         */
        insertPanelIntoLayout() {
            if (this.panel && this.panel.parentElement !== document.body) {
                document.body.appendChild(this.panel);
            }
        }

        toggleSettings() {
            this.isSettingsOpen = !this.isSettingsOpen;
            if (this.settingsPanel) {
                this.settingsPanel.hidden = !this.isSettingsOpen;
            }
            this.updateAiSettingsUI();
            if (this.isSettingsOpen) {
                this.setSettingsStatus('');
            }
        }

        bindAiSettingsEvents() {
            if (!this.settingsPanel) return;

            const enabledInput = this.settingsPanel.querySelector('.ca-ai-enabled');
            const apiKeyInput = this.settingsPanel.querySelector('.ca-ai-api-key');
            const modelSelect = this.settingsPanel.querySelector('.ca-ai-model');

            const saveCurrentSettings = debounce(() => {
                this.saveAiSettings({
                    enabled: !!enabledInput?.checked,
                    apiBase: CONFIG.DEEPSEEK_API_BASE,
                    apiKey: apiKeyInput?.value || '',
                    model: modelSelect?.value || CONFIG.DEEPSEEK_DEFAULT_MODEL,
                });
            }, CONFIG.DEBOUNCE_DELAY);

            enabledInput?.addEventListener('change', saveCurrentSettings);
            apiKeyInput?.addEventListener('input', saveCurrentSettings);
            modelSelect?.addEventListener('change', saveCurrentSettings);
        }

        clampPanelWidth(width) {
            const viewportMax = Math.floor(window.innerWidth * 0.5);
            const maxWidth = Math.max(CONFIG.PANEL_MIN_WIDTH, Math.min(CONFIG.PANEL_MAX_WIDTH, viewportMax));
            return Math.min(Math.max(width, CONFIG.PANEL_MIN_WIDTH), maxWidth);
        }

        setPanelWidth(width, shouldSave = false) {
            const nextWidth = this.clampPanelWidth(width);
            this.panel.style.setProperty('--ca-panel-width', `${nextWidth}px`);
            if (shouldSave) {
                try {
                    localStorage.setItem(CONFIG.PANEL_WIDTH_STORAGE_KEY, String(nextWidth));
                } catch (e) {
                console.warn('AI Chat Navigator: 无法保存面板宽度', e);
                }
            }
        }

        restorePanelWidth() {
            try {
                const storedWidth = parseInt(localStorage.getItem(CONFIG.PANEL_WIDTH_STORAGE_KEY), 10);
                this.setPanelWidth(Number.isFinite(storedWidth) ? storedWidth : CONFIG.PANEL_WIDTH);
            } catch (e) {
                console.warn('AI Chat Navigator: 无法恢复面板宽度', e);
                this.setPanelWidth(CONFIG.PANEL_WIDTH);
            }
        }

        bindResizeEvents() {
            if (!this.resizeHandle) return;

            this.resizeHandle.addEventListener('mousedown', (e) => {
                if (e.button !== 0 || this.isCollapsed) return;

                e.preventDefault();
                this.isResizing = true;

                const startX = e.clientX;
                const startWidth = this.panel.getBoundingClientRect().width;

                this.panel.classList.add('ca-resizing');
                document.body.classList.add('ca-resize-active');

                const onMouseMove = (moveEvent) => {
                    if (!this.isResizing) return;
                    const nextWidth = startWidth + (startX - moveEvent.clientX);
                    this.setPanelWidth(nextWidth);
                };

                const onMouseUp = () => {
                    if (!this.isResizing) return;

                    this.isResizing = false;
                    this.panel.classList.remove('ca-resizing');
                    document.body.classList.remove('ca-resize-active');
                    this.setPanelWidth(this.panel.getBoundingClientRect().width, true);

                    document.removeEventListener('mousemove', onMouseMove);
                    document.removeEventListener('mouseup', onMouseUp);
                };

                document.addEventListener('mousemove', onMouseMove);
                document.addEventListener('mouseup', onMouseUp);
            });

            window.addEventListener('resize', () => {
                if (!this.isCollapsed) {
                    this.setPanelWidth(this.panel.getBoundingClientRect().width, true);
                }
            });
        }

        /**
         * 绑定事件
         */
        bindEvents() {
            if (this.eventsBound || !this.panel) return;
            this.eventsBound = true;

            this.panel.addEventListener('click', (e) => {
                const item = e.target.closest('.ca-rail-mark, .ca-item');
                if (!item || !this.panel.contains(item) || !item.dataset.id) return;

                e.preventDefault();
                e.stopPropagation();
                this.hideTooltip();
                this.currentHoverId = null;
                this.scrollToItem(item.dataset.id);
            });

        }

        /**
         * 开始重命名
         */
        startRename(itemId) {
            this.editingItemId = itemId;
            this.hideTooltip();
            this.render();

            // 添加点击外部取消的监听器
            setTimeout(() => {
                this.clickOutsideHandler = (e) => {
                    const editingItem = this.listContainer.querySelector('.ca-item-editing');
                    if (editingItem && !editingItem.contains(e.target)) {
                        this.cancelRename();
                    }
                };
                document.addEventListener('mousedown', this.clickOutsideHandler);
            }, 0);
        }

        /**
         * 确认重命名
         */
        async confirmRename() {
            const input = this.listContainer.querySelector('.ca-rename-input');
            if (input && this.editingItemId) {
                const newName = input.value.trim().substring(0, CONFIG.RENAME_MAX_LENGTH);
                await this.saveCustomName(this.editingItemId, newName);
                this.editingItemId = null;
                // 移除点击外部监听器
                if (this.clickOutsideHandler) {
                    document.removeEventListener('mousedown', this.clickOutsideHandler);
                    this.clickOutsideHandler = null;
                }
                this.render();
            }
        }

        /**
         * 取消重命名
         */
        cancelRename() {
            this.editingItemId = null;
            // 移除点击外部监听器
            if (this.clickOutsideHandler) {
                document.removeEventListener('mousedown', this.clickOutsideHandler);
                this.clickOutsideHandler = null;
            }
            this.render();
        }

        /**
         * AI 摘要并自动重命名
         */
        async aiSummarize(itemId) {
            // 防止重复触发
            if (this.summarizingItemId) return;

            // 检查 AI 可用性
            const available = await AISummarizerService.isAvailable();
            if (!available) {
                console.warn('AI Chat Navigator: Summarizer API 不可用，请确保使用支持内置 AI 的 Chrome 浏览器');
                return;
            }

            if (!this.aiSettings.enabled) {
                this.setSettingsStatus('请先在 AI 设置中启用摘要', true);
                if (!this.isSettingsOpen) this.toggleSettings();
                return;
            }

            if (!(this.aiSettings.apiKey || '').trim()) {
                this.setSettingsStatus('请先填写 DeepSeek API Key', true);
                if (!this.isSettingsOpen) this.toggleSettings();
                return;
            }

            // 查找对应的目录项
            const tocItem = this.tocManager.getItems().find((i) => i.id === itemId);
            if (!tocItem || !tocItem.element) return;

            // 设置摘要状态并更新 UI
            this.summarizingItemId = itemId;
            this.hideTooltip();
            this.render();

            try {
                // 提取对话内容
                const { userText, assistantText } = TextPreprocessor.extractConversationPair(tocItem.element);

                // 格式化文本
                const inputText = TextPreprocessor.formatForSummarization({ userText, assistantText });

                // 调用 AI 摘要
                const summary = await AISummarizerService.summarize(inputText);

                // 截取摘要结果到最大长度并保存
                const newName = (summary || '').trim().substring(0, CONFIG.RENAME_MAX_LENGTH);
                if (newName) {
                    await this.saveCustomName(itemId, newName);
                }
            } catch (e) {
                console.warn('AI Chat Navigator: AI 摘要失败', e);
                this.setSettingsStatus(e.message || 'AI 摘要失败', true);
            } finally {
                // 清除摘要状态并更新 UI
                this.summarizingItemId = null;
                this.render();
            }
        }

        /**
         * 渲染目录列表
         */
        render() {
            if (!this.panel || !this.listContainer || !this.railContainer) return;

            const items = this.tocManager.getItems();
            const activeId = this.tocManager.getActiveItemId();
            this.panel.classList.toggle('ca-has-items', items.length > 0);

            const railHtml = items
                .map((item) => {
                    const typeClass = item.type === 'user' ? 'ca-type-user' : 'ca-type-assistant';
                    const isActive = item.id === activeId || item.id === this.jumpTargetId;
                    const displayName = this.getDisplayName(item);
                    const typeLabel = item.type === 'user' ? 'User' : 'AI';

                    return `
          <button type="button" class="ca-rail-mark ${typeClass} ${isActive ? 'ca-mark-active' : ''}" data-id="${this.escapeAttr(item.id)}" title="${this.escapeAttr(`${typeLabel}: ${displayName}`)}"></button>
        `;
                })
                .join('');

            const listHtml = items
                .map((item) => {
                    const typeClass = item.type === 'user' ? 'ca-type-user' : 'ca-type-assistant';
                    const isActive = item.id === activeId || item.id === this.jumpTargetId;
                    const displayName = this.getDisplayName(item);
                    const typeLabel = item.type === 'user' ? 'User' : 'AI';
                    const title = item.fullText || displayName;

                    return `
          <button type="button" class="ca-item ${typeClass} ${isActive ? 'ca-item-active' : ''}" data-id="${this.escapeAttr(item.id)}" title="${this.escapeAttr(`${typeLabel}: ${title}`)}">
            <span class="ca-item-summary">${this.escapeHtml(displayName)}</span>
            <span class="ca-item-line" aria-hidden="true"></span>
          </button>
        `;
                })
                .join('');

            const nextRenderedHtml = `${railHtml}::${listHtml}`;
            if (nextRenderedHtml === this._lastRenderedHtml) return;

            this._lastRenderedHtml = nextRenderedHtml;
            this.railContainer.innerHTML = railHtml;
            this.listContainer.innerHTML = listHtml;
        }

        /**
         * 转义 HTML 属性
         */
        escapeAttr(text) {
            return String(text ?? '')
                .replace(/&/g, '&amp;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
        }

        /**
         * 延迟显示 Tooltip
         */
        scheduleTooltip(itemEl) {
            // 只清除计时器，不清除已显示的 tooltip
            if (this.tooltipTimer) {
                clearTimeout(this.tooltipTimer);
                this.tooltipTimer = null;
            }

            const itemId = itemEl.dataset.id;

            this.tooltipTimer = setTimeout(() => {
                // 检查元素是否还存在且仍在悬停
                if (this.currentHoverId === itemId) {
                    // 重新获取元素（可能已被 render 替换）
                    const currentItem = this.listContainer.querySelector(`[data-id="${itemId}"]`);
                    if (currentItem) {
                        const fullText = currentItem.dataset.fulltext;
                        if (fullText && fullText.length > 0) {
                            this.showTooltip(currentItem, fullText);
                        }
                    }
                }
            }, CONFIG.TOOLTIP_DELAY);
        }

        /**
         * 显示 Tooltip
         */
        showTooltip(itemEl, text) {
            this.hideTooltip();

            this.tooltip = document.createElement('div');
            this.tooltip.className = 'ca-tooltip';
            this.tooltip.textContent = text;

            // 定位 Tooltip
            const rect = itemEl.getBoundingClientRect();
            const panelRect = this.panel.getBoundingClientRect();

            this.tooltip.style.left = `${rect.left - panelRect.left}px`;
            this.tooltip.style.top = `${rect.bottom - panelRect.top + 5}px`;
            this.tooltip.style.maxWidth = `${panelRect.width - 20}px`;

            this.panel.appendChild(this.tooltip);
        }

        /**
         * 隐藏 Tooltip
         */
        hideTooltip() {
            if (this.tooltipTimer) {
                clearTimeout(this.tooltipTimer);
                this.tooltipTimer = null;
            }
            if (this.tooltip) {
                this.tooltip.remove();
                this.tooltip = null;
            }
        }

        /**
         * 刷新目录
         */
        refresh() {
            // 检查对话 ID 是否变更（处理路由切换）
            const currentConvId = this.getConversationId();
            if (this.conversationId !== currentConvId) {
                // console.log(`AI Chat Navigator: 对话切换 ${this.conversationId} -> ${currentConvId}`);
                this.conversationId = currentConvId;
                this.loadCustomNames();
            }

            // 确保面板在正确的 DOM 位置（SPA 路由切换可能导致容器重建）
            this.insertPanelIntoLayout();
            // 确保展开按钮在正确的 DOM 位置（SPA 路由切换会重建 header）
            this.insertExpandButton();

            // 如果正在滚动、正在重命名或正在 AI 摘要，跳过刷新以避免干扰
            if (this.isScrolling || this.editingItemId || this.summarizingItemId) return;
            this.tocManager.scan();
            this.render();
        }

        /**
         * 滚动到指定项
         * 使用自定义滚动动画解决 content-visibility 导致的首次跳转不准问题：
         * 在动画每一帧中重新计算目标元素位置，确保即使布局变化也能准确定位
         */
        scrollToItem(id) {
            const item = this.tocManager.getItems().find((i) => i.id === id);
            if (!item || !item.element) return;

            // 设置滚动状态和目标 ID
            this.isScrolling = true;
            this.scrollTargetId = id;
            this.scrollTargetElement = item.element;

            // 立即设置跳转目标指示器
            this.jumpTargetId = id;
            this.updateJumpIndicator(id);

            const scrollContainer = findScrollContainer();

            // 取消之前的滚动动画
            if (this.scrollAnimationId) {
                cancelAnimationFrame(this.scrollAnimationId);
            }

            // 启动自定义滚动动画
            this.animateScrollToElement(item.element, scrollContainer);
        }

        /**
         * 自定义滚动动画
         * 在每一帧中重新计算目标位置，适应 content-visibility 导致的布局变化
         */
        animateScrollToElement(targetElement, scrollContainer) {
            const duration = 500; // 动画持续时间（毫秒）
            const startTime = performance.now();
            const startScrollTop = getScrollTop(scrollContainer);

            // 计算目标位置
            const containerTop = scrollContainer === window ? 0 : scrollContainer.getBoundingClientRect().top;
            const scrollPaddingTop = getScrollPaddingTop(scrollContainer);

            const getTargetScrollTop = () => {
                const elementRect = targetElement.getBoundingClientRect();
                // 目标：让元素顶部对齐到 scroll-padding-top 的位置
                return getScrollTop(scrollContainer) + elementRect.top - containerTop - scrollPaddingTop;
            };

            // 缓动函数：easeOutCubic，使滚动更自然
            const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

            const animate = (currentTime) => {
                const elapsed = currentTime - startTime;
                const progress = Math.min(elapsed / duration, 1);
                const easedProgress = easeOutCubic(progress);

                // 在每一帧中重新计算目标位置（关键：适应布局变化）
                const currentTargetScrollTop = getTargetScrollTop();

                // 计算当前帧应该滚动到的位置
                // 使用动态目标位置，而不是固定的初始目标位置
                const newScrollTop = startScrollTop + (currentTargetScrollTop - startScrollTop) * easedProgress;

                setScrollTop(scrollContainer, newScrollTop);

                if (progress < 1) {
                    // 继续动画
                    this.scrollAnimationId = requestAnimationFrame(animate);
                } else {
                    // 动画结束，进行最终精确定位
                    const finalTargetScrollTop = getTargetScrollTop();
                    setScrollTop(scrollContainer, finalTargetScrollTop);

                    // 清理动画 ID
                    this.scrollAnimationId = null;

                    // 触发滚动结束处理
                    this.onScrollAnimationEnd();
                }
            };

            // 开始动画
            this.scrollAnimationId = requestAnimationFrame(animate);
        }

        /**
         * 自定义滚动动画结束处理
         */
        onScrollAnimationEnd() {
            // 清理目标元素引用
            this.scrollTargetElement = null;

            // 更新高亮到目标项
            if (this.scrollTargetId) {
                this.updateActiveItemUI(this.scrollTargetId);
                this.tocManager.setActiveItem(this.scrollTargetId);
                this.jumpTargetId = null;
                this.scrollTargetId = null;
            }

            // 重置滚动状态
            this.isScrolling = false;
            this.refresh();
        }

        /**
         * 设置滚动结束检测
         * 使用防抖检测滚动是否真正停止（200ms 无新滚动事件）
         */
        setupScrollEndDetection(scrollContainer) {
            const scrollTarget = scrollContainer || window;

            // 清理之前的监听器
            if (this.boundScrollEndHandler) {
                scrollTarget.removeEventListener('scroll', this.boundScrollEndHandler);
            }
            if (this.scrollEndTimer) {
                clearTimeout(this.scrollEndTimer);
            }

            // 创建滚动结束处理函数
            this.boundScrollEndHandler = () => {
                // 每次滚动事件发生时，重置计时器
                if (this.scrollEndTimer) {
                    clearTimeout(this.scrollEndTimer);
                }

                // 200ms 内无新滚动事件，认为滚动已结束
                this.scrollEndTimer = setTimeout(() => {
                    this.onScrollEnd(scrollTarget);
                }, 200);
            };

            // 添加滚动监听
            scrollTarget.addEventListener('scroll', this.boundScrollEndHandler, { passive: true });

            // 立即触发一次检测（处理已经在目标位置的情况）
            this.boundScrollEndHandler();
        }

        /**
         * 滚动结束时的处理
         */
        onScrollEnd(scrollTarget) {
            // 移除滚动监听器
            if (this.boundScrollEndHandler) {
                scrollTarget.removeEventListener('scroll', this.boundScrollEndHandler);
                this.boundScrollEndHandler = null;
            }

            // 恢复目标元素的 scroll-margin-top 样式
            if (this.pendingScrollMarginRestore) {
                const { element, value } = this.pendingScrollMarginRestore;
                if (element) {
                    element.style.scrollMarginTop = value || '';
                }
                this.pendingScrollMarginRestore = null;
            }

            // 清理目标元素引用
            this.scrollTargetElement = null;

            // 现在才更新高亮到目标项
            if (this.scrollTargetId) {
                this.updateActiveItemUI(this.scrollTargetId);
                this.tocManager.setActiveItem(this.scrollTargetId);
                this.jumpTargetId = null;
                this.scrollTargetId = null;
            }

            // 重置滚动状态
            this.isScrolling = false;
        }

        /**
         * 更新跳转目标指示器
         */
        updateJumpIndicator(activeId) {
            this.updateActiveItemUI(activeId);
        }

        /**
         * 通过 DOM 操作更新活跃项 UI（避免完整重新渲染）
         */
        updateActiveItemUI(activeId) {
            if (!this.panel) return;
            this.panel.querySelectorAll('.ca-item-active').forEach((element) => {
                element.classList.remove('ca-item-active');
            });
            this.panel.querySelectorAll('.ca-mark-active').forEach((element) => {
                element.classList.remove('ca-mark-active');
            });
            this.panel.querySelectorAll('[data-id]').forEach((element) => {
                if (element.dataset.id !== activeId) return;
                if (element.classList.contains('ca-item')) {
                    element.classList.add('ca-item-active');
                }
                if (element.classList.contains('ca-rail-mark')) {
                    element.classList.add('ca-mark-active');
                }
            });
        }

        /**
         * 切换折叠状态
         */
        toggleCollapse() {
            this.isCollapsed = !this.isCollapsed;
            this.panel.classList.toggle('ca-collapsed', this.isCollapsed);
            // 按钮始终显示
            this.collapseBtn.style.display = 'flex';
            this.saveState();
        }

        /**
         * 保存状态
         */
        saveState() {
            try {
                localStorage.setItem('chatanchor-collapsed', JSON.stringify(this.isCollapsed));
            } catch (e) {
                console.warn('AI Chat Navigator: 无法保存状态', e);
            }
        }

        /**
         * 恢复状态
         */
        restoreState() {
            try {
                const collapsed = localStorage.getItem('chatanchor-collapsed');
                if (collapsed) {
                    this.isCollapsed = JSON.parse(collapsed);
                    if (this.isCollapsed) {
                        this.panel.classList.add('ca-collapsed');
                        this.collapseBtn.style.display = 'flex';
                    }
                }
            } catch (e) {
                console.warn('AI Chat Navigator: 无法恢复状态', e);
            }
        }

        /**
         * 更新活跃项（基于滚动位置）
         */
        updateActiveByScroll() {
            // 如果正在用户触发的滚动动画中，跳过更新以避免高亮闪烁
            if (this.isScrolling) return;

            const items = this.tocManager.getItems();
            if (items.length === 0) return;

            // 用视口上方约 1/3 处作为当前位置参考线，适配 window 与内部容器滚动。
            let activeItem = null;
            let nearestItem = null;
            let nearestDistance = Number.POSITIVE_INFINITY;
            const activationLine = Math.min(Math.max(window.innerHeight * 0.32, 120), 260);

            for (const item of items) {
                if (!item.element) continue;
                const rect = item.element.getBoundingClientRect();
                if (rect.bottom < 0 || rect.top > window.innerHeight) {
                    continue;
                }

                const distance = Math.abs(rect.top - activationLine);
                if (distance < nearestDistance) {
                    nearestDistance = distance;
                    nearestItem = item;
                }

                if (rect.top <= activationLine) {
                    activeItem = item;
                }
            }

            const nextActiveItem = activeItem || nearestItem;
            if (nextActiveItem && nextActiveItem.id !== this.tocManager.getActiveItemId()) {
                this.tocManager.setActiveItem(nextActiveItem.id);
                this.render();

                // 滚动目录列表使活跃项可见
                const activeEl = this.listContainer.querySelector('.ca-item-active');
                if (activeEl) {
                    activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                }
            }
        }

        /**
         * HTML 转义
         */
        escapeHtml(text) {
            const div = document.createElement('div');
            div.textContent = text;
            return div.innerHTML;
        }
    }

    // ============================================================
    // 主程序
    // ============================================================
    class ChatGPTNavigator {
        constructor() {
            this.tocManager = new TocManager();
            this.tocPanel = new TocPanel(this.tocManager);
            this.observer = null;
            this.scrollHandler = null;
            this.scrollTarget = null;
            this.boundScrollTarget = null;
        }

        /**
         * 初始化
         */
        init() {
            // 等待页面加载完成
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => this.setup());
            } else {
                this.setup();
            }
        }

        /**
         * 设置
         */
        async setup() {
            // 延迟执行以确保聊天页面完全加载
            setTimeout(async () => {
                this.tocPanel.create();
                await this.tocPanel.loadCustomNames();
                await this.tocPanel.loadAiSettings();
                this.tocPanel.refresh();
                this.setupObserver();
                this.setupScrollListener();
                console.log('ChatGPT Navigator 初始化完成');
            }, 1000);
        }

        /**
         * 设置 MutationObserver 监听 DOM 变化
         */
        setupObserver() {
            const target = document.body;

            this.observer = new MutationObserver(
                debounce(() => {
                    this.tocPanel.refresh();
                }, CONFIG.DEBOUNCE_DELAY * 2)
            );

            this.observer.observe(target, {
                childList: true,
                subtree: true,
            });
        }

        /**
         * 设置滚动监听
         */
        setupScrollListener() {
            if (!this.scrollHandler) {
                this.scrollHandler = throttle(() => {
                    this.tocPanel.updateActiveByScroll();
                    this.bindCurrentScrollContainer();
                }, CONFIG.THROTTLE_DELAY);

                window.addEventListener('scroll', this.scrollHandler, { passive: true });
                document.addEventListener('scroll', this.scrollHandler, { passive: true, capture: true });
            }

            this.bindCurrentScrollContainer();
            this.tocPanel.updateActiveByScroll();
        }

        bindCurrentScrollContainer() {
            const scrollContainer = findScrollContainer();
            if (scrollContainer === this.boundScrollTarget) return;

            if (this.boundScrollTarget && this.boundScrollTarget !== window) {
                this.boundScrollTarget.removeEventListener('scroll', this.scrollHandler);
            }

            this.boundScrollTarget = scrollContainer;
            this.scrollTarget = scrollContainer;

            if (scrollContainer !== window) {
                scrollContainer.addEventListener('scroll', this.scrollHandler, { passive: true });
            }
        }

        /**
         * 销毁
         */
        destroy() {
            if (this.observer) {
                this.observer.disconnect();
            }
            if (this.scrollHandler) {
                window.removeEventListener('scroll', this.scrollHandler);
                document.removeEventListener('scroll', this.scrollHandler, { capture: true });
                if (this.boundScrollTarget && this.boundScrollTarget !== window) {
                    this.boundScrollTarget.removeEventListener('scroll', this.scrollHandler);
                }
            }
        }
    }

    // ============================================================
    // 启动
    // ============================================================
    const app = new ChatGPTNavigator();
    app.init();
})();
