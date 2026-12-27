// ============================================================
// 方块狂想曲 Wiki · 可选功能模块
// 语录轮播、Giscus、图像文件枚举等
// 依赖：js/config.js、js/core.js
// 暴露：window.WIKI_FEATURES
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

    function log() {
        if (!cfg('ENABLE_DEBUG', false)) return;
        var args = ['[Wiki]'].concat(Array.prototype.slice.call(arguments));
        console.log.apply(console, args);
    }

    // ============================================================
    // 语录
    // ============================================================
    var quotes = [
        { text: '生活不止眼前的苟且，还有诗和远方。', author: '高晓松' },
        { text: '人生若只如初见，何事秋风悲画扇。', author: '纳兰性德' },
        { text: '行动是治愈恐惧的良药。', author: '威廉·詹姆斯' },
        { text: '被酒莫惊春睡重，赌书消得泼茶香。当时只道是寻常。', author: '纳兰性德' },
        { text: '待到秋来九月八，我花开后百花杀。', author: '黄巢' },
        { text: '沉舟侧畔千帆过，病树前头万木春。', author: '刘禹锡' },
        { text: '人生自古谁无死，留取丹心照汗青。', author: '文天祥' },
        { text: '旧时王谢堂前燕，飞入寻常百姓家。', author: '刘禹锡' },
        { text: '欲为圣明除弊事，肯将衰朽惜残年。', author: '韩愈' },
        { text: '而今识尽愁滋味，欲说还休。欲说还休，却道天凉好个秋！', author: '辛弃疾' },
        { text: '可上九天揽月，可下五洋捉鳖，谈笑凯歌还。', author: '毛泽东' },
        { text: '等闲变却故人心，却道故人心易变。', author: '纳兰性德' },
        { text: '从此无心爱良夜，任他明月下西楼。', author: '李益' },
        { text: '世间无限丹青手，一片伤心画不成。', author: '高蟾' },
        { text: '今人不见古时月，今月曾经照古人。', author: '李白' },
        { text: '当时年少春衫薄，骑马倚斜桥，满楼红袖招。', author: '韦庄' },
        { text: '万里悲秋常作客，百年多病独登台。', author: '杜甫' },
        { text: '每个人都有自己注定的那一天。', author: '维吉尔' }
    ];

    var currentQuoteIndex = 0;
    var quoteTimer = null;

    var GRADIENT_COLORS = [
        'linear-gradient(90deg, #ff6b6b, #feca57, #48dbfb, #ff9ff3)',
        'linear-gradient(90deg, #f093fb, #f5576c, #4facfe)',
        'linear-gradient(90deg, #43e97b, #38f9d7)',
        'linear-gradient(90deg, #fa709a, #fee140)',
        'linear-gradient(90deg, #a18cd1, #fbc2eb)',
        'linear-gradient(90deg, #fccb90, #d57eeb)',
        'linear-gradient(90deg, #89f7fe, #66a6ff)',
        'linear-gradient(90deg, #f6d365, #fda085)'
    ];

    function getRandomGradient() {
        return GRADIENT_COLORS[Math.floor(Math.random() * GRADIENT_COLORS.length)];
    }

    function getNextQuote() {
        currentQuoteIndex = (currentQuoteIndex + 1) % quotes.length;
        return quotes[currentQuoteIndex];
    }

    function formatQuoteHTML(quote) {
        var gradient = getRandomGradient();
        var authorLink = 'https://www.baidu.com/s?wd=' + encodeURIComponent(quote.author);

        return '<span class="quote-text" style="background:' + gradient +
            ';-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;">“' +
            escapeHtml(quote.text) + '”</span>' +
            ' <a href="' + escapeHtml(authorLink) + '" target="_blank" rel="noopener" class="quote-author" style="color:#ffffff;-webkit-text-fill-color:#ffffff;">—— ' +
            escapeHtml(quote.author) + '</a>';
    }

    function updateQuoteDisplay(element) {
        if (!element) return;

        var quote = getNextQuote();
        element.innerHTML = formatQuoteHTML(quote);

        element.classList.remove('quote-fade');
        void element.offsetWidth;
        element.classList.add('quote-fade');
    }

    function initQuotes() {
        var display = document.getElementById('quoteDisplay');

        if (!cfg('ENABLE_QUOTES', true)) {
            if (display) display.style.display = 'none';
            if (quoteTimer) {
                clearInterval(quoteTimer);
                quoteTimer = null;
            }
            return;
        }

        if (!display) return;

        display.style.display = '';

        var initialQuote = quotes[0] || { text: '欢迎来到方块狂想曲', author: '服务器' };
        display.innerHTML = formatQuoteHTML(initialQuote);
        display.classList.add('quote-fade');

        var interval = Number(cfg('QUOTE_INTERVAL', 8000));
        if (!isFinite(interval) || interval <= 0) interval = 8000;

        if (quoteTimer) clearInterval(quoteTimer);
        quoteTimer = setInterval(function () {
            updateQuoteDisplay(display);
        }, interval);
    }

    // ============================================================
    // Giscus
    // ============================================================
    function loadGiscus() {
        if (!cfg('ENABLE_GISCUS', true)) return;

        if (document.querySelector('.giscus iframe')) {
            log('Giscus 已加载');
            return;
        }

        if (document.querySelector('script[src*="giscus.app/client.js"]')) {
            log('Giscus 脚本已存在，跳过重复插入');
            return;
        }

        var container = document.querySelector('.giscus');
        if (!container) {
            console.warn('[Wiki] Giscus 容器不存在');
            return;
        }

        container.innerHTML = '';

        var script = document.createElement('script');
        script.src = 'https://giscus.app/client.js';
        script.dataset.repo = 'BlockRhapsody/blockrhapsody.github.io';
        script.dataset.repoId = 'R_kgDOTVXjKQ';
        script.dataset.category = 'General';
        script.dataset.categoryId = '51115557';
        script.dataset.mapping = 'number';
        script.dataset.term = '1';
        script.dataset.strict = '0';
        script.dataset.reactionsEnabled = '1';
        script.dataset.emitMetadata = '0';
        script.dataset.inputPosition = 'bottom';
        script.dataset.theme = 'preferred_color_scheme';
        script.dataset.lang = 'zh-CN';
        script.crossOrigin = 'anonymous';
        script.async = true;

        container.parentNode.insertBefore(script, container.nextSibling);
        log('Giscus 已加载');
    }

    // ============================================================
    // 图像文件枚举
    // ============================================================
    var previewOverlay = null;
    var previewImg = null;
    var previewInfo = null;
    var previewKeyHandler = null;

    function setText(id, value) {
        var el = document.getElementById(id);
        if (el) el.textContent = String(value);
    }

    function getExtension(filename) {
        var parts = String(filename).split('.');
        if (parts.length < 2) return '';
        return parts[parts.length - 1].toLowerCase();
    }

    function destroyPreview() {
        if (previewKeyHandler) {
            document.removeEventListener('keydown', previewKeyHandler);
            previewKeyHandler = null;
        }

        if (previewOverlay && previewOverlay.parentNode) {
            previewOverlay.parentNode.removeChild(previewOverlay);
        }

        previewOverlay = null;
        previewImg = null;
        previewInfo = null;
    }

    function closePreview() {
        if (!previewOverlay) return;

        previewOverlay.classList.remove('active');
        document.body.style.overflow = '';

        setTimeout(destroyPreview, 300);
    }

    function openPreview(url, filename) {
        destroyPreview();

        previewOverlay = document.createElement('div');
        previewOverlay.className = 'preview-overlay';
        previewOverlay.id = 'previewOverlay';

        var closeBtn = document.createElement('button');
        closeBtn.className = 'close-btn';
        closeBtn.textContent = '✕';
        closeBtn.addEventListener('click', closePreview);

        previewImg = document.createElement('img');
        previewImg.alt = filename;

        previewInfo = document.createElement('div');
        previewInfo.className = 'preview-info';
        previewInfo.textContent = filename;

        previewOverlay.appendChild(closeBtn);
        previewOverlay.appendChild(previewImg);
        previewOverlay.appendChild(previewInfo);

        previewOverlay.addEventListener('click', function (e) {
            if (e.target === this) closePreview();
        });

        previewKeyHandler = function (e) {
            if (e.key === 'Escape') closePreview();
        };

        document.addEventListener('keydown', previewKeyHandler);
        document.body.appendChild(previewOverlay);
        document.body.style.overflow = 'hidden';

        previewImg.src = url;
        previewImg.alt = filename;
        previewInfo.textContent = filename;
        previewOverlay.classList.add('active');
    }

    async function initImageGallery() {
        var imageGrid = document.getElementById('imageGrid');
        var loadingStatus = document.getElementById('loadingStatus');
        var noResult = document.getElementById('noResult');
        var errorMsg = document.getElementById('errorMsg');
        var errorDetail = document.getElementById('errorDetail');

        if (!imageGrid) return;

        if (!cfg('ENABLE_IMAGE_GALLERY', true)) {
            if (loadingStatus) {
                loadingStatus.innerHTML = '<p style="margin-top:0.8rem;">图像枚举功能已关闭</p>';
                loadingStatus.style.display = 'block';
            }
            if (imageGrid) imageGrid.style.display = 'none';
            if (noResult) noResult.style.display = 'none';
            if (errorMsg) errorMsg.style.display = 'none';
            return;
        }

        if (imageGrid.dataset.galleryBound !== 'true') {
            imageGrid.dataset.galleryBound = 'true';

            imageGrid.addEventListener('click', function (e) {
                var card = e.target.closest('.image-card');
                if (!card) return;

                var img = card.querySelector('img');
                if (img && img.src) {
                    openPreview(img.src, card.dataset.filename || '');
                }
            });
        }

        var stats = {
            total: 0,
            png: 0,
            jpg: 0,
            jpeg: 0,
            gif: 0,
            svg: 0,
            webp: 0
        };

        try {
            if (loadingStatus) loadingStatus.style.display = 'block';
            if (noResult) noResult.style.display = 'none';
            if (errorMsg) errorMsg.style.display = 'none';
            imageGrid.style.display = 'none';

            var response = await fetch('/icon/index.json?' + Date.now(), { cache: 'no-store' });

            if (!response.ok) {
                throw new Error('index.json 不存在或无法读取 (HTTP ' + response.status + ')');
            }

            var fileList = await response.json();

            if (!Array.isArray(fileList) || fileList.length === 0) {
                if (loadingStatus) loadingStatus.style.display = 'none';
                if (noResult) noResult.style.display = 'block';
                return;
            }

            var validImages = [];
            var basePath = '/icon/';

            for (var i = 0; i < fileList.length; i++) {
                var filename = fileList[i];
                var ext = getExtension(filename);

                validImages.push({
                    filename: filename,
                    url: basePath + filename,
                    ext: ext
                });

                stats.total++;
                if (ext === 'png') stats.png++;
                else if (ext === 'jpg') stats.jpg++;
                else if (ext === 'jpeg') stats.jpeg++;
                else if (ext === 'gif') stats.gif++;
                else if (ext === 'svg') stats.svg++;
                else if (ext === 'webp') stats.webp++;
            }

            setText('totalCount', stats.total);
            setText('pngCount', stats.png + stats.jpeg);
            setText('jpgCount', stats.jpg);
            setText('gifCount', stats.gif);
            setText('svgCount', stats.svg);
            setText('webpCount', stats.webp);

            if (loadingStatus) loadingStatus.style.display = 'none';

            imageGrid.style.display = 'grid';

            var html = '';

            for (var j = 0; j < validImages.length; j++) {
                var img = validImages[j];
                var extClass = img.ext;

                html += '<div class="image-card" data-url="' + escapeHtml(img.url) +
                    '" data-filename="' + escapeHtml(img.filename) + '">';
                html += '<img src="' + escapeHtml(img.url) +
                    '" alt="' + escapeHtml(img.filename) +
                    '" loading="lazy" onerror="this.style.display=\'none\'">';
                html += '<div class="image-info">';
                html += '<span class="filename" title="' + escapeHtml(img.filename) + '">' +
                    escapeHtml(img.filename) + '</span>';
                html += '<span class="format-badge ' + escapeHtml(extClass) + '">' +
                    escapeHtml(img.ext.toUpperCase()) + '</span>';
                html += '</div></div>';
            }

            imageGrid.innerHTML = html;
        } catch (error) {
            if (loadingStatus) loadingStatus.style.display = 'none';
            if (imageGrid) imageGrid.style.display = 'none';
            if (noResult) noResult.style.display = 'none';
            if (errorMsg) errorMsg.style.display = 'block';
            if (errorDetail) errorDetail.textContent = error && error.message ? error.message : String(error);

            console.error('[Wiki] 图像文件加载失败:', error);
        }
    }

    // ============================================================
    // 统一初始化
    // ============================================================
    function initFeatures() {
        initQuotes();
    }

    // ============================================================
    // 导出
    // ============================================================
    window.WIKI_FEATURES = {
        initFeatures: initFeatures,
        initQuotes: initQuotes,
        loadGiscus: loadGiscus,
        initImageGallery: initImageGallery
    };

    window.closePreview = closePreview;
})();
