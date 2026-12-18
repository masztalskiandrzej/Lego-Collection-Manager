/**
 * „+ Dodaj zestaw” w aplikacji na telefon: wybór sposobu dodania i rozpoznawanie
 * zestawu ze zdjęcia (pudełko albo zbudowany model).
 *
 *   BoxScan.chooser({ onResult({ setNumber, candidates, source, manual }) })
 *
 * Zdjęcie idzie do Workera /api/recognize-set (Brickognize), tylko z tokenem
 * zalogowanego użytkownika. Wynik: lista podpowiedzi, stuknięcie wybiera zestaw.
 * (Skaner kodów kreskowych został usunięty w grudniu 2026.)
 */
(function () {
    'use strict';

    const tr = (key, fallback, vars) => {
        if (window.I18N && typeof window.I18N.t === 'function') {
            const v = window.I18N.t(key, vars);
            if (v && v !== key) return v;
        }
        return fallback;
    };

    /** Token zalogowanego użytkownika (Supabase) albo null. */
    async function accessToken() {
        try {
            const sb = window.getSupabase && window.getSupabase();
            if (!sb) return null;
            const { data } = await sb.auth.getSession();
            return (data && data.session && data.session.access_token) || null;
        } catch (e) {
            return null;
        }
    }

    // ---------- Okienko rozpoznawania ----------
    let overlay = null;

    function close() {
        if (overlay) {
            overlay.remove();
            overlay = null;
        }
        document.removeEventListener('keydown', onKey);
        document.documentElement.classList.remove('scan-open');
    }

    function setStatus(text, kind) {
        if (!overlay) return;
        const el = overlay.querySelector('[data-scan-status]');
        el.textContent = text;
        el.dataset.kind = kind || '';
    }

    function build(opts) {
        overlay = document.createElement('div');
        overlay.className = 'scan-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.innerHTML =
            '<div class="scan-top">' +
                '<h2 class="scan-title"></h2>' +
                '<button type="button" class="scan-close" data-scan-close aria-label="">&times;</button>' +
            '</div>' +
            '<div class="scan-view"></div>' +
            '<p class="scan-status" data-scan-status aria-live="polite"></p>' +
            '<div class="scan-actions">' +
                '<label class="btn scan-box">' +
                    '<input type="file" accept="image/*" capture="environment" hidden data-scan-box>' +
                    '<span data-scan-box-label></span>' +
                '</label>' +
                '<button type="button" class="btn btn-secondary" data-scan-manual></button>' +
            '</div>';

        overlay.querySelector('.scan-title').textContent = tr('scan.title', 'Zeskanuj zestaw');
        overlay.querySelector('[data-scan-close]').setAttribute('aria-label', tr('common.close', 'Zamknij'));
        overlay.querySelector('[data-scan-manual]').textContent = tr('scan.manual', '⌨️ Wpisz numer ręcznie');
        overlay.querySelector('[data-scan-box-label]').textContent = tr('scan.boxPhoto', '📦 Zrób inne zdjęcie');
        overlay.querySelector('[data-scan-box]').addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            e.target.value = '';
            if (file) {
                resetView();
                await recognizeBox(file, opts);
            }
        });

        overlay.querySelector('[data-scan-close]').addEventListener('click', close);
        overlay.querySelector('[data-scan-manual]').addEventListener('click', () => {
            close();
            opts.onResult({ setNumber: null, manual: true });
        });
        document.addEventListener('keydown', onKey);

        document.body.appendChild(overlay);
        document.documentElement.classList.add('scan-open');
    }

    function resetView() {
        if (!overlay) return;
        const view = overlay.querySelector('.scan-view');
        view.innerHTML = '';
        view.classList.remove('scan-picks');
    }

    // ---------- Zdjęcie pudełka -> zestaw (Brickognize przez Worker /api/recognize-set) ----------
    /** Zmniejsz zdjęcie (dłuższy bok max 1280 px) do JPEG, żeby wysyłka była szybka. */
    async function shrinkImage(file) {
        try {
            const bmp = await createImageBitmap(file);
            const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(bmp.width * scale);
            canvas.height = Math.round(bmp.height * scale);
            canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
            const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
            if (blob) return blob;
        } catch (e) { /* wyślij oryginał */ }
        return file;
    }

    async function recognizeBox(file, opts) {
        setStatus(tr('scan.recognizing', 'Rozpoznaję zestaw na zdjęciu…'));
        let res;
        let data = null;
        try {
            const img = await shrinkImage(file);
            const token = await accessToken();
            const headers = { 'Content-Type': img.type || 'image/jpeg' };
            // Worker przyjmuje zdjęcia tylko od zalogowanych (sprawdza token w Supabase)
            if (token) headers.Authorization = 'Bearer ' + token;
            res = await fetch('/api/recognize-set', { method: 'POST', headers, body: img });
            try { data = await res.json(); } catch (e) { /* brak treści */ }
        } catch (e) {
            res = null;
        }
        if (!overlay) return;
        if (res && res.ok && data && data.candidates && data.candidates.length) {
            showCandidates(data.candidates, opts);
            return;
        }
        if (res && res.status === 401) {
            setStatus(tr('scan.loginNeeded', 'Zaloguj się ponownie, żeby rozpoznawać zestawy ze zdjęcia.'), 'warn');
        } else if (res && res.status === 404) {
            setStatus(tr('scan.boxNotFound', 'Nie rozpoznałem zestawu. Zrób zdjęcie przodu pudełka z bliska albo wpisz numer.'), 'warn');
        } else {
            setStatus(tr('scan.boxUnavailable', 'Rozpoznawanie ze zdjęcia chwilowo nie działa. Wpisz numer ręcznie.'), 'warn');
        }
    }

    /** Lista podpowiedzi z Brickognize: stuknięcie wybiera zestaw. */
    function showCandidates(list, opts) {
        const view = overlay.querySelector('.scan-view');
        view.innerHTML = '';
        view.classList.add('scan-picks');
        const head = document.createElement('p');
        head.className = 'scan-picks-head';
        head.textContent = tr('scan.pickSet', 'Który to zestaw?');
        view.appendChild(head);
        list.forEach((c) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'scan-pick';
            if (c.imageUrl) {
                const img = document.createElement('img');
                img.src = c.imageUrl;
                img.alt = '';
                img.loading = 'lazy';
                btn.appendChild(img);
            }
            const txt = document.createElement('span');
            txt.className = 'scan-pick-text';
            const num = document.createElement('strong');
            num.textContent = c.setNumber;
            const name = document.createElement('span');
            name.textContent = c.name || '';
            txt.appendChild(num);
            txt.appendChild(name);
            btn.appendChild(txt);
            if (typeof c.score === 'number') {
                const sc = document.createElement('span');
                sc.className = 'scan-pick-score';
                sc.textContent = Math.round(c.score * 100) + '%';
                btn.appendChild(sc);
            }
            btn.addEventListener('click', () => {
                close();
                opts.onResult({ setNumber: c.setNumber, candidates: list.map((x) => x.setNumber), source: 'photo' });
            });
            view.appendChild(btn);
        });
        setStatus(tr('scan.pickHint', 'Nie ma go na liście? Wpisz numer ręcznie.'));
    }

    function onKey(e) {
        if (e.key === 'Escape' && overlay) close();
    }

    /** Pokaż okno i od razu rozpoznawaj wybrane zdjęcie. */
    function openWithBoxPhoto(file, opts) {
        if (overlay) close();
        build(opts || {});
        recognizeBox(file, opts || {});
    }

    // ---------- „+ Dodaj zestaw”: wybór sposobu ----------
    let sheet = null;

    function closeChooser() {
        if (sheet) { sheet.remove(); sheet = null; }
        document.removeEventListener('keydown', onChooserKey);
    }

    function onChooserKey(e) {
        if (e.key === 'Escape') closeChooser();
    }

    function chooser(opts) {
        closeChooser();
        sheet = document.createElement('div');
        sheet.className = 'add-choice-overlay';
        sheet.setAttribute('role', 'dialog');
        sheet.setAttribute('aria-modal', 'true');
        sheet.innerHTML =
            '<div class="add-choice">' +
                '<div class="add-choice-head"><h2></h2>' +
                    '<button type="button" class="add-choice-close" data-choice-close>&times;</button></div>' +
                '<button type="button" class="add-choice-opt" data-choice="manual"><span class="add-choice-ico">⌨️</span>' +
                    '<span class="add-choice-txt"><strong></strong><small></small></span></button>' +
                '<label class="add-choice-opt" data-choice="box"><span class="add-choice-ico">📦</span>' +
                    '<span class="add-choice-txt"><strong></strong><small></small></span>' +
                    '<input type="file" accept="image/*" capture="environment" hidden data-choice-file></label>' +
            '</div>';
        const fill = (key, title, sub) => {
            const el = sheet.querySelector('[data-choice="' + key + '"]');
            el.querySelector('strong').textContent = title;
            el.querySelector('small').textContent = sub;
        };
        sheet.querySelector('h2').textContent = tr('form.addSetTitle', 'Dodaj zestaw');
        sheet.querySelector('[data-choice-close]').setAttribute('aria-label', tr('common.close', 'Zamknij'));
        fill('manual', tr('add.manual', 'Wpisz ręcznie'), tr('add.manualSub', 'Numer zestawu albo nazwa'));
        fill('box', tr('add.box', 'Zeskanuj zestaw lub pudełko'), tr('add.boxSub', 'Zdjęcie zestawu lub przodu pudełka, rozpoznamy go'));

        sheet.addEventListener('click', (e) => { if (e.target === sheet) closeChooser(); });
        sheet.querySelector('[data-choice-close]').addEventListener('click', closeChooser);
        sheet.querySelector('[data-choice="manual"]').addEventListener('click', () => {
            closeChooser();
            opts.onResult({ setNumber: null, manual: true });
        });
        sheet.querySelector('[data-choice-file]').addEventListener('change', (e) => {
            const file = e.target.files && e.target.files[0];
            closeChooser();
            if (file) openWithBoxPhoto(file, opts);
        });
        document.addEventListener('keydown', onChooserKey);
        document.body.appendChild(sheet);
    }

    /** Czy „+ Dodaj zestaw” ma pokazywać wybór ze zdjęciem: w aplikacji na telefon albo z ?skaner w adresie (do testów). */
    function enabled() {
        const forced = /[?&]skaner\b/.test(location.search);
        if (forced) {
            try { sessionStorage.setItem('scanForced', '1'); } catch (e) { /* brak */ }
        }
        let wasForced = false;
        try { wasForced = sessionStorage.getItem('scanForced') === '1'; } catch (e) { /* brak */ }
        return forced || wasForced || !!(window.PWA && window.PWA.isApp());
    }

    window.BoxScan = { chooser, close, enabled, openWithBoxPhoto };
})();
