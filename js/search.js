// ============================================================
// 方块狂想曲 Wiki · 搜索 API 模块
// 纯数据 API：不创建 UI、不绑定事件、不注入样式、不操作页面滚动
// 依赖：js/config.js、data.js（pagePathMap / displayNames）
// 暴露：window.WIKI_SEARCH
//
// 主要 API：
//   WIKI_SEARCH.search(query, options) -> { cancel(), promise }
//   WIKI_SEARCH.searchOnce(query, options) -> Promise<summary>
//   WIKI_SEARCH.clearIndex()
//   WIKI_SEARCH.getIndexStatus()
//
// options：
//   detail: 'full' | 'headings' | 'page' | 'minimal'
//   includeMatches: boolean
//   matchTypes: ['pageName','title','subtitle','heading','paragraph']
//   fields: 页面结果字段白名单
//   matchFields: 匹配项字段白名单
//   maxMatchesPerPage: 每页最多返回匹配条数
//   maxPages: 最终最多返回页面数
//   previewLength: 预览截断长度，0 表示不截断
//   uniqueByToken: 默认 true，同一页同一关键词只保留最佳匹配
//   onStart / onPageResult / onProgress / onUpdate / onDone / onError
// ============================================================
(function () {
    'use strict';

    var TYPE_WEIGHT = {
        pageName: 12,
        title: 10,
        subtitle: 7,
        heading: 5,
        paragraph: 2
    };

    var pageCache = Object.create(null);

    // ============================================================
    // 基础工具
    // ============================================================
    function cfg(key, fallback) {
        try {
            if (window.WIKI_CONFIG_API && typeof window.WIKI_CONFIG_API.getConfig === 'function') {
                var v = window.WIKI_CONFIG_API.getConfig(key);
                return (v === undefined || v === null) ? fallback : v;
            }
        } catch (e) {}
        return fallback;
    }

    function toPositiveInt(value, fallback) {
        var n = Number(value);
        if (!isFinite(n) || n <= 0) return fallback;
        return Math.floor(n);
    }

    function toNonNegativeInt(value, fallback) {
        var n = Number(value);
        if (!isFinite(n) || n < 0) return fallback;
        return Math.floor(n);
    }

    function getDefaults() {
        return {
            maxItems: toPositiveInt(cfg('SEARCH_MAX_ITEMS', 150), 150),
            maxTextLength: toPositiveInt(cfg('SEARCH_MAX_TEXT_LENGTH', 200), 200),
            maxTotalChars: toPositiveInt(cfg('SEARCH_MAX_TOTAL_CHARS', 20000), 20000),
            maxPages: toPositiveInt(cfg('SEARCH_MAX_PAGES', 30), 30),
            maxMatchesPerPage: toPositiveInt(cfg('SEARCH_MAX_MATCHES_PER_PAGE', 3), 3),
            previewLength: toNonNegativeInt(cfg('SEARCH_PREVIEW_LENGTH', 80), 80),
            concurrency: toPositiveInt(cfg('SEARCH_CONCURRENCY', 4), 4)
        };
    }

    function normalizeText(s) {
        return String(s == null ? '' : s)
            .replace(/[\u200B-\u200D\uFEFF]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function tokenize(query) {
        return String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
    }

    function scoreText(text, token) {
        var t = String(text || '').toLowerCase();
        if (t === token) return 1.0;
        if (t.indexOf(token) === 0) return 0.85;
        if (t.indexOf(token) !== -1) return 0.7;
        return 0;
    }

    // ============================================================
    // 页面 HTML -> 纯文本项
    // ============================================================
    function parsePageHtml(html, pageId, limits) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var root = doc.querySelector('.doc-content') || doc.body;
        var displayName = (window.displayNames && window.displayNames[pageId]) || pageId;

        var title = '';
        var subtitle = '';
        var items = [];
        var seen = Object.create(null);
        var totalChars = 0;
        var truncated = false;

        var priority = {
            pageName: 5,
            title: 4,
            subtitle: 3,
            heading: 2,
            paragraph: 1
        };

        function add(type, rawText) {
            var text = normalizeText(rawText);
            if (!text) return;
            if (type === 'paragraph' && text.length < 4) return;

            var limited = text;
            if (limited.length > limits.maxTextLength) {
                limited = limited.slice(0, limits.maxTextLength);
                truncated = true;
            }

            var key = limited.toLowerCase();
            if (seen[key]) {
                var existing = seen[key];
                if ((priority[type] || 0) > (priority[existing.type] || 0)) {
                    existing.type = type;
                    existing.text = limited;
                }
                return;
            }

            if (items.length >= limits.maxItems ||
                totalChars + limited.length > limits.maxTotalChars) {
                truncated = true;
                return;
            }

            var item = { type: type, text: limited };
            seen[key] = item;
            items.push(item);
            totalChars += limited.length;
        }

        add('pageName', displayName);

        var h1 = root.querySelector('h1');
        if (h1) {
            title = normalizeText(h1.textContent);
            if (title) add('title', title);
        }

        var subtitleEl = null;
        if (h1) {
            var next = h1.nextElementSibling;
            if (next && next.tagName === 'P') {
                subtitleEl = next;
                subtitle = normalizeText(next.textContent);
                if (subtitle) add('subtitle', subtitle);
            }
        }

        root.querySelectorAll('h2, h3').forEach(function (el) {
            if (el.closest('.footnote')) return;
            add('heading', el.textContent);
        });

        root.querySelectorAll('p, li, blockquote').forEach(function (el) {
            if (el === subtitleEl) return;
            if (el.closest('.footnote')) return;
            if (el.closest('nav')) return;
            if (el.closest('pre, table')) return;
            add('paragraph', el.textContent);
        });

        root.querySelectorAll('.msgbox, .highlight-box').forEach(function (el) {
            if (el.closest('.footnote')) return;
            if (el.querySelector('p, li, blockquote, h2, h3')) return;
            if (el.querySelector('pre, table')) return;
            add('paragraph', el.textContent);
        });

        return {
            pageId: pageId,
            displayName: displayName,
            title: title,
            subtitle: subtitle,
            items: items,
            truncated: truncated
        };
    }

    function loadPageText(pageId, signal) {
        if (pageCache[pageId]) {
            return Promise.resolve(pageCache[pageId]);
        }

        var map = (window.pagePathMap && typeof window.pagePathMap === 'object') ? window.pagePathMap : {};
        var path = map[pageId];
        if (!path) {
            return Promise.reject(new Error('页面路径不存在'));
        }

        var limits = getDefaults();

        return fetch(path, {
            cache: 'force-cache',
            signal: signal || undefined
        }).then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.text();
        }).then(function (html) {
            var page = parsePageHtml(html, pageId, limits);
            pageCache[pageId] = page;
            return page;
        });
    }

    // ============================================================
    // 结果构建与字段裁剪
    // ============================================================
    function compareResults(a, b) {
        if (b.score !== a.score) return b.score - a.score;
        return String(a.pageId).localeCompare(String(b.pageId));
    }

    function buildPageResult(page, tokens, opts) {
        var allowed = opts.allowedTypes;
        var tokenBest = [];

        tokens.forEach(function (token) {
            var best = null;

            page.items.forEach(function (item) {
                if (!allowed[item.type]) return;

                var s = scoreText(item.text, token);
                if (!s) return;

                var score = s * (TYPE_WEIGHT[item.type] || 1);
                if (!best || score > best.score) {
                    best = { item: item, token: token, score: score };
                }
            });

            if (best) tokenBest.push(best);
        });

        if (!tokenBest.length) return null;

        var totalScore = 0;
        tokenBest.forEach(function (c) {
            totalScore += c.score;
        });

        if (tokenBest.length === tokens.length) {
            totalScore *= 1.5;
        }

        var matches = [];

        if (opts.includeMatches) {
            if (opts.uniqueByToken) {
                var merged = Object.create(null);

                tokenBest.forEach(function (c) {
                    var key = c.item.type + '|' + c.item.text;

                    if (!merged[key]) {
                        merged[key] = {
                            item: c.item,
                            score: c.score,
                            tokens: [c.token]
                        };
                    } else {
                        if (c.score > merged[key].score) {
                            merged[key].score = c.score;
                        }
                        if (merged[key].tokens.indexOf(c.token) === -1) {
                            merged[key].tokens.push(c.token);
                        }
                    }
                });

                matches = Object.keys(merged).map(function (k) {
                    return merged[k];
                });
            } else {
                var all = Object.create(null);

                page.items.forEach(function (item) {
                    if (!allowed[item.type]) return;

                    tokens.forEach(function (token) {
                        var s = scoreText(item.text, token);
                        if (!s) return;

                        var key = item.type + '|' + item.text;
                        var score = s * (TYPE_WEIGHT[item.type] || 1);

                        if (!all[key]) {
                            all[key] = {
                                item: item,
                                score: score,
                                tokens: [token]
                            };
                        } else {
                            if (score > all[key].score) all[key].score = score;
                            if (all[key].tokens.indexOf(token) === -1) {
                                all[key].tokens.push(token);
                            }
                        }
                    });
                });

                matches = Object.keys(all).map(function (k) {
                    return all[k];
                });
            }

            matches.sort(function (a, b) {
                if (b.score !== a.score) return b.score - a.score;
                return (TYPE_WEIGHT[b.item.type] || 0) - (TYPE_WEIGHT[a.item.type] || 0);
            });

            matches = matches.slice(0, opts.maxMatchesPerPage);
        }

        return {
            pageId: page.pageId,
            displayName: page.displayName,
            title: page.title,
            subtitle: page.subtitle,
            score: totalScore,
            truncated: page.truncated,
            matches: matches
        };
    }

    function projectMatch(m, opts) {
        var text = m.item.text;
        var preview = text;

        if (opts.previewLength > 0 && text.length > opts.previewLength) {
            preview = text.slice(0, opts.previewLength) + '…';
        }

        var full = {
            type: m.item.type,
            text: text,
            preview: preview,
            score: m.score,
            tokens: m.tokens
        };

        var out = {};
        opts.matchFields.forEach(function (f) {
            if (Object.prototype.hasOwnProperty.call(full, f)) {
                out[f] = full[f];
            }
        });
        return out;
    }

    function projectResult(result, opts) {
        var out = {};

        opts.fields.forEach(function (f) {
            if (f === 'matches') {
                if (!opts.includeMatches) {
                    out.matches = [];
                } else {
                    out.matches = (result.matches || []).slice(0, opts.maxMatchesPerPage).map(function (m) {
                        return projectMatch(m, opts);
                    });
                }
            } else if (f === 'truncated') {
                out.truncated = !!result.truncated;
            } else if (Object.prototype.hasOwnProperty.call(result, f)) {
                out[f] = result[f];
            }
        });

        return out;
    }

    // ============================================================
    // 选项规范化
    // ============================================================
    function normalizeOptions(options) {
        var opts = options || {};
        var defaults = getDefaults();

        var detail = opts.detail || 'full';
        if (['full', 'headings', 'page', 'minimal'].indexOf(detail) === -1) {
            detail = 'full';
        }

        var allowedTypes;

        if (Array.isArray(opts.matchTypes) && opts.matchTypes.length) {
            allowedTypes = {};
            opts.matchTypes.forEach(function (t) {
                allowedTypes[t] = true;
            });
        } else if (detail === 'headings') {
            allowedTypes = {
                pageName: true,
                title: true,
                subtitle: true,
                heading: true
            };
        } else {
            allowedTypes = {
                pageName: true,
                title: true,
                subtitle: true,
                heading: true,
                paragraph: true
            };
        }

        var includeMatches;
        if (opts.includeMatches !== undefined) {
            includeMatches = !!opts.includeMatches;
        } else {
            includeMatches = (detail === 'full' || detail === 'headings');
        }

        var defaultFields;
        if (detail === 'minimal') {
            defaultFields = ['pageId', 'displayName', 'score'];
        } else if (detail === 'page') {
            defaultFields = ['pageId', 'displayName', 'title', 'subtitle', 'score', 'truncated'];
        } else {
            defaultFields = ['pageId', 'displayName', 'title', 'subtitle', 'score', 'matches', 'truncated'];
        }

        var fields = (Array.isArray(opts.fields) && opts.fields.length)
            ? opts.fields.slice()
            : defaultFields;

        var matchFields = (Array.isArray(opts.matchFields) && opts.matchFields.length)
            ? opts.matchFields.slice()
            : ['type', 'text', 'preview', 'score'];

        var maxMatchesPerPage = Number(opts.maxMatchesPerPage);
        if (!isFinite(maxMatchesPerPage) || maxMatchesPerPage < 0) {
            maxMatchesPerPage = defaults.maxMatchesPerPage;
        }
        maxMatchesPerPage = Math.floor(maxMatchesPerPage);

        var maxPages = Number(opts.maxPages);
        if (!isFinite(maxPages) || maxPages <= 0) {
            maxPages = defaults.maxPages;
        }
        maxPages = Math.floor(maxPages);

        var previewLength = Number(opts.previewLength);
        if (!isFinite(previewLength) || previewLength < 0) {
            previewLength = defaults.previewLength;
        }
        previewLength = Math.floor(previewLength);

        return {
            detail: detail,
            allowedTypes: allowedTypes,
            includeMatches: includeMatches,
            fields: fields,
            matchFields: matchFields,
            maxMatchesPerPage: maxMatchesPerPage,
            maxPages: maxPages,
            previewLength: previewLength,
            uniqueByToken: opts.uniqueByToken !== false,
            concurrency: defaults.concurrency,
            onStart: opts.onStart,
            onPageResult: opts.onPageResult,
            onProgress: opts.onProgress,
            onUpdate: opts.onUpdate,
            onDone: opts.onDone,
            onError: opts.onError
        };
    }

    // ============================================================
    // 流式搜索
    // ============================================================
    function search(query, options) {
        var opts = normalizeOptions(options);
        var tokens = tokenize(query);
        var map = (window.pagePathMap && typeof window.pagePathMap === 'object') ? window.pagePathMap : {};
        var pageIds = Object.keys(map);
        var total = pageIds.length;

        var controller = (typeof AbortController !== 'undefined')
            ? new AbortController()
            : { signal: null, abort: function () {} };

        var cancelled = false;
        var results = [];
        var errors = [];
        var completed = 0;
        var cursor = 0;

        var handle = {
            cancel: function () {
                if (cancelled) return;
                cancelled = true;
                try {
                    controller.abort();
                } catch (e) {}
            },
            promise: null
        };

        function finishEmpty(extra) {
            var summary = {
                query: String(query == null ? '' : query),
                tokens: tokens,
                results: [],
                totalPages: total,
                completedPages: 0,
                matchedPages: 0,
                errors: [],
                cancelled: false
            };
            if (extra) {
                Object.keys(extra).forEach(function (k) {
                    summary[k] = extra[k];
                });
            }
            handle.promise = Promise.resolve(summary);
            setTimeout(function () {
                if (opts.onDone) opts.onDone(summary);
            }, 0);
            return handle;
        }

        if (!cfg('ENABLE_SEARCH', true)) {
            return finishEmpty({ disabled: true });
        }

        if (!tokens.length) {
            return finishEmpty();
        }

        if (opts.onStart) {
            opts.onStart({
                query: String(query == null ? '' : query),
                tokens: tokens,
                totalPages: total
            });
        }

        function processPage(pageId) {
            if (cancelled) return Promise.resolve();

            return loadPageText(pageId, controller.signal)
                .then(function (page) {
                    if (cancelled) return;

                    var result = buildPageResult(page, tokens, opts);
                    completed++;

                    if (opts.onProgress) {
                        opts.onProgress({
                            done: completed,
                            total: total,
                            pageId: pageId,
                            matched: !!result
                        });
                    }

                    if (result) {
                        results.push(result);
                        results.sort(compareResults);

                        var top = results.slice(0, opts.maxPages).map(function (r) {
                            return projectResult(r, opts);
                        });

                        if (opts.onPageResult) {
                            opts.onPageResult(projectResult(result, opts));
                        }
                        if (opts.onUpdate) {
                            opts.onUpdate(top);
                        }
                    }

                    return worker();
                })
                .catch(function (err) {
                    if (cancelled) return;

                    completed++;
                    errors.push({
                        pageId: pageId,
                        error: err && err.message ? err.message : String(err)
                    });

                    if (opts.onProgress) {
                        opts.onProgress({
                            done: completed,
                            total: total,
                            pageId: pageId,
                            matched: false,
                            error: true
                        });
                    }
                    if (opts.onError) {
                        opts.onError(pageId, err);
                    }

                    return worker();
                });
        }

        function worker() {
            if (cancelled) return Promise.resolve();
            if (cursor >= pageIds.length) return Promise.resolve();

            var pageId = pageIds[cursor++];
            return processPage(pageId);
        }

        var workers = [];
        for (var i = 0; i < opts.concurrency; i++) {
            workers.push(worker());
        }

        handle.promise = Promise.all(workers).then(function () {
            results.sort(compareResults);

            var top = results.slice(0, opts.maxPages).map(function (r) {
                return projectResult(r, opts);
            });

            var summary = {
                query: String(query == null ? '' : query),
                tokens: tokens,
                results: top,
                totalPages: total,
                completedPages: completed,
                matchedPages: results.length,
                errors: errors,
                cancelled: cancelled
            };

            if (opts.onDone) opts.onDone(summary);
            return summary;
        });

        return handle;
    }

    function searchOnce(query, options) {
        return search(query, options).promise;
    }

    // ============================================================
    // 索引管理
    // ============================================================
    function clearIndex() {
        pageCache = Object.create(null);
    }

    function getIndexStatus() {
        var total = Object.keys((window.pagePathMap && typeof window.pagePathMap === 'object') ? window.pagePathMap : {}).length;
        var cached = Object.keys(pageCache).length;
        return {
            cached: cached,
            total: total
        };
    }

    // ============================================================
    // 导出
    // ============================================================
    window.WIKI_SEARCH = {
        search: search,
        searchOnce: searchOnce,
        clearIndex: clearIndex,
        getIndexStatus: getIndexStatus
    };
})();
