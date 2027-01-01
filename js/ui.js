// ============================================================
// 方块狂想曲 Wiki · 界面模块
// 侧边栏、卡片、移动端菜单、房间号、首页关服公告、搜索 UI
// 依赖：js/config.js、js/core.js、js/search.js
// 暴露：window.WIKI_UI
// ============================================================
(function () {
    'use strict';

    var TYPE_LABELS = {
        pageName: '页面',
        title: '主标题',
        subtitle: '副标题',
        heading: '章节',
        paragraph: '正文'
    };

    var searchHandle = null;
    var searchSeq = 0;
    var searchTimer = null;
    var selectedResultKey = null;
    var searchHotkeyBound = false;

    function cfg(key, fallback) {
        try {
            if (window.WIKI_CONFIG_API && typeof window.WIKI_CONFIG_API.getConfig === 'function') {
                var v = window.WIKI_CONFIG_API.getConfig(key);
                return (v === undefined || v === null) ? fallback : v;
            }
        } catch (e) {}
        return fallback;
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

    function safeDecode(str) {
        if (window.WIKI && window.WIKI.utils && typeof window.WIKI.utils.safeDecode === 'function') {
            return window.WIKI.utils.safeDecode(str);
        }
        try {
            return decodeURIComponent(str);
        } catch (e) {
            return str;
        }
    }

    function normalizeText(s) {
        return String(s == null ? '' : s)
            .replace(/[\u200B-\u200D\uFEFF]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    // ============================================================
    // 侧边栏
    // ============================================================
    function getCategoryItems(category) {
        var raw = category.items || [];

        if (raw.length > 0 && typeof raw[0] === 'object') {
            return raw;
        }

        if (typeof window.getMenuItems === 'function') {
            return window.getMenuItems(category);
        }

        var names = window.displayNames || {};
        return raw.map(function (name) {
            return { name: name, indent: 0, display: names[name] || name };
        });
    }

    function handleToggle(e) {
        e.stopPropagation();

        var parent = this.closest('.category');
        var sub = parent ? parent.querySelector('.sub-menu') : null;
        if (!sub) return;

        var isOpen = sub.classList.toggle('open');
        this.classList.toggle('open', isOpen);
        this.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    }

    function handleLinkClick(e) {
        var href = this.getAttribute('href') || '';
        if (href.indexOf('#page-') !== 0) return;

        e.preventDefault();

        var pageId = safeDecode(href.replace('#page-', ''));
        var load = (window.WIKI && window.WIKI.router && window.WIKI.router.loadPage) || window.loadPage;

        if (typeof load === 'function') {
            load(pageId);
        }

        closeSidebarIfMobile();
    }

    function renderSidebar() {
        var desktopSidebar = document.getElementById('desktopSidebar');
        var mobileMenuList = document.getElementById('mobileMenuList');

        if (!desktopSidebar || !mobileMenuList) {
            console.warn('[Wiki] 侧边栏容器未找到');
            return;
        }

        if (!cfg('ENABLE_SIDEBAR', true)) {
            desktopSidebar.style.display = 'none';
            mobileMenuList.innerHTML = '';
            return;
        }

        desktopSidebar.style.display = '';

        if (typeof window.sidebarMenu === 'undefined' || !Array.isArray(window.sidebarMenu)) {
            console.warn('[Wiki] sidebarMenu 未定义，请确保 data.js 已加载');
            return;
        }

        var names = window.displayNames || {};
        var html = '';

        window.sidebarMenu.forEach(function (category) {
            var items = getCategoryItems(category);

            html += '<li class="category">';
            html += '<span class="category-toggle" aria-expanded="false">' +
                '<i class="fas ' + escapeHtml(category.icon || '') + '"></i> ' +
                escapeHtml(category.title || '') +
                '</span>';
            html += '<ul class="sub-menu">';

            items.forEach(function (item) {
                var displayName = item.display || names[item.name] || item.name;
                var indent = item.indent || 0;

                var style = indent > 0
                    ? 'padding-left:' + (1.2 + (indent - 1) * 0.8) +
                      'rem;font-size:clamp(0.8rem, 0.9vw, 0.9rem);color:var(--text-muted);'
                    : '';

                html += '<li style="' + style + '">' +
                    '<a href="#page-' + encodeURIComponent(item.name) + '">' +
                    escapeHtml(displayName) +
                    '</a></li>';
            });

            html += '</ul></li>';
        });

        desktopSidebar.innerHTML = '<nav class="sidebar-nav"><ul>' + html + '</ul></nav>';
        mobileMenuList.innerHTML = html;

        document.querySelectorAll('.category-toggle').forEach(function (toggle) {
            toggle.removeEventListener('click', handleToggle);
            toggle.addEventListener('click', handleToggle);
        });

        document.querySelectorAll('.sub-menu a').forEach(function (link) {
            link.removeEventListener('click', handleLinkClick);
            link.addEventListener('click', handleLinkClick);
        });
    }

    function clearActiveState() {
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

    function updateActiveState(pageId) {
        clearActiveState();

        document.querySelectorAll('.sub-menu a').forEach(function (link) {
            var href = link.getAttribute('href') || '';
            if (href.indexOf('#page-') !== 0) return;

            var target = safeDecode(href.replace('#page-', ''));
            if (target !== pageId) return;

            link.classList.add('active');
            link.setAttribute('aria-current', 'page');

            var parentSub = link.closest('.sub-menu');
            if (parentSub) {
                parentSub.classList.add('open');

                var category = parentSub.closest('.category');
                var parentToggle = category ? category.querySelector('.category-toggle') : null;

                if (parentToggle) {
                    parentToggle.classList.add('open');
                    parentToggle.setAttribute('aria-expanded', 'true');
                }
            }
        });

        document.querySelectorAll('.card-list li[data-page]').forEach(function (el) {
            if (el.dataset.page === pageId) {
                el.classList.add('active');
            }
        });
    }

    // ============================================================
    // 移动端侧边栏 / 汉堡菜单
    // ============================================================
    function closeMobileSidebar() {
        var sidebar = document.getElementById('mobileSidebar');
        var hamburger = document.getElementById('hamburgerBtn');
        var overlay = document.getElementById('mobileOverlay');

        if (sidebar) sidebar.classList.remove('open');
        if (hamburger) {
            hamburger.classList.remove('open');
            hamburger.setAttribute('aria-expanded', 'false');
        }
        if (overlay) overlay.classList.remove('active');

        document.body.style.overflow = '';
    }

    function closeSidebarIfMobile() {
        if (window.innerWidth < 769) {
            closeMobileSidebar();
        }
    }

    function toggleMobileSidebar(e) {
        if (e) e.stopPropagation();

        var sidebar = document.getElementById('mobileSidebar');
        var hamburger = document.getElementById('hamburgerBtn');
        var overlay = document.getElementById('mobileOverlay');

        if (!sidebar || !hamburger || !overlay) return;

        var isOpen = sidebar.classList.toggle('open');
        hamburger.classList.toggle('open', isOpen);
        overlay.classList.toggle('active', isOpen);
        hamburger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');

        document.body.style.overflow = isOpen ? 'hidden' : '';
    }

    function handleResize() {
        if (window.innerWidth >= 769) {
            closeMobileSidebar();
        }
    }

    function initMobileSidebar() {
        var hamburger = document.getElementById('hamburgerBtn');
        var sidebar = document.getElementById('mobileSidebar');
        var overlay = document.getElementById('mobileOverlay');

        if (!hamburger || !sidebar || !overlay) {
            console.warn('[Wiki] 汉堡菜单元素未找到');
            return;
        }

        if (!cfg('ENABLE_MOBILE_SIDEBAR', true)) {
            hamburger.style.display = 'none';
            return;
        }

        if (!cfg('ENABLE_SIDEBAR', true)) {
            hamburger.style.display = 'none';
            sidebar.style.display = 'none';
            overlay.style.display = 'none';
            return;
        }

        hamburger.style.display = '';
        hamburger.setAttribute('aria-expanded', sidebar.classList.contains('open') ? 'true' : 'false');

        hamburger.removeEventListener('click', toggleMobileSidebar);
        hamburger.addEventListener('click', toggleMobileSidebar);

        overlay.removeEventListener('click', closeMobileSidebar);
        overlay.addEventListener('click', closeMobileSidebar);

        window.removeEventListener('resize', handleResize);
        window.addEventListener('resize', handleResize);
    }

    // ============================================================
    // 首页卡片
    // ============================================================
    function getDisplayName(key) {
        var names = window.displayNames || {};
        return names[key] || key;
    }

    function renderCards() {
        var grid = document.getElementById('cardGrid');
        if (!grid) return;

        if (!cfg('ENABLE_CARDS', true)) {
            grid.innerHTML = '';
            grid.style.display = 'none';
            return;
        }

        grid.style.display = '';

        if (typeof window.cardData === 'undefined' || !Array.isArray(window.cardData)) {
            console.warn('[Wiki] cardData 未定义，请确保 data.js 已加载');
            return;
        }

        var html = '';

        window.cardData.forEach(function (cat) {
            var itemsHtml = '';

            (cat.items || []).forEach(function (key) {
                itemsHtml += '<li data-page="' + escapeHtml(key) + '" data-selected="false">' +
                    '<i class="fas fa-file-alt"></i> ' +
                    escapeHtml(getDisplayName(key)) +
                    '</li>';
            });

            html += '<div class="card">' +
                '<div class="card-title">' +
                '<i class="fas ' + escapeHtml(cat.icon || '') + '"></i> ' +
                escapeHtml(cat.title || '') +
                '</div>' +
                '<ul class="card-list">' + itemsHtml + '</ul>' +
                '</div>';
        });

        grid.innerHTML = html;
    }

    function initCards() {
        var grid = document.getElementById('cardGrid');
        if (!grid) return;
        if (!cfg('ENABLE_CARDS', true)) return;
        if (grid.dataset.cardsBound === 'true') return;

        grid.dataset.cardsBound = 'true';

        grid.addEventListener('click', function (e) {
            var target = e.target.closest('.card-list li');
            if (!target || !target.dataset.page) return;

            var isMobile = window.innerWidth < 769;
            var load = (window.WIKI && window.WIKI.router && window.WIKI.router.loadPage) || window.loadPage;

            if (typeof load !== 'function') return;

            if (isMobile) {
                var isSelected = target.dataset.selected === 'true';

                document.querySelectorAll('.card-list li').forEach(function (li) {
                    li.dataset.selected = 'false';
                    li.classList.remove('selected');
                });

                if (isSelected) {
                    load(target.dataset.page);
                } else {
                    target.dataset.selected = 'true';
                    target.classList.add('selected');
                }
            } else {
                load(target.dataset.page);
            }
        });
    }

    // ============================================================
    // 房间号横幅
    // ============================================================
    function initRoomStatus() {
        var banner = document.getElementById('roomBanner');
        var display = document.getElementById('roomNumberDisplay');

        if (!banner || !display) return;

        if (!cfg('ENABLE_ROOM_BANNER', true)) {
            banner.classList.remove('show');
            banner.style.display = 'none';
            return;
        }

        banner.style.display = '';

        fetch('/room_number.txt?' + Date.now(), { cache: 'no-store' })
            .then(function (response) {
                if (!response.ok) throw new Error('文件不存在');
                return response.text();
            })
            .then(function (text) {
                var match = text.match(/setroomnumber:"([^"]+)"/);

                if (match && match[1]) {
                    display.textContent = match[1];
                    banner.classList.add('show');
                } else {
                    banner.classList.remove('show');
                    console.log('[Wiki] room_number.txt 格式错误，未找到有效房间号');
                }
            })
            .catch(function () {
                banner.classList.remove('show');
                console.log('[Wiki] room_number.txt 未找到，房间号横幅已隐藏');
            });
    }

    // ============================================================
    // 首页关服公告
    // ============================================================
    function initHomeShutdownNotice() {
        var notices = document.querySelectorAll('.shutdown-notice');

        if (!cfg('ENABLE_HOME_SHUTDOWN_NOTICE', true)) {
            notices.forEach(function (el) {
                el.style.display = 'none';
            });
            return;
        }

        notices.forEach(function (el) {
            el.style.display = '';
        });
    }

    // ============================================================
    // 侧边栏头部返回首页
    // ============================================================
    function initSidebarHeader() {
        if (!cfg('ENABLE_SIDEBAR', true)) return;

        var header = document.getElementById('sidebarHeader');
        if (!header) return;

        header.removeEventListener('click', handleSidebarHeaderClick);
        header.addEventListener('click', handleSidebarHeaderClick);
    }

    function handleSidebarHeaderClick() {
        var showHome = (window.WIKI && window.WIKI.router && window.WIKI.router.showHome) || window.showHome;

        if (typeof showHome === 'function') {
            showHome();
        } else if (window.WIKI && window.WIKI.utils && typeof window.WIKI.utils.getHomeUrl === 'function') {
            window.location.href = window.WIKI.utils.getHomeUrl();
        } else {
            window.location.href = '/';
        }

        closeSidebarIfMobile();
    }

    // ============================================================
    // 搜索 UI（默认调用方）
    // ============================================================
    function tokenizeQuery(query) {
        return String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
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

    function createSearchButton() {
        var navActions = document.querySelector('.nav-actions');
        if (!navActions) return;
        if (document.getElementById('searchBtn')) return;

        var btn = document.createElement('button');
        btn.id = 'searchBtn';
        btn.type = 'button';
        btn.className = 'nav-btn search-nav-btn';
        btn.title = '搜索 (Ctrl+K)';
        btn.setAttribute('aria-label', '搜索');
        btn.innerHTML = '<i class="fas fa-search"></i><span class="hide-on-mobile"> 搜索</span>';
        btn.addEventListener('click', openSearchModal);

        // 追加到末尾，配合 CSS order 在移动端放到语录右侧
        navActions.appendChild(btn);
    }

    function createSearchModal() {
        if (document.getElementById('searchModal')) return;

        var modal = document.createElement('div');
        modal.id = 'searchModal';
        modal.className = 'modal-overlay search-modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-label', '站内搜索');

        modal.innerHTML =
            '<div class="search-box">' +
                '<div class="search-input-row">' +
                    '<i class="fas fa-search"></i>' +
                    '<input type="text" id="searchInput" placeholder="搜索页面、标题、正文..." autocomplete="off" />' +
                    '<button type="button" id="searchCloseBtn" class="search-close-btn" aria-label="关闭搜索">✕</button>' +
                '</div>' +
                '<div id="searchStatus" class="search-status"></div>' +
                '<div id="searchResults" class="search-results">' +
                    '<div class="search-empty">输入关键词开始搜索</div>' +
                '</div>' +
            '</div>';

        document.body.appendChild(modal);

        modal.addEventListener('click', function (e) {
            if (e.target === modal) closeSearchModal();
        });

        var closeBtn = document.getElementById('searchCloseBtn');
        if (closeBtn) {
            closeBtn.addEventListener('click', closeSearchModal);
        }

        var input = document.getElementById('searchInput');
        if (input) {
            input.addEventListener('input', handleSearchInput);
            input.addEventListener('keydown', function (e) {
                if (e.key === 'Escape') {
                    closeSearchModal();
                } else if (e.key === 'Enter') {
                    var first = document.querySelector('#searchResults .search-result-page-title, #searchResults .search-result-item');
                    if (first) first.click();
                }
            });
        }
    }

    function initSearchUI() {
        if (!cfg('ENABLE_SEARCH', true)) {
            var btn = document.getElementById('searchBtn');
            if (btn && btn.parentNode) btn.parentNode.removeChild(btn);
            var modal = document.getElementById('searchModal');
            if (modal && modal.parentNode) modal.parentNode.removeChild(modal);
            return;
        }

        createSearchButton();
        createSearchModal();

        if (!searchHotkeyBound) {
            searchHotkeyBound = true;
            document.addEventListener('keydown', function (e) {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                    e.preventDefault();
                    openSearchModal();
                }
            });
        }
    }

    function openSearchModal() {
        if (!cfg('ENABLE_SEARCH', true)) return;

        var modal = document.getElementById('searchModal');
        if (!modal) return;

        if (searchHandle) {
            searchHandle.cancel();
            searchHandle = null;
        }
        if (searchTimer) {
            clearTimeout(searchTimer);
            searchTimer = null;
        }

        searchSeq++;
        selectedResultKey = null;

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

        if (searchTimer) {
            clearTimeout(searchTimer);
            searchTimer = null;
        }
        if (searchHandle) {
            searchHandle.cancel();
            searchHandle = null;
        }
        searchSeq++;
        selectedResultKey = null;
    }

    function handleSearchInput() {
        var input = document.getElementById('searchInput');
        var q = input ? input.value.trim() : '';
        var resultsEl = document.getElementById('searchResults');
        var statusEl = document.getElementById('searchStatus');

        if (searchTimer) {
            clearTimeout(searchTimer);
            searchTimer = null;
        }

        if (!q) {
            if (searchHandle) {
                searchHandle.cancel();
                searchHandle = null;
            }
            searchSeq++;
            selectedResultKey = null;
            if (resultsEl) {
                resultsEl.innerHTML = '<div class="search-empty">输入关键词开始搜索</div>';
            }
            if (statusEl) statusEl.textContent = '';
            return;
        }

        searchTimer = setTimeout(function () {
            performSearch(q);
        }, 200);
    }

    function performSearch(query) {
        var resultsEl = document.getElementById('searchResults');
        var statusEl = document.getElementById('searchStatus');

        if (searchHandle) {
            searchHandle.cancel();
            searchHandle = null;
        }

        var seq = ++searchSeq;

        if (!window.WIKI_SEARCH || typeof window.WIKI_SEARCH.search !== 'function') {
            if (statusEl) statusEl.textContent = '搜索模块未加载';
            if (resultsEl) resultsEl.innerHTML = '<div class="search-empty">搜索模块未加载</div>';
            return;
        }

        if (resultsEl) {
            resultsEl.innerHTML = '<div class="search-empty">搜索中...</div>';
        }
        if (statusEl) statusEl.textContent = '正在搜索...';

        var maxMatches = Number(cfg('SEARCH_MAX_MATCHES_PER_PAGE', 3));
        if (!isFinite(maxMatches) || maxMatches < 1) maxMatches = 3;

        var maxPages = Number(cfg('SEARCH_MAX_PAGES', 30));
        if (!isFinite(maxPages) || maxPages < 1) maxPages = 30;

        var previewLength = Number(cfg('SEARCH_PREVIEW_LENGTH', 80));
        if (!isFinite(previewLength) || previewLength < 0) previewLength = 80;

        searchHandle = window.WIKI_SEARCH.search(query, {
            detail: 'full',
            maxMatchesPerPage: maxMatches,
            maxPages: maxPages,
            previewLength: previewLength,
            onProgress: function (p) {
                if (seq !== searchSeq) return;
                if (statusEl) {
                    statusEl.textContent = '正在搜索 (' + p.done + '/' + p.total + ')...';
                }
            },
            onUpdate: function (list) {
                if (seq !== searchSeq) return;
                if (list && list.length) {
                    renderSearchResults(list, query);
                }
            },
            onDone: function (summary) {
                if (seq !== searchSeq) return;

                if (summary && summary.disabled) {
                    if (statusEl) statusEl.textContent = '搜索功能已关闭';
                    if (resultsEl) resultsEl.innerHTML = '<div class="search-empty">搜索功能已关闭</div>';
                    return;
                }

                if (summary && summary.cancelled) return;

                var results = (summary && summary.results) || [];
                renderSearchResults(results, query);

                if (statusEl) {
                    if (summary && summary.matchedPages > 0) {
                        statusEl.textContent = '找到 ' + summary.matchedPages + ' 个页面';
                    } else {
                        statusEl.textContent = '没有找到相关内容';
                    }
                }
            },
            onError: function (pageId, err) {
                if (seq !== searchSeq) return;
                console.warn('[Wiki Search] 页面索引失败:', pageId, err);
            }
        });
    }

    function renderSearchResults(results, query) {
        var resultsEl = document.getElementById('searchResults');
        if (!resultsEl) return;

        if (!results || !results.length) {
            resultsEl.innerHTML = '<div class="search-empty">没有找到与 “' + escapeHtml(query) + '” 相关的内容</div>';
            return;
        }

        var tokens = tokenizeQuery(query);
        var html = '';

        results.forEach(function (r) {
            var pageTitle = r.displayName || r.pageId;
            var titleKey = r.pageId + '|';
            var titleSelected = selectedResultKey === titleKey;

            html += '<div class="search-result-page">';
            html += '<a class="search-result-page-title' + (titleSelected ? ' selected' : '') +
                '" data-page="' + escapeHtml(r.pageId) +
                '" data-key="' + escapeHtml(titleKey) +
                '" data-selected="' + (titleSelected ? 'true' : 'false') + '">' +
                highlightText(pageTitle, tokens) +
                '</a>';

            if (r.matches && r.matches.length) {
                r.matches.forEach(function (m) {
                    var text = m.preview || m.text || '';
                    var fullText = m.text || m.preview || '';
                    var typeLabel = TYPE_LABELS[m.type] || '内容';
                    var itemKey = r.pageId + '|' + fullText;
                    var itemSelected = selectedResultKey === itemKey;

                    html += '<div class="search-result-item' + (itemSelected ? ' selected' : '') +
                        '" data-page="' + escapeHtml(r.pageId) +
                        '" data-full-text="' + escapeHtml(fullText) +
                        '" data-key="' + escapeHtml(itemKey) +
                        '" data-selected="' + (itemSelected ? 'true' : 'false') + '">' +
                        '<span class="search-result-type">' + escapeHtml(typeLabel) + '</span>' +
                        '<span class="search-result-text">' + highlightText(text, tokens) + '</span>' +
                        '</div>';
                });
            } else if (r.subtitle) {
                var subKey = r.pageId + '|' + r.subtitle;
                var subSelected = selectedResultKey === subKey;

                html += '<div class="search-result-item' + (subSelected ? ' selected' : '') +
                    '" data-page="' + escapeHtml(r.pageId) +
                    '" data-full-text="' + escapeHtml(r.subtitle) +
                    '" data-key="' + escapeHtml(subKey) +
                    '" data-selected="' + (subSelected ? 'true' : 'false') + '">' +
                    '<span class="search-result-type">副标题</span>' +
                    '<span class="search-result-text">' + highlightText(r.subtitle, tokens) + '</span>' +
                    '</div>';
            }

            html += '</div>';
        });

        resultsEl.innerHTML = html;
        bindSearchResultClicks(resultsEl);
    }

    function bindSearchResultClicks(container) {
        container.querySelectorAll('.search-result-page-title, .search-result-item').forEach(function (el) {
            el.addEventListener('click', function () {
                var pageId = this.dataset.page;
                var fullText = this.dataset.fullText || '';
                var key = this.dataset.key || (pageId + '|' + fullText);

                if (window.innerWidth < 769) {
                    var isSelected = this.dataset.selected === 'true';

                    container.querySelectorAll('.search-result-page-title, .search-result-item').forEach(function (item) {
                        item.dataset.selected = 'false';
                        item.classList.remove('selected');
                    });

                    if (!isSelected) {
                        this.dataset.selected = 'true';
                        this.classList.add('selected');
                        selectedResultKey = key;
                        return;
                    }
                }

                selectedResultKey = null;
                closeSearchModal();
                goToPage(pageId);

                if (fullText) {
                    waitForPage(pageId, function () {
                        setTimeout(function () {
                            scrollToMatchText(fullText);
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

    function scrollToMatchText(text) {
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
    // 统一初始化
    // ============================================================
    function initUI() {
        renderSidebar();
        renderCards();
        initCards();
        initMobileSidebar();
        initRoomStatus();
        initHomeShutdownNotice();
        initSidebarHeader();
        initSearchUI();
    }

    // ============================================================
    // 导出
    // ============================================================
    window.WIKI_UI = {
        initUI: initUI,
        renderSidebar: renderSidebar,
        renderCards: renderCards,
        initCards: initCards,
        initMobileSidebar: initMobileSidebar,
        initRoomStatus: initRoomStatus,
        initHomeShutdownNotice: initHomeShutdownNotice,
        initSidebarHeader: initSidebarHeader,
        updateActiveState: updateActiveState,
        clearActiveState: clearActiveState,
        closeSidebarIfMobile: closeSidebarIfMobile,
        initSearchUI: initSearchUI,
        openSearchModal: openSearchModal,
        closeSearchModal: closeSearchModal
    };

    window.closeSidebarIfMobile = closeSidebarIfMobile;
})();
