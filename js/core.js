// ============================================================
// 方块狂想曲 Wiki · 核心模块
// 工具函数、全局状态、缓存、版本检查、路由、关服横幅
// 依赖：js/config.js（window.WIKI_CONFIG_API）
// 可选协作：window.WIKI_UI（高亮）、window.WIKI_FEATURES（论坛/图像页）
// ============================================================
(function () {
    'use strict';

    var DEFAULT_APP_VERSION = '2026.08.10.011';

    var state = {
        currentPageId: null,
        isLoading: false,
        APP_VERSION: DEFAULT_APP_VERSION,
        requestSeq: 0
    };

    // ============================================================
    // 配置与日志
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

    function log() {
        if (!cfg('ENABLE_DEBUG', false)) return;
        var args = ['[Wiki]'].concat(Array.prototype.slice.call(arguments));
        console.log.apply(console, args);
    }

    // ============================================================
    // 工具函数
    // ============================================================
    function escapeHtml(s) {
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

    function safeDecode(str) {
        try {
            return decodeURIComponent(str);
        } catch (e) {
            return str;
        }
    }

    function storageGet(key) {
        try {
            return sessionStorage.getItem(key);
        } catch (e) {
            return null;
        }
    }

    function storageSet(key, value) {
        try {
            sessionStorage.setItem(key, value);
        } catch (e) {}
    }

    function storageRemove(key) {
        try {
            sessionStorage.removeItem(key);
        } catch (e) {}
    }

    function getHomeUrl() {
        var path = window.location.pathname;
        if (path.charAt(path.length - 1) === '/') return path;

        var last = path.substring(path.lastIndexOf('/') + 1);
        if (last.indexOf('.') !== -1) {
            return path.substring(0, path.lastIndexOf('/') + 1);
        }
        return path + '/';
    }

    function hashMatchesPage(pageId) {
        var hash = window.location.hash || '';
        if (hash.indexOf('#page-') !== 0) return false;
        return safeDecode(hash.replace('#page-', '')) === pageId;
    }

    function resetScrollPosition() {
        window.scrollTo(0, 0);
    }

    // ============================================================
    // 页面缓存
    // ============================================================
    function isCacheValid(cacheKey) {
        if (!cfg('ENABLE_PAGE_CACHE', true)) return false;

        var cached = storageGet(cacheKey);
        var cacheTime = storageGet(cacheKey + '_time');
        if (!cached || !cacheTime) return false;

        var maxAge = Number(cfg('CACHE_MAX_AGE', 300000));
        if (!isFinite(maxAge) || maxAge < 0) maxAge = 300000;

        return (Date.now() - parseInt(cacheTime, 10)) < maxAge;
    }

    function getCachedPage(cacheKey) {
        if (!cfg('ENABLE_PAGE_CACHE', true)) return null;
        if (!isCacheValid(cacheKey)) return null;
        return storageGet(cacheKey);
    }

    function setCachedPage(cacheKey, html) {
        if (!cfg('ENABLE_PAGE_CACHE', true)) return;
        storageSet(cacheKey, html);
        storageSet(cacheKey + '_time', String(Date.now()));
    }

    function clearPageCache(cacheKey) {
        storageRemove(cacheKey);
        storageRemove(cacheKey + '_time');
    }

    // ============================================================
    // 版本检查
    // ============================================================
    function loadVersion() {
        if (!cfg('ENABLE_VERSION_CHECK', true)) return;

        fetch('/version.txt?' + Date.now(), { cache: 'no-store' })
            .then(function (response) {
                if (!response.ok) throw new Error('version.txt 不存在');
                return response.text();
            })
            .then(function (text) {
                var match = text.match(/version:"([^"]+)"/);
                if (match && match[1]) {
                    state.APP_VERSION = match[1].trim();
                    log('版本号已加载:', state.APP_VERSION);
                } else {
                    console.warn('[Wiki] version.txt 格式错误，使用默认版本号');
                }
                checkVersionAndClearCache();
            })
            .catch(function () {
                console.warn('[Wiki] version.txt 未找到，使用默认版本号:', state.APP_VERSION);
                checkVersionAndClearCache();
            });
    }

    function checkVersionAndClearCache() {
        var storedVersion = null;
        try {
            storedVersion = localStorage.getItem('app_version');
        } catch (e) {}

        if (storedVersion !== state.APP_VERSION) {
            try {
                sessionStorage.clear();
            } catch (e) {}

            try {
                localStorage.setItem('app_version', state.APP_VERSION);
            } catch (e) {}

            log('版本已更新 (' + storedVersion + ' -> ' + state.APP_VERSION + ')，缓存已清除');
        } else {
            log('版本一致，无需清除缓存');
        }
    }

    function clearCacheAndReload() {
        try {
            sessionStorage.clear();
        } catch (e) {}

        try {
            localStorage.setItem('app_version', state.APP_VERSION);
        } catch (e) {}

        location.reload();
    }

    // ============================================================
    // 页面脚本重执行
    // ============================================================
    function reExecuteScripts(container) {
        if (!cfg('ENABLE_PAGE_SCRIPT_EXEC', true)) return;
        if (!container) return;

        var scripts = container.querySelectorAll('script');
        scripts.forEach(function (oldScript) {
            var newScript = document.createElement('script');

            for (var i = 0; i < oldScript.attributes.length; i++) {
                var attr = oldScript.attributes[i];
                newScript.setAttribute(attr.name, attr.value);
            }

            if (oldScript.textContent) {
                newScript.textContent = oldScript.textContent;
            }

            oldScript.parentNode.replaceChild(newScript, oldScript);
        });
    }

    // ============================================================
    // 关服横幅
    // ============================================================
    function injectShutdownBanner(container) {
        if (!cfg('ENABLE_SHUTDOWN_BANNER', true)) return;
        if (!container) return;
        if (container.querySelector('.shutdown-banner')) return;

        var banner = document.createElement('div');
        banner.className = 'shutdown-banner';
        banner.innerHTML =
            '<i class="fas fa-power-off"></i>' +
            '<span><strong>方块狂想曲已于 2026年9月27日 正式关服。</strong>' +
            '存档已永久丢失，本 Wiki 仅作历史存档保留。</span>' +
            '<a href="#page-关服公告" onclick="loadPage(\'关服公告\');return false;">查看公告</a>';

        container.insertBefore(banner, container.firstChild);
    }

    // ============================================================
    // 侧边栏高亮通知（由 ui.js 实现，缺失时兜底清除）
    // ============================================================
    function notifyActive(pageId) {
        if (window.WIKI_UI && typeof window.WIKI_UI.updateActiveState === 'function') {
            try {
                window.WIKI_UI.updateActiveState(pageId);
                return;
            } catch (e) {
                log('updateActiveState 执行失败:', e);
            }
        }

        document.querySelectorAll('.sub-menu a.active, .card-list li.active').forEach(function (el) {
            el.classList.remove('active');
        });
    }

    function notifyClearActive() {
        if (window.WIKI_UI && typeof window.WIKI_UI.clearActiveState === 'function') {
            try {
                window.WIKI_UI.clearActiveState();
                return;
            } catch (e) {
                log('clearActiveState 执行失败:', e);
            }
        }

        document.querySelectorAll('.sub-menu a.active, .card-list li.active').forEach(function (el) {
            el.classList.remove('active');
        });

        document.querySelectorAll('.sub-menu a[aria-current]').forEach(function (el) {
            el.removeAttribute('aria-current');
        });

        document.querySelectorAll('.card-list li.selected').forEach(function (el) {
            el.classList.remove('selected');
            el.dataset.selected = 'false';
        });
    }

    // ============================================================
    // 历史记录与哈希
    // ============================================================
    function pushPageHash(pageId) {
        if (!cfg('ENABLE_HASH_ROUTING', true)) return;
        if (hashMatchesPage(pageId)) return;

        try {
            history.pushState(null, '', '#page-' + encodeURIComponent(pageId));
        } catch (e) {}
    }

    // ============================================================
    // 404 与加载错误
    // ============================================================
    function render404(pageId, pageContent, options) {
        if (!pageContent) return;

        var opts = options || {};
        var safeId = escapeHtml(pageId);
        var homeUrl = escapeHtml(getHomeUrl());

        var html = '<div class="doc-content">';
        html += '<h1 style="border-left-color:#ff6b6b;">页面不存在</h1>';
        html += '<p style="color:var(--text-secondary);font-size:1.1rem;">抱歉，无法加载您请求的页面。</p>';
        html += '<div style="background:rgba(255,107,107,0.06);border-left:4px solid #ff6b6b;padding:1.2rem 1.5rem;border-radius:0 var(--radius) var(--radius) 0;margin:1.2rem 0;">';
        html += '<p style="color:var(--text-primary);font-weight:700;margin-bottom:0.4rem;">可能的原因</p>';
        html += '<ul style="margin:0;padding-left:1.2rem;color:var(--text-secondary);">';
        html += '<li><strong>内容不存在：</strong>页面 <code style="background:rgba(255,255,255,0.06);padding:0.1rem 0.4rem;border-radius:4px;font-family:\'Courier New\',monospace;color:#ff6b6b;">' + safeId + '</code> 不在 <code>pages/</code> 目录中，或 <code>data.js</code> 未正确映射。</li>';
        html += '<li><strong>权限不足：</strong>您的访问权限未达到该页面的权限要求。</li>';
        html += '<li><strong>服务端拒绝访问：</strong>该页面链接的服务端 API 拒绝了访问请求。</li>';
        html += '<li><strong>网络状态异常：</strong>您的网络连接异常，导致未能正确访问该页面。</li>';
        html += '</ul></div>';
        html += '<div style="display:flex;flex-wrap:wrap;gap:0.8rem;margin:1.2rem 0;">';
        html += '<a href="' + homeUrl + '" style="padding:0.5rem 1.2rem;border-radius:40px;background:var(--accent);color:#fff;font-family:var(--font-pixel);font-size:0.9rem;transition:all var(--transition);display:inline-block;">返回首页</a>';
        html += '<a href="https://github.com/BlockRhapsody/blockrhapsody.github.io" target="_blank" rel="noopener" style="padding:0.5rem 1.2rem;border-radius:40px;border:1px solid var(--border-color);color:var(--text-secondary);font-family:var(--font-pixel);font-size:0.9rem;transition:all var(--transition);display:inline-block;">反馈问题</a>';
        html += '</div>';
        html += '<div style="background:rgba(255,255,255,0.02);border-radius:var(--radius);padding:0.8rem 1.2rem;border:1px solid var(--border-color);">';
        html += '<p style="color:var(--text-muted);font-size:0.85rem;">提示：检查 <code style="background:rgba(255,255,255,0.06);padding:0.1rem 0.4rem;border-radius:4px;font-family:\'Courier New\',monospace;color:#d0d0e0;">data.js</code> 中的 <code style="background:rgba(255,255,255,0.06);padding:0.1rem 0.4rem;border-radius:4px;font-family:\'Courier New\',monospace;color:#d0d0e0;">pagePathMap</code> 是否正确配置了 <code style="background:rgba(255,255,255,0.06);padding:0.1rem 0.4rem;border-radius:4px;font-family:\'Courier New\',monospace;color:#ff6b6b;">' + safeId + '</code> 的映射。</p>';
        html += '</div>';
        html += '<div class="footnote"><p>方块狂想曲 · 404 页面未找到</p></div>';
        html += '</div>';

        pageContent.innerHTML = html;
        pageContent.style.display = 'block';
        state.currentPageId = pageId;

        notifyActive(pageId);

        if (!opts.skipHistory) pushPageHash(pageId);
    }

    function renderLoadError(pageId, pageContent, error, options) {
        if (!pageContent) return;

        var opts = options || {};
        var errMsg = (error && error.message) ? error.message : String(error);
        var message = '加载失败，请检查网络连接后重试。';
        var detail = '';

        if (errMsg === 'HTTP 404') {
            message = '该页面内容不存在，可能已被移除或尚未创建。';
            detail = '请检查链接是否正确，或联系管理员确认页面状态。';
        } else if (errMsg === 'HTTP 403') {
            message = '您没有权限访问此页面。';
            detail = '该页面可能需要特定权限才能查看。';
        } else if (errMsg.indexOf('Failed to fetch') !== -1 || errMsg.indexOf('NetworkError') !== -1) {
            message = '网络连接异常，无法访问该页面。';
            detail = '请检查您的网络连接后重试。';
        } else {
            detail = '错误详情：' + errMsg;
        }

        var homeUrl = escapeHtml(getHomeUrl());

        pageContent.innerHTML = '<div class="doc-content">' +
            '<h1 style="border-left-color:#ff6b6b;">加载失败</h1>' +
            '<p style="color:var(--text-secondary);font-size:1.1rem;">' + escapeHtml(message) + '</p>' +
            (detail ? '<p style="color:var(--text-muted);font-size:0.9rem;">' + escapeHtml(detail) + '</p>' : '') +
            '<div style="display:flex;flex-wrap:wrap;gap:0.8rem;margin:1.2rem 0;">' +
            '<a href="' + homeUrl + '" style="padding:0.5rem 1.2rem;border-radius:40px;background:var(--accent);color:#fff;font-family:var(--font-pixel);font-size:0.9rem;transition:all var(--transition);display:inline-block;">返回首页</a>' +
            '<a href="https://github.com/BlockRhapsody/blockrhapsody.github.io" target="_blank" rel="noopener" style="padding:0.5rem 1.2rem;border-radius:40px;border:1px solid var(--border-color);color:var(--text-secondary);font-family:var(--font-pixel);font-size:0.9rem;transition:all var(--transition);display:inline-block;">反馈问题</a>' +
            '</div>' +
            '<div class="footnote"><p>方块狂想曲 · ' + (errMsg === 'HTTP 404' ? '404' : '加载错误') + '</p></div>' +
            '</div>';

        pageContent.style.display = 'block';
        state.currentPageId = pageId;

        notifyActive(pageId);

        if (!opts.skipHistory) pushPageHash(pageId);
    }

    // ============================================================
    // 页面加载后钩子
    // ============================================================
    function afterPageLoaded(pageId, anchor) {
        if (pageId === '论坛' && cfg('ENABLE_GISCUS', true)) {
            setTimeout(function () {
                if (window.WIKI_FEATURES && typeof window.WIKI_FEATURES.loadGiscus === 'function') {
                    window.WIKI_FEATURES.loadGiscus();
                }
            }, 300);
        }

        if (pageId === '图像文件' && cfg('ENABLE_IMAGE_GALLERY', true)) {
            setTimeout(function () {
                if (window.WIKI_FEATURES && typeof window.WIKI_FEATURES.initImageGallery === 'function') {
                    window.WIKI_FEATURES.initImageGallery();
                }
            }, 100);
        }

        if (anchor) {
            setTimeout(function () {
                var target = document.getElementById(anchor);
                if (target) target.scrollIntoView({ behavior: 'smooth' });
            }, 150);
        }
    }

    // ============================================================
    // 页面加载
    // ============================================================
    function loadingHtml() {
        return '<div class="doc-content" style="text-align:center;padding:3rem 0;">' +
            '<img src="/icon/Structure_Block_3.png" alt="加载中" class="loading-icon" style="display:block;margin:0 auto;width:64px;height:64px;image-rendering:pixelated;animation:breathe 1.2s ease-in-out infinite;" />' +
            '<p style="color:var(--text-muted);margin-top:1rem;font-size:clamp(0.9rem, 1.2vw, 1.1rem);">加载中...</p>' +
            '</div>';
    }

    function loadPage(pageId, options) {
        if (state.isLoading) {
            log('正在加载中，忽略:', pageId);
            return;
        }

        var opts = options || {};
        pageId = safeDecode(String(pageId == null ? '' : pageId));

        var anchor = '';
        var hashIdx = pageId.indexOf('#');
        if (hashIdx !== -1) {
            anchor = pageId.slice(hashIdx + 1);
            pageId = pageId.slice(0, hashIdx);
        }

        var home = document.getElementById('home-content');
        var pageContent = document.getElementById('page-content');
        if (!home || !pageContent) return;

        if (pageId === '首页') {
            showHome(opts);
            return;
        }

        var map = (typeof window.pagePathMap !== 'undefined' && window.pagePathMap) ? window.pagePathMap : {};
        var path = map[pageId];

        home.style.display = 'none';
        pageContent.style.display = 'block';
        pageContent.innerHTML = '';

        if (!path) {
            render404(pageId, pageContent, opts);
            return;
        }

        var cacheKey = 'page_' + pageId;
        var cached = getCachedPage(cacheKey);

        if (cached !== null) {
            pageContent.innerHTML = cached;
            injectShutdownBanner(pageContent);
            state.currentPageId = pageId;

            window.scrollTo({ top: 0, behavior: 'smooth' });

            if (!opts.skipHistory) pushPageHash(pageId);

            notifyActive(pageId);
            reExecuteScripts(pageContent);
            afterPageLoaded(pageId, anchor);
            return;
        }

        var seq = ++state.requestSeq;
        state.isLoading = true;
        clearPageCache(cacheKey);

        pageContent.innerHTML = loadingHtml();

        fetch(path)
            .then(function (response) {
                if (!response.ok) {
                    if (response.status === 404) throw new Error('HTTP 404');
                    if (response.status === 403) throw new Error('HTTP 403');
                    throw new Error('HTTP ' + response.status);
                }
                return response.text();
            })
            .then(function (html) {
                if (seq !== state.requestSeq) return;

                setCachedPage(cacheKey, html);

                pageContent.innerHTML = html;
                injectShutdownBanner(pageContent);
                state.currentPageId = pageId;

                window.scrollTo({ top: 0, behavior: 'smooth' });

                if (!opts.skipHistory) pushPageHash(pageId);

                notifyActive(pageId);
                reExecuteScripts(pageContent);
                afterPageLoaded(pageId, anchor);
            })
            .catch(function (error) {
                if (seq !== state.requestSeq) return;
                renderLoadError(pageId, pageContent, error, opts);
            })
            .finally(function () {
                if (seq === state.requestSeq) {
                    state.isLoading = false;
                }
            });
    }

    function showHome(options) {
        var opts = options || {};
        var home = document.getElementById('home-content');
        var pageContent = document.getElementById('page-content');
        if (!home || !pageContent) return;

        // 打断正在进行的页面请求
        state.requestSeq++;
        state.isLoading = false;

        home.style.display = 'block';
        pageContent.style.display = 'none';
        pageContent.innerHTML = '';
        state.currentPageId = null;

        if (!opts.skipHistory && cfg('ENABLE_HASH_ROUTING', true)) {
            var target = getHomeUrl() + window.location.search;
            var current = window.location.pathname + window.location.search;

            if (window.location.hash || current !== target) {
                try {
                    history.pushState(null, '', target);
                } catch (e) {}
            }
        }

        notifyClearActive();
        resetScrollPosition();
    }

    // ============================================================
    // 哈希路由
    // ============================================================
    function handleHashChange() {
        var hash = window.location.hash || '';

        if (hash.indexOf('#page-') === 0) {
            var pageId = safeDecode(hash.replace('#page-', ''));

            if (pageId !== state.currentPageId) {
                loadPage(pageId, { skipHistory: true });
            } else {
                notifyActive(pageId);
            }
        } else {
            if (state.currentPageId !== null) {
                showHome({ skipHistory: true });
            } else {
                notifyClearActive();
            }
        }
    }

    var hashBound = false;

    function initRouter() {
        if (!cfg('ENABLE_HASH_ROUTING', true)) return;
        if (hashBound) return;

        hashBound = true;
        window.addEventListener('hashchange', handleHashChange);
    }

    function initHash() {
        var hash = window.location.hash || '';

        if (hash.indexOf('#page-') === 0) {
            var pageId = safeDecode(hash.replace('#page-', ''));
            loadPage(pageId, { skipHistory: true });
        } else {
            notifyClearActive();
        }
    }

    // ============================================================
    // 导出
    // ============================================================
    window.WIKI = {
        state: state,
        utils: {
            escapeHtml: escapeHtml,
            safeDecode: safeDecode,
            storageGet: storageGet,
            storageSet: storageSet,
            storageRemove: storageRemove,
            getHomeUrl: getHomeUrl,
            hashMatchesPage: hashMatchesPage,
            resetScrollPosition: resetScrollPosition
        },
        cache: {
            isCacheValid: isCacheValid,
            getCachedPage: getCachedPage,
            setCachedPage: setCachedPage,
            clearPageCache: clearPageCache
        },
        version: {
            loadVersion: loadVersion,
            checkVersionAndClearCache: checkVersionAndClearCache
        },
        router: {
            loadPage: loadPage,
            showHome: showHome,
            render404: render404,
            handleHashChange: handleHashChange,
            initRouter: initRouter,
            initHash: initHash,
            reExecuteScripts: reExecuteScripts,
            pushPageHash: pushPageHash
        },
        shutdown: {
            injectShutdownBanner: injectShutdownBanner
        },
        notify: {
            active: notifyActive,
            clearActive: notifyClearActive
        }
    };

    // 兼容现有 onclick 与全局调用
    window.loadPage = loadPage;
    window.showHome = showHome;
    window.clearCacheAndReload = clearCacheAndReload;
    window.resetScrollPosition = resetScrollPosition;
})();
