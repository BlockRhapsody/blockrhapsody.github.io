// ============================================================
// 方块狂想曲 Wiki · 搜索模块
// 流式、纯数据 API + 可选导航栏搜索框
// 依赖：js/config.js、js/core.js（可选）
// 暴露：window.WIKI_SEARCH
//
// 主要 API：
//   WIKI_SEARCH.search(query, options) -> { cancel(), promise }
//   WIKI_SEARCH.searchOnce(query, options) -> Promise<summary>
//   WIKI_SEARCH.scrollToText(text)
//   WIKI_SEARCH.clearIndex()
//   WIKI_SEARCH.getIndexStatus()
//
// options 常用字段：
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

    var TYPE_LABELS = {
        pageName: '页面',
        title: '主标题',
        subtitle: '副标题',
        heading: '章节',
        paragraph: '正文'
    };

    var pageCache = Object.create(null);
    var modalSearchHandle = null;
    var modalSearchSeq = 0;
    var modalSearchTimer = null;
    var ctrlBound = false;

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

    function escapeHtml(s) {
        if (window.WIKI && window.WIKI.utils && typeof window.WIKI.utils.escapeHtml === 'function') {
            return window.WIKI.utils.escapeHtml(s);
        }
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return {
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;'
            }[c];
        });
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
            add('paragraph', el.textContent);
        });

        // .msgbox / .highlight-box 直接文本（内部没有 p/li/blockquote/标题时）
        root.querySelectorAll('.msgbox, .highlight-box').forEach(function (el) {
            if (el.closest('.footnote')) return;
            if (el.querySelector('p, li, blockquote, h2, h3')) return;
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
                // 每个 token 只保留本页最佳匹配；同一文本合并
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
                // 允许更多匹配，但仍受 maxMatchesPerPage 限制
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
    // 滚动到匹配文本
    // ============================================================
    function scrollToText(text) {
        var content = document.getElementById('page-content');
        if (!content || !text) return false;

        var targetText = normalizeText(text);
        if (!targetText) return false;

        var candidates = content.querySelectorAll('h2, h3, p, li, blockquote, .msgbox-title');
        var target = null;

        for (var i = 0; i < candidates.length; i++) {
            var t = normalizeText(candidates[i].textContent);
            if (t === targetText) {
                target = candidates[i];
                break;
            }
        }

        if (!target) {
            for (var j = 0; j < candidates.length; j++) {
                var t2 = normalizeText(candidates[j].textContent);
                if (t2.indexOf(targetText) !== -1) {
                    target = candidates[j];
                    break;
                }
            }
        }

        if (!target) return false;

        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.classList.add('search-highlight');

        setTimeout(function () {
            target.classList.remove('search-highlight');
        }, 2000);

        return true;
    }

    // ============================================================
    // 导航栏搜索框 UI（默认消费者）
    // ============================================================
    function injectStyles() {
        if (document.getElementById('searchStyles')) return;

        var style = document.createElement('style');
        style.id = 'searchStyles';
        style.textContent = [
            '.search-modal .search-box{background:var(--bg-secondary);border:1px solid var(--border-color);border-radius:var(--radius);max-width:680px;width:90%;max-height:80vh;display:flex;flex-direction:column;box-shadow:0 24px 64px rgba(0,0,0,.6);overflow:hidden}',
            '.search-input-row{display:flex;align-items:center;gap:.8rem;padding:1rem 1.2rem;border-bottom:1px solid var(--border-color);background:rgba(255,255,255,.02)}',
            '.search-input-row i{color:var(--text-muted);font-size:1.1rem}',
            '.search-input-row input{flex:1;background:transparent;border:none;outline:none;color:var(--text-primary);font-family:var(--font-pixel);font-size:1.1rem}',
            '.search-close-btn{background:none;border:none;color:var(--text-muted);cursor:pointer;font-size:1.2rem;padding:.2rem .4rem;transition:color .2s}',
            '.search-close-btn:hover{color:var(--text-primary)}',
            '.search-status{padding:.4rem 1.2rem;font-size:.8rem;color:var(--text-muted);min-height:1.6rem}',
            '.search-results{overflow-y:auto;flex:1;padding:0 .6rem .6rem}',
            '.search-empty{text-align:center;padding:2rem 1rem;color:var(--text-muted)}',
            '.search-result-page{margin-bottom:.6rem;border-bottom:1px solid var(--border-color);padding-bottom:.6rem}',
            '.search-result-page:last-child{border-bottom:none}',
            '.search-result-page-title{display:block;padding:.5rem .6rem;color:var(--accent);font-weight:700;font-size:1rem;border-radius:6px;cursor:pointer;transition:background .2s}',
            '.search-result-page-title:hover{background:rgba(76,175,80,.12)}',
            '.search-result-item{display:flex;gap:.6rem;align-items:flex-start;padding:.4rem .6rem;border-radius:6px;cursor:pointer;transition:background .2s;font-size:.85rem;color:var(--text-secondary)}',
            '.search-result-item:hover{background:rgba(255,255,255,.05);color:var(--text-primary)}',
            '.search-result-type{flex-shrink:0;font-size:.65rem;padding:.1rem .4rem;border-radius:4px;background:rgba(255,255,255,.06);color:var(--text-muted);margin-top:.15rem}',
            '.search-result-text{line-height:1.5;overflow:hidden;word-break:break-word}',
            '.search-results mark{background:rgba(76,175,80,.35);color:var(--text-primary);padding:0 .15rem;border-radius:2px}',
            '.search-highlight{animation:searchPulse 2s ease}',
            '@keyframes searchPulse{0%,100%{background:transparent}20%,60%{background:rgba(76,175,80,.25)}}',
            '@media(max-width:768px){.search-result-item{flex-direction:column;gap:.2rem}}'
        ].join('');
        document.head.appendChild(style);
    }

    function highlightText(text, tokens) {
        var escaped = escapeHtml(text);
        tokens.forEach(function (token) {
            if (!token) return;
            var safe = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            var re = new RegExp('(' + safe + ')', 'gi');
            escaped = escaped.replace(re, '<mark>$1</mark>');
        });
        return escaped;
    }

    function createSearchUI() {
        var navActions = document.querySelector('.nav-actions');

        if (navActions && !document.getElementById('searchBtn')) {
            var btn = document.createElement('button');
            btn.id = 'searchBtn';
            btn.className = 'nav-btn search-nav-btn';
            btn.title = '搜索 (Ctrl+K)';
            btn.setAttribute('aria-label', '搜索');
            btn.innerHTML = '<i class="fas fa-search"></i> <span class="hide-on-mobile">搜索</span>';
            btn.addEventListener('click', openSearchModal);
            navActions.appendChild(btn);
        }

        if (document.getElementById('searchModal')) return;

        var modal = document.createElement('div');
        modal.id = 'searchModal';
        modal.className = 'modal-overlay search-modal';
        modal.innerHTML =
            '<div class="search-box">' +
                '<div class="search-input-row">' +
                    '<i class="fas fa-search"></i>' +
                    '<input type="text" id="searchInput" placeholder="搜索页面、标题、正文..." autocomplete="off" />' +
                    '<button id="searchCloseBtn" class="search-close-btn" aria-label="关闭">✕</button>' +
                '</div>' +
                '<div id="searchStatus" class="search-status"></div>' +
                '<div id="searchResults" class="search-results"></div>' +
            '</div>';

        document.body.appendChild(modal);

        modal.addEventListener('click', function (e) {
            if (e.target === modal) closeSearchModal();
        });

        var closeBtn = document.getElementById('searchCloseBtn');
        if (closeBtn) closeBtn.addEventListener('click', closeSearchModal);

        var input = document.getElementById('searchInput');
        if (input) {
            input.addEventListener('input', handleSearchInput);
            input.addEventListener('keydown', function (e) {
                if (e.key === 'Escape') closeSearchModal();
                if (e.key === 'Enter') {
                    var first = document.querySelector('#searchResults .search-result-page-title');
                    if (first) first.click();
                }
            });
        }
    }

    function openSearchModal() {
        if (!cfg('ENABLE_SEARCH', true)) return;

        var modal = document.getElementById('searchModal');
        if (!modal) return;

        if (modalSearchHandle) {
            modalSearchHandle.cancel();
            modalSearchHandle = null;
        }
        modalSearchSeq++;

        modal.classList.add('active');

        var input = document.getElementById('searchInput');
        var resultsEl = document.getElementById('searchResults');
        var statusEl = document.getElementById('searchStatus');

        if (input) {
            input.value = '';
            setTimeout(function () {
                input.focus();
            }, 100);
        }
        if (resultsEl) {
            resultsEl.innerHTML = '<div class="search-empty">输入关键词开始搜索</div>';
        }
        if (statusEl) statusEl.textContent = '';
    }

    function closeSearchModal() {
        var modal = document.getElementById('searchModal');
        if (modal) modal.classList.remove('active');

        if (modalSearchTimer) {
            clearTimeout(modalSearchTimer);
            modalSearchTimer = null;
        }
        if (modalSearchHandle) {
            modalSearchHandle.cancel();
            modalSearchHandle = null;
        }
        modalSearchSeq++;
    }

    function handleSearchInput() {
        var input = document.getElementById('searchInput');
        var q = input ? input.value.trim() : '';
        var resultsEl = document.getElementById('searchResults');
        var statusEl = document.getElementById('searchStatus');

        if (modalSearchTimer) {
            clearTimeout(modalSearchTimer);
            modalSearchTimer = null;
        }

        if (!q) {
            if (modalSearchHandle) {
                modalSearchHandle.cancel();
                modalSearchHandle = null;
            }
            modalSearchSeq++;
            if (resultsEl) {
                resultsEl.innerHTML = '<div class="search-empty">输入关键词开始搜索</div>';
            }
            if (statusEl) statusEl.textContent = '';
            return;
        }

        modalSearchTimer = setTimeout(function () {
            performSearch(q);
        }, 200);
    }

    function performSearch(query) {
        var resultsEl = document.getElementById('searchResults');
        var statusEl = document.getElementById('searchStatus');

        if (modalSearchHandle) {
            modalSearchHandle.cancel();
            modalSearchHandle = null;
        }

        var seq = ++modalSearchSeq;

        if (resultsEl) {
            resultsEl.innerHTML = '<div class="search-empty">搜索中...</div>';
        }
        if (statusEl) statusEl.textContent = '正在搜索...';

        var maxMatches = toPositiveInt(cfg('SEARCH_MAX_MATCHES_PER_PAGE', 3), 3);
        var maxPages = toPositiveInt(cfg('SEARCH_MAX_PAGES', 30), 30);
        var previewLength = toNonNegativeInt(cfg('SEARCH_PREVIEW_LENGTH', 80), 80);

        modalSearchHandle = search(query, {
            detail: 'full',
            maxMatchesPerPage: maxMatches,
            maxPages: maxPages,
            previewLength: previewLength,
            onProgress: function (p) {
                if (seq !== modalSearchSeq) return;
                if (statusEl) {
                    statusEl.textContent = '正在搜索 (' + p.done + '/' + p.total + ')...';
                }
            },
            onUpdate: function (list) {
                if (seq !== modalSearchSeq) return;
                if (list && list.length) {
                    renderResults(list, query);
                }
            },
            onDone: function (summary) {
                if (seq !== modalSearchSeq) return;

                if (summary && summary.disabled) {
                    if (statusEl) statusEl.textContent = '搜索功能已关闭';
                    if (resultsEl) resultsEl.innerHTML = '<div class="search-empty">搜索功能已关闭</div>';
                    return;
                }

                if (summary && summary.cancelled) return;

                var results = (summary && summary.results) || [];
                renderResults(results, query);

                if (statusEl) {
                    if (summary && summary.matchedPages > 0) {
                        statusEl.textContent = '找到 ' + summary.matchedPages + ' 个页面';
                    } else {
                        statusEl.textContent = '没有找到相关内容';
                    }
                }
            },
            onError: function (pageId, err) {
                if (seq !== modalSearchSeq) return;
                console.warn('[Wiki Search] 页面索引失败:', pageId, err);
            }
        });
    }

    function renderResults(results, query) {
        var resultsEl = document.getElementById('searchResults');
        if (!resultsEl) return;

        if (!results || !results.length) {
            resultsEl.innerHTML = '<div class="search-empty">没有找到与 “' + escapeHtml(query) + '” 相关的内容</div>';
            return;
        }

        var tokens = tokenize(query);
        var html = '';

        results.forEach(function (r) {
            var pageTitle = r.displayName || r.pageId;

            html += '<div class="search-result-page">';
            html += '<a class="search-result-page-title" data-page="' + escapeHtml(r.pageId) + '">' +
                highlightText(pageTitle, tokens) + '</a>';

            if (r.matches && r.matches.length) {
                r.matches.forEach(function (m) {
                    var text = m.preview || m.text || '';
                    var fullText = m.text || m.preview || '';
                    var typeLabel = TYPE_LABELS[m.type] || '内容';

                    html += '<div class="search-result-item" data-page="' + escapeHtml(r.pageId) +
                        '" data-full-text="' + escapeHtml(fullText) + '">' +
                        '<span class="search-result-type">' + escapeHtml(typeLabel) + '</span>' +
                        '<span class="search-result-text">' + highlightText(text, tokens) + '</span>' +
                        '</div>';
                });
            } else if (r.subtitle) {
                html += '<div class="search-result-item" data-page="' + escapeHtml(r.pageId) + '">' +
                    '<span class="search-result-type">副标题</span>' +
                    '<span class="search-result-text">' + highlightText(r.subtitle, tokens) + '</span>' +
                    '</div>';
            }

            html += '</div>';
        });

        resultsEl.innerHTML = html;
        bindResultClicks(resultsEl);
    }

    function bindResultClicks(container) {
        container.querySelectorAll('.search-result-page-title, .search-result-item').forEach(function (el) {
            el.addEventListener('click', function () {
                var pageId = this.dataset.page;
                var fullText = this.dataset.fullText || '';

                closeSearchModal();
                goToPage(pageId);

                if (fullText) {
                    waitForPage(pageId, function () {
                        setTimeout(function () {
                            if (window.WIKI_SEARCH && typeof window.WIKI_SEARCH.scrollToText === 'function') {
                                window.WIKI_SEARCH.scrollToText(fullText);
                            }
                        }, 100);
                    });
                }
            });
        });
    }

    function goToPage(pageId) {
        var load = (window.WIKI && window.WIKI.router && window.WIKI.router.loadPage) || window.loadPage;
        if (typeof load === 'function') {
            load(pageId);
        } else {
            window.location.hash = '#page-' + encodeURIComponent(pageId);
        }
    }

    function waitForPage(pageId, callback) {
        var tries = 0;

        function check() {
            var current = (window.WIKI && window.WIKI.state) ? window.WIKI.state.currentPageId : null;
            if (current === pageId) {
                callback();
                return;
            }
            if (tries++ < 50) {
                setTimeout(check, 100);
            }
        }

        check();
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
    // 初始化
    // ============================================================
    function initSearch() {
        if (!cfg('ENABLE_SEARCH', true)) return;

        injectStyles();
        createSearchUI();

        if (!ctrlBound) {
            ctrlBound = true;
            document.addEventListener('keydown', function (e) {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                    e.preventDefault();
                    openSearchModal();
                }
            });
        }
    }

    // ============================================================
    // 导出
    // ============================================================
    window.WIKI_SEARCH = {
        initSearch: initSearch,
        openSearchModal: openSearchModal,
        closeSearchModal: closeSearchModal,
        search: search,
        searchOnce: searchOnce,
        scrollToText: scrollToText,
        clearIndex: clearIndex,
        getIndexStatus: getIndexStatus
    };
})();
