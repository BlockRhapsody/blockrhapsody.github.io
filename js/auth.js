// ============================================================
// 方块狂想曲 Wiki · GitHub 登录模块
// 依赖：js/config.js
// 暴露：window.WIKI_AUTH
// ============================================================
(function () {
    'use strict';

    var USERNAME_KEY = 'wiki_gh_username';
    var AVATAR_KEY = 'wiki_gh_avatar';

    var GITHUB_CLIENT_ID = 'Ov23liXLWcMndegsr2lJ';
    var REDIRECT_URI = 'https://blockrhapsody.github.io/github-callback.html';
    var API_URL = 'https://blockrhapsody-wiki.vercel.app/api/github-oauth';

    function cfg(key, fallback) {
        try {
            if (window.WIKI_CONFIG_API && typeof window.WIKI_CONFIG_API.getConfig === 'function') {
                var v = window.WIKI_CONFIG_API.getConfig(key);
                return (v === undefined || v === null) ? fallback : v;
            }
        } catch (e) {}
        return fallback;
    }

    function getUsername() {
        try { return localStorage.getItem(USERNAME_KEY); } catch (e) { return null; }
    }

    function getAvatar() {
        try { return localStorage.getItem(AVATAR_KEY); } catch (e) { return null; }
    }

    function saveUser(username, avatar) {
        try {
            localStorage.setItem(USERNAME_KEY, username);
            if (avatar) localStorage.setItem(AVATAR_KEY, avatar);
            localStorage.setItem('token', 'github-authenticated');
            localStorage.setItem('username', username);
        } catch (e) {}
    }

    function clearAuth() {
        try {
            localStorage.removeItem(USERNAME_KEY);
            localStorage.removeItem(AVATAR_KEY);
            localStorage.removeItem('token');
            localStorage.removeItem('username');
        } catch (e) {}
    }

    function updateAuthUI() {
        var username = getUsername();
        var loggedIn = !!username;

        var loginBtn = document.getElementById('loginBtn');
        var logoutBtn = document.getElementById('logoutBtn');
        var userDisplay = document.getElementById('userDisplay');
        var usernameDisplay = document.getElementById('usernameDisplay');

        var sidebarUser = document.getElementById('sidebarUser');
        var sidebarUsername = document.getElementById('sidebarUsername');
        var sidebarLoginBtn = document.getElementById('sidebarLoginBtn');
        var sidebarLogoutBtn = document.getElementById('sidebarLogoutBtn');
        var sidebarAuth = document.querySelector('.sidebar-auth');

        if (!cfg('ENABLE_AUTH_UI', true)) {
            [loginBtn, logoutBtn, userDisplay, sidebarUser, sidebarLoginBtn, sidebarLogoutBtn].forEach(function (el) {
                if (el) el.style.display = 'none';
            });
            if (sidebarAuth) sidebarAuth.style.display = 'none';
            return;
        }

        if (sidebarAuth) sidebarAuth.style.display = '';

        if (loggedIn) {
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

    function startGitHubLogin(e) {
        if (e) e.preventDefault();
        if (!cfg('ENABLE_AUTH_UI', true)) return;

        var state = Math.random().toString(36).slice(2);
        try { sessionStorage.setItem('gh_oauth_state', state); } catch (err) {}

        var authUrl =
            'https://github.com/login/oauth/authorize' +
            '?client_id=' + encodeURIComponent(GITHUB_CLIENT_ID) +
            '&redirect_uri=' + encodeURIComponent(REDIRECT_URI) +
            '&scope=' + encodeURIComponent('read:user') +
            '&state=' + encodeURIComponent(state);

        var popup = window.open(authUrl, 'github-oauth', 'width=600,height=700');
        if (!popup) {
            alert('请允许弹出窗口以完成 GitHub 登录');
        }
    }

    function exchangeCode(code) {
        fetch(API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: code })
        })
        .then(function (res) {
            return res.json().then(function (data) {
                if (!res.ok) throw new Error(data.error || '登录失败');
                return data;
            });
        })
        .then(function (data) {
            if (!data.username) throw new Error('未返回用户名');
            saveUser(data.username, data.avatar_url || '');
            updateAuthUI();
        })
        .catch(function (err) {
            console.error('[Wiki Auth] GitHub 登录失败:', err);
            alert('GitHub 登录失败：' + (err.message || '请稍后重试'));
        });
    }

    window.addEventListener('message', function (event) {
        if (event.origin !== window.location.origin) return;
        var data = event.data || {};
        if (data.type !== 'github-oauth-result') return;

        if (data.error) {
            console.warn('[Wiki Auth] 授权被拒绝或出错:', data.error, data.errorDescription);
            return;
        }

        if (data.code) {
            exchangeCode(data.code);
        }
    });

    function logout(e) {
        if (e) e.preventDefault();
        clearAuth();
        updateAuthUI();
    }

    function initAuth() {
        var loginBtn = document.getElementById('loginBtn');
        var sidebarLoginBtn = document.getElementById('sidebarLoginBtn');
        var logoutBtn = document.getElementById('logoutBtn');
        var sidebarLogoutBtn = document.getElementById('sidebarLogoutBtn');

        if (loginBtn) loginBtn.addEventListener('click', startGitHubLogin);
        if (sidebarLoginBtn) sidebarLoginBtn.addEventListener('click', startGitHubLogin);
        if (logoutBtn) logoutBtn.addEventListener('click', logout);
        if (sidebarLogoutBtn) sidebarLogoutBtn.addEventListener('click', logout);

        updateAuthUI();
    }

    window.WIKI_AUTH = {
        initAuth: initAuth,
        updateAuthUI: updateAuthUI,
        logout: logout
    };
})();
