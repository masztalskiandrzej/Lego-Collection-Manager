/**
 * PWA — aplikacja na telefon instalowana prosto ze strony (bez sklepu).
 *
 * - rejestruje service worker (/sw.js),
 * - obsługuje przyciski z atrybutem [data-pwa-install] („📲 Pobierz na telefon”):
 *     Android / Chrome / Edge  -> systemowe okno „Zainstaluj aplikację” (beforeinstallprompt),
 *     iPhone / iPad            -> instrukcja: Udostępnij → „Do ekranu początkowego”,
 *     Android bez okna          -> instrukcja z menu ⋮ przeglądarki,
 *     komputer                  -> kod QR do otwarcia strony na telefonie
 *                                  (+ „Zainstaluj na komputerze”, jeśli przeglądarka pozwala),
 * - w zainstalowanej aplikacji ukrywa przyciski i dodaje klasę html.is-app.
 *
 * Do funkcji tylko dla aplikacji: if (window.PWA && window.PWA.isApp()) { ... }
 */
(function () {
    'use strict';

    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isMobile = isIOS || isAndroid || /Mobi/i.test(ua);
    // Przeglądarki wbudowane w aplikacje (Messenger, Instagram...) nie pozwalają instalować
    const isInAppBrowser = /FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\/|TikTok|musical_ly|Snapchat|Twitter|LinkedInApp|GSA\//i.test(ua);
    const isIOSSafari = isIOS && !/CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser/i.test(ua) && !isInAppBrowser;

    let deferredPrompt = null;

    function isApp() {
        return (window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches ||
                window.matchMedia('(display-mode: fullscreen)').matches ||
                window.matchMedia('(display-mode: minimal-ui)').matches)) ||
            window.navigator.standalone === true;
    }

    function t(key, fallback) {
        if (window.I18N && typeof window.I18N.t === 'function') {
            const v = window.I18N.t(key);
            if (v && v !== key) return v;
        }
        return fallback || key;
    }

    function markApp() {
        if (isApp()) document.documentElement.classList.add('is-app');
    }
    markApp();

    // ---- Service worker ----
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        window.addEventListener('load', function () {
            navigator.serviceWorker.register('/sw.js').catch(function () { /* bez SW strona działa normalnie */ });
        });
    }

    // ---- Systemowe okno instalacji (Android/Chrome/Edge) ----
    window.addEventListener('beforeinstallprompt', function (e) {
        e.preventDefault();
        deferredPrompt = e;
    });

    window.addEventListener('appinstalled', function () {
        deferredPrompt = null;
        closeSheet();
        document.documentElement.classList.add('pwa-installed');
    });

    async function runPrompt() {
        if (!deferredPrompt) return false;
        const p = deferredPrompt;
        deferredPrompt = null; // można użyć tylko raz
        try {
            await p.prompt();
            const choice = await p.userChoice;
            if (choice && choice.outcome === 'accepted') {
                document.documentElement.classList.add('pwa-installed');
            }
        } catch (err) { return false; }
        return true;
    }

    // ---- Okienko z instrukcją ----
    let sheetEl = null;

    function closeSheet() {
        if (!sheetEl) return;
        sheetEl.classList.remove('open');
        const el = sheetEl;
        sheetEl = null;
        document.removeEventListener('keydown', onKey);
        setTimeout(function () { el.remove(); }, 200);
    }

    function onKey(e) { if (e.key === 'Escape') closeSheet(); }

    function esc(s) {
        return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; });
    }

    // Ikona „Udostępnij” z iOS (kwadrat ze strzałką)
    const SHARE_ICON = '<svg class="pwa-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    const ADD_ICON = '<svg class="pwa-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8.5v7M8.5 12h7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

    function steps(list) {
        return '<ol class="pwa-steps">' + list.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ol>';
    }

    function bodyFor() {
        if (isInAppBrowser) {
            return '<p class="pwa-lead">' + esc(t('pwa.inAppLead', 'Ta przeglądarka nie pozwala instalować aplikacji.')) + '</p>' +
                steps([
                    esc(t('pwa.inAppStep1', 'Otwórz menu tej aplikacji (⋯ lub ⋮).')),
                    esc(isIOS ? t('pwa.inAppStep2ios', 'Wybierz „Otwórz w Safari”.') : t('pwa.inAppStep2android', 'Wybierz „Otwórz w Chrome” (lub w przeglądarce).')),
                    esc(t('pwa.inAppStep3', 'Stuknij tam ponownie „Pobierz na telefon”.'))
                ]);
        }
        if (isIOS) {
            const where = isIOSSafari ? t('pwa.iosShareWhereSafari', 'na dolnym pasku Safari') : t('pwa.iosShareWhereOther', 'w pasku adresu lub w menu przeglądarki');
            return '<p class="pwa-lead">' + esc(t('pwa.iosLead', 'Na iPhonie i iPadzie aplikację dodaje się w trzech krokach:')) + '</p>' +
                steps([
                    esc(t('pwa.iosStep1', 'Stuknij ikonę Udostępnij')) + ' ' + SHARE_ICON + ' ' + esc(where) + '.',
                    esc(t('pwa.iosStep2', 'Przewiń w dół i wybierz')) + ' ' + ADD_ICON + ' <b>' + esc(t('pwa.iosAddLabel', 'Do ekranu początkowego')) + '</b>.',
                    esc(t('pwa.iosStep3', 'Stuknij „Dodaj” w prawym górnym rogu.'))
                ]) +
                '<p class="pwa-note">' + esc(t('pwa.iosNote', 'Ikona Bricks pojawi się na ekranie telefonu, a aplikacja otworzy się na pełnym ekranie, bez paska przeglądarki.')) + '</p>' +
                (isIOSSafari ? '<div class="pwa-arrow" aria-hidden="true">↓</div>' : '');
        }
        if (isAndroid || isMobile) {
            return '<p class="pwa-lead">' + esc(t('pwa.androidLead', 'Zainstaluj aplikację z menu przeglądarki:')) + '</p>' +
                steps([
                    esc(t('pwa.androidStep1', 'Stuknij menu ⋮ w prawym górnym rogu przeglądarki.')),
                    '<b>' + esc(t('pwa.androidStep2', '„Zainstaluj aplikację” lub „Dodaj do ekranu głównego”.')) + '</b>',
                    esc(t('pwa.androidStep3', 'Potwierdź „Zainstaluj”.'))
                ]) +
                '<p class="pwa-note">' + esc(t('pwa.androidNote', 'Najlepiej działa w Chrome. Ikona Bricks pojawi się na ekranie telefonu.')) + '</p>';
        }
        // Komputer: kod QR do otwarcia strony na telefonie
        return '<p class="pwa-lead">' + esc(t('pwa.desktopLead', 'Zeskanuj kod aparatem telefonu, otwórz stronę i stuknij „Pobierz na telefon”.')) + '</p>' +
            '<div class="pwa-qr" id="pwaQr"><span class="pwa-qr-loading">…</span></div>' +
            '<p class="pwa-url">' + esc(location.host) + '</p>' +
            '<p class="pwa-note">' + esc(t('pwa.desktopNote', 'Działa na iPhonie (Safari) i na Androidzie (Chrome).')) + '</p>' +
            (deferredPrompt ? '<button type="button" class="pwa-btn-secondary" id="pwaInstallHere">' + esc(t('pwa.installHere', '💻 Zainstaluj na tym komputerze')) + '</button>' : '');
    }

    function loadQr(cb) {
        if (typeof window.qrcode === 'function') return cb(window.qrcode);
        const s = document.createElement('script');
        s.src = 'js/vendor/qrcode-generator.js';
        s.onload = function () { cb(window.qrcode); };
        s.onerror = function () { cb(null); };
        document.head.appendChild(s);
    }

    function openSheet() {
        closeSheet();
        const wrap = document.createElement('div');
        wrap.className = 'pwa-sheet-overlay';
        wrap.innerHTML =
            '<div class="pwa-sheet" role="dialog" aria-modal="true" aria-labelledby="pwaSheetTitle">' +
                '<button type="button" class="pwa-close" aria-label="' + esc(t('pwa.close', 'Zamknij')) + '">&times;</button>' +
                '<div class="pwa-head">' +
                    '<img src="images/app-icon-192.png?v=2" alt="" class="pwa-app-icon">' +
                    '<div><h2 id="pwaSheetTitle">' + esc(t('pwa.title', 'Pobierz na telefon')) + '</h2>' +
                    '<p class="pwa-sub">Bricks Collection Manager</p></div>' +
                '</div>' +
                bodyFor() +
            '</div>';
        document.body.appendChild(wrap);
        sheetEl = wrap;
        requestAnimationFrame(function () { wrap.classList.add('open'); });

        wrap.addEventListener('click', function (e) { if (e.target === wrap) closeSheet(); });
        wrap.querySelector('.pwa-close').addEventListener('click', closeSheet);
        document.addEventListener('keydown', onKey);

        const here = wrap.querySelector('#pwaInstallHere');
        if (here) here.addEventListener('click', function () { closeSheet(); runPrompt(); });

        const qrBox = wrap.querySelector('#pwaQr');
        if (qrBox) {
            loadQr(function (qrcode) {
                if (!qrcode) { qrBox.remove(); return; }
                const qr = qrcode(0, 'M');
                qr.addData(location.origin + '/');
                qr.make();
                qrBox.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
            });
        }
    }

    async function onInstallClick(e) {
        e.preventDefault();
        if (isApp()) return;
        // Android / Chrome / Edge: od razu systemowe okno instalacji
        if (deferredPrompt && isMobile) {
            if (await runPrompt()) return;
        }
        openSheet();
    }

    function bind(root) {
        (root || document).querySelectorAll('[data-pwa-install]').forEach(function (btn) {
            if (btn.__pwaBound) return;
            btn.__pwaBound = true;
            btn.addEventListener('click', onInstallClick);
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { bind(); });
    else bind();

    if (window.matchMedia) {
        const mq = window.matchMedia('(display-mode: standalone)');
        if (mq.addEventListener) mq.addEventListener('change', markApp);
    }

    window.PWA = {
        isApp: isApp,
        isIOS: isIOS,
        isAndroid: isAndroid,
        canPrompt: function () { return !!deferredPrompt; },
        openInstall: function () { return onInstallClick({ preventDefault: function () {} }); }
    };
})();
