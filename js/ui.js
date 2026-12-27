// ============================================================
// 方块狂想曲 Wiki · 界面模块
// 侧边栏、卡片、移动端菜单、登录、房间号、首页关服公告等
// 依赖：js/config.js、js/core.js
// 暴露：window.WIKI_UI
// ============================================================
(function () {
    'use strict';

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
    // 登录
    // ============================================================
    function hideAuthElements() {
        var ids = [
            'loginBtn', 'logoutBtn', 'userDisplay',
            'sidebarUser', 'sidebarLoginBtn', 'sidebarLogoutBtn'
        ];

        ids.forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.style.display = 'none';
        });

        var sidebarAuth = document.querySelector('.sidebar-auth');
        if (sidebarAuth) sidebarAuth.style.display = 'none';
    }

    function updateAuthUI() {
        if (!cfg('ENABLE_AUTH_UI', true)) {
            hideAuthElements();
            return;
        }

        var token = null;
        var username = null;

        try {
            token = localStorage.getItem('token');
            username = localStorage.getItem('username');
        } catch (e) {}

        var loginBtn = document.getElementById('loginBtn');
        var logoutBtn = document.getElementById('logoutBtn');
        var userDisplay = document.getElementById('userDisplay');
        var usernameDisplay = document.getElementById('usernameDisplay');

        var sidebarUser = document.getElementById('sidebarUser');
        var sidebarUsername = document.getElementById('sidebarUsername');
        var sidebarLoginBtn = document.getElementById('sidebarLoginBtn');
        var sidebarLogoutBtn = document.getElementById('sidebarLogoutBtn');
        var sidebarAuth = document.querySelector('.sidebar-auth');

        if (sidebarAuth) sidebarAuth.style.display = '';

        if (token && username) {
            if (loginBtn) loginBtn.style.display = 'none';
            if (logoutBtn) logoutBtn.style.display = 'inline-flex';
            if (userDisplay) userDisplay.style.display = 'inline-block';
            if (usernameDisplay) usernameDisplay.textContent = username;

            if (sidebarUser) sidebarUser.style.display = 'flex';
            if (sidebarUsername) sidebarUsername.textContent = username;
            if (sidebarLoginBtn) sidebarLoginBtn.style.display = 'none';
            if (sidebarLogoutBtn) sidebarLogoutBtn.style.display = 'inline';
        } else {
            if (loginBtn) loginBtn.style.display = 'inline-flex';
            if (logoutBtn) logoutBtn.style.display = 'none';
            if (userDisplay) userDisplay.style.display = 'none';

            if (sidebarUser) sidebarUser.style.display = 'none';
            if (sidebarLoginBtn) sidebarLoginBtn.style.display = 'inline';
            if (sidebarLogoutBtn) sidebarLogoutBtn.style.display = 'none';
        }
    }

    function openLoginModal(e) {
        if (e) e.preventDefault();
        if (!cfg('ENABLE_AUTH_UI', true)) return;

        var modal = document.getElementById('loginModal');
        if (!modal) return;

        modal.classList.add('active');

        var input = document.getElementById('loginUsername');
        var errorEl = document.getElementById('loginError');

        if (input) input.value = '';
        if (errorEl) errorEl.classList.remove('show');

        setTimeout(function () {
            if (input) input.focus();
        }, 100);
    }

    function closeLoginModal() {
        var modal = document.getElementById('loginModal');
        if (modal) modal.classList.remove('active');
    }

    function login() {
        if (!cfg('ENABLE_AUTH_UI', true)) return;

        var input = document.getElementById('loginUsername');
        var errorEl = document.getElementById('loginError');
        var username = input ? input.value.trim() : '';

        if (!username) {
            if (errorEl) {
                errorEl.textContent = '请输入用户名';
                errorEl.classList.add('show');
            }
            return;
        }

        if (username.length < 2) {
            if (errorEl) {
                errorEl.textContent = '用户名至少2个字符';
                errorEl.classList.add('show');
            }
            return;
        }

        try {
            localStorage.setItem('token', 'mock-token');
            localStorage.setItem('username', username);
        } catch (e) {}

        closeLoginModal();
        updateAuthUI();
    }

    function logout(e) {
        if (e) e.preventDefault();
        if (!cfg('ENABLE_AUTH_UI', true)) return;

        try {
            localStorage.removeItem('token');
            localStorage.removeItem('username');
        } catch (e) {}

        updateAuthUI();
    }

    function handleGlobalKeydown(e) {
        if (e.key !== 'Escape') return;

        var modal = document.getElementById('loginModal');
        if (modal && modal.classList.contains('active')) {
            closeLoginModal();
        }
    }

    function initAuth() {
        if (!cfg('ENABLE_AUTH_UI', true)) {
            updateAuthUI();

            var modal = document.getElementById('loginModal');
            if (modal) modal.style.display = 'none';
            return;
        }

        var loginUsername = document.getElementById('loginUsername');
        if (loginUsername) {
            loginUsername.removeEventListener('keydown', handleLoginKeydown);
            loginUsername.addEventListener('keydown', handleLoginKeydown);
        }

        var loginModal = document.getElementById('loginModal');
        if (loginModal) {
            loginModal.setAttribute('role', 'dialog');
            loginModal.setAttribute('aria-modal', 'true');

            loginModal.removeEventListener('click', handleLoginModalClick);
            loginModal.addEventListener('click', handleLoginModalClick);
        }

        document.removeEventListener('keydown', handleGlobalKeydown);
        document.addEventListener('keydown', handleGlobalKeydown);

        updateAuthUI();
    }

    function handleLoginKeydown(e) {
        if (e.key === 'Enter') login();
    }

    function handleLoginModalClick(e) {
        if (e.target === this) closeLoginModal();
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
    // 统一初始化
    // ============================================================
    function initUI() {
        renderSidebar();
        renderCards();
        initCards();
        initMobileSidebar();
        initAuth();
        initRoomStatus();
        initHomeShutdownNotice();
        initSidebarHeader();
    }

    // ============================================================
    // 导出与全局兼容
    // ============================================================
    window.WIKI_UI = {
        initUI: initUI,
        renderSidebar: renderSidebar,
        renderCards: renderCards,
        initCards: initCards,
        initMobileSidebar: initMobileSidebar,
        initAuth: initAuth,
        initRoomStatus: initRoomStatus,
        initHomeShutdownNotice: initHomeShutdownNotice,
        updateActiveState: updateActiveState,
        clearActiveState: clearActiveState,
        closeSidebarIfMobile: closeSidebarIfMobile,
        openLoginModal: openLoginModal,
        closeLoginModal: closeLoginModal,
        login: login,
        logout: logout,
        updateAuthUI: updateAuthUI
    };

    window.openLoginModal = openLoginModal;
    window.closeLoginModal = closeLoginModal;
    window.login = login;
    window.logout = logout;
    window.closeSidebarIfMobile = closeSidebarIfMobile;
    window.updateAuthUI = updateAuthUI;
})();
