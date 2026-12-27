// ============================================================
// 方块狂想曲 Wiki · 配置加载
// 读取根目录 config.txt，合并默认值，挂到 window.WIKI_CONFIG
// 依赖：无。
// ============================================================
(function () {
    'use strict';

    var DEFAULTS = {
        ENABLE_DEBUG: false,

        ENABLE_VERSION_CHECK: true,
        ENABLE_PAGE_CACHE: true,
        CACHE_MAX_AGE: 300000,

        ENABLE_HASH_ROUTING: true,
        ENABLE_PAGE_SCRIPT_EXEC: true,

        ENABLE_SIDEBAR: true,
        ENABLE_CARDS: true,
        ENABLE_MOBILE_SIDEBAR: true,
        ENABLE_AUTH_UI: true,

        ENABLE_ROOM_BANNER: true,

        ENABLE_SHUTDOWN_BANNER: true,
        ENABLE_HOME_SHUTDOWN_NOTICE: true,

        ENABLE_QUOTES: true,
        QUOTE_INTERVAL: 8000,
        ENABLE_GISCUS: true,
        ENABLE_IMAGE_GALLERY: true
    };

    var CONFIG = Object.assign({}, DEFAULTS);
    window.WIKI_CONFIG = CONFIG;

    function parseValue(raw) {
        var v = String(raw == null ? '' : raw).trim();

        if ((v.charAt(0) === '"' && v.charAt(v.length - 1) === '"') ||
            (v.charAt(0) === "'" && v.charAt(v.length - 1) === "'")) {
            v = v.slice(1, -1);
        }

        if (/^(true|1|yes|on)$/i.test(v)) return true;
        if (/^(false|0|no|off)$/i.test(v)) return false;
        if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);

        return v;
    }

    function parseConfig(text) {
        var result = {};

        String(text || '').split(/\r?\n/).forEach(function (line) {
            var trimmed = line.trim();
            if (!trimmed || trimmed.charAt(0) === '#') return;

            var idx = trimmed.indexOf('=');
            if (idx === -1) return;

            var key = trimmed.slice(0, idx).trim();
            var value = trimmed.slice(idx + 1).trim();
            if (!key) return;

            result[key] = parseValue(value);
        });

        return result;
    }

    async function loadConfig() {
        var parsed = {};

        try {
            var url = new URL('config.txt', document.baseURI);
            url.searchParams.set('_', String(Date.now()));

            var res = await fetch(url.toString(), { cache: 'no-store' });
            if (!res.ok) throw new Error('HTTP ' + res.status);

            var text = await res.text();
            parsed = parseConfig(text);
            CONFIG = Object.assign({}, DEFAULTS, parsed);
        } catch (e) {
            CONFIG = Object.assign({}, DEFAULTS);
            console.warn('[Wiki] config.txt 加载失败，使用默认配置:', e && e.message ? e.message : e);
        }

        window.WIKI_CONFIG = CONFIG;

        if (CONFIG.ENABLE_DEBUG) {
            var unknown = Object.keys(parsed).filter(function (k) {
                return !(k in DEFAULTS);
            });
            if (unknown.length) {
                console.warn('[Wiki] config.txt 存在未知键:', unknown);
            }
            console.log('[Wiki] 当前配置:', CONFIG);
        }

        return CONFIG;
    }

    function getConfig(key) {
        return CONFIG[key];
    }

    function getConfigAll() {
        return Object.assign({}, CONFIG);
    }

    window.WIKI_CONFIG_API = {
        DEFAULTS: Object.assign({}, DEFAULTS),
        loadConfig: loadConfig,
        getConfig: getConfig,
        getConfigAll: getConfigAll,
        parseConfig: parseConfig
    };
})();
