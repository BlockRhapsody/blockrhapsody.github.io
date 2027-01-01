// ============================================================
// 方块狂想曲 Wiki · 启动器
// 读取 config.txt → 初始化 UI / 登录 / 功能 / 搜索 / 路由
// 依赖：config.js、core.js、ui.js、features.js、search.js、auth.js
// ============================================================
(function () {
    'use strict';

    function log() {
        var config = window.WIKI_CONFIG || {};
        if (!config.ENABLE_DEBUG) return;

        var args = ['[Wiki]'].concat(Array.prototype.slice.call(arguments));
        console.log.apply(console, args);
    }

    async function start() {
        try {
            if (window.WIKI_CONFIG_API && typeof window.WIKI_CONFIG_API.loadConfig === 'function') {
                await window.WIKI_CONFIG_API.loadConfig();
            } else {
                console.warn('[Wiki] config.js 未加载，使用默认配置');
            }

            if ('scrollRestoration' in history) {
                history.scrollRestoration = 'manual';
            }

            document.body.classList.add('loaded');

            if (window.WIKI && window.WIKI.version && typeof window.WIKI.version.loadVersion === 'function') {
                window.WIKI.version.loadVersion();
            }

            if (window.WIKI_UI && typeof window.WIKI_UI.initUI === 'function') {
                window.WIKI_UI.initUI();
            }

            if (window.WIKI_AUTH && typeof window.WIKI_AUTH.initAuth === 'function') {
                window.WIKI_AUTH.initAuth();
            }

            if (window.WIKI_FEATURES && typeof window.WIKI_FEATURES.initFeatures === 'function') {
                window.WIKI_FEATURES.initFeatures();
            }

            if (window.WIKI_SEARCH && typeof window.WIKI_SEARCH.initSearch === 'function') {
                window.WIKI_SEARCH.initSearch();
            }

            if (window.WIKI && window.WIKI.router) {
                if (typeof window.WIKI.router.initRouter === 'function') {
                    window.WIKI.router.initRouter();
                }

                if (typeof window.WIKI.router.initHash === 'function') {
                    window.WIKI.router.initHash();
                }
            }

            if (window.WIKI && window.WIKI.utils && typeof window.WIKI.utils.resetScrollPosition === 'function') {
                window.WIKI.utils.resetScrollPosition();
                setTimeout(window.WIKI.utils.resetScrollPosition, 50);
                setTimeout(window.WIKI.utils.resetScrollPosition, 200);
            } else {
                window.scrollTo(0, 0);
            }

            log('启动完成');
        } catch (error) {
            console.error('[Wiki] 启动失败:', error);
            document.body.classList.add('loaded');
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();
