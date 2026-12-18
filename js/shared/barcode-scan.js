/**
 * Skaner kodu kreskowego z pudełka zestawu (tylko w aplikacji na telefon).
 *
 *   BarcodeScan.open({ onResult({ code, setNumber, candidates, title }) })
 *
 * 1. Aparat (tylny) w okienku na cały ekran; czytamy EAN-13 / UPC-A / EAN-8 / UPC-E i QR.
 *    - Android / Chrome: wbudowany BarcodeDetector.
 *    - iPhone / Safari (brak BarcodeDetector): biblioteka zxing-wasm z naszego serwera
 *      (js/vendor/barcode/), ładowana dopiero przy pierwszym skanowaniu.
 *    - Bez dostępu do aparatu: „Zrób zdjęcie kodu” (zwykłe okno aparatu/galerii).
 * 2. Kod -> numer zestawu:
 *    - kody zapamiętane na tym telefonie (po wcześniejszym ręcznym wpisaniu numeru),
 *    - Worker /api/barcode (baza UPCitemdb),
 *    - zapas: ta sama baza prosto z telefonu (gdy Worker dostał limit).
 * 3. onResult dostaje numer (albo setNumber: null, gdy kodu nie ma w bazie).
 */
(function () {
    'use strict';

    const VENDOR = '/js/vendor/barcode/';
    const FORMATS = ['ean_13', 'upc_a', 'ean_8', 'upc_e', 'qr_code'];
    const MEMORY_KEY = 'scannedBarcodes';

    const tr = (key, fallback, vars) => {
        if (window.I18N && typeof window.I18N.t === 'function') {
            const v = window.I18N.t(key, vars);
            if (v && v !== key) return v;
        }
        return fallback;
    };

    // ---------- Pamięć kodów na tym urządzeniu ----------
    function memory() {
        try { return JSON.parse(localStorage.getItem(MEMORY_KEY) || '{}') || {}; } catch (e) { return {}; }
    }
    /**
     * Zapamiętaj kod -> numer: na tym telefonie i we wspólnej liście kodów
     * (tabela public.barcodes w Supabase; jeśli jej nie ma, zostaje tylko telefon).
     */
    function remember(code, setNumber, source) {
        if (!code || !setNumber) return;
        const num = String(setNumber).trim();
        const m = memory();
        m[code] = num;
        try { localStorage.setItem(MEMORY_KEY, JSON.stringify(m)); } catch (e) { /* brak miejsca */ }
        shareMapping(code, num, source).catch(() => {});
    }

    function db() {
        try { return typeof window.getSupabase === 'function' ? window.getSupabase() : null; } catch (e) { return null; }
    }

    /** Wspólna lista kodów: numer zestawu albo null (brak, brak tabeli, brak logowania). */
    async function lookupShared(code) {
        const client = db();
        if (!client) return null;
        try {
            const { data, error } = await client.from('barcodes').select('set_number').eq('code', code).maybeSingle();
            if (error || !data) return null;
            return data.set_number || null;
        } catch (e) {
            return null;
        }
    }

    async function shareMapping(code, setNumber, source) {
        const client = db();
        if (!client || !/^\d{8,14}$/.test(code)) return;
        const src = source === 'upcitemdb' || source === 'qr' ? source : 'user';
        // Nowy kod: dodaj. Istniejący: poprawi się tylko wiersz dodany przez tę osobę (RLS).
        await client.from('barcodes').upsert(
            { code, set_number: setNumber, source: src, updated_at: new Date().toISOString() },
            { onConflict: 'code' }
        );
    }

    /**
     * Kod z naklejki sklepu (cena / magazyn), a nie producenta: EAN-13 zaczynający się od 2,
     * UPC-A od 2 lub 4, EAN-8 od 2. Takie kody każdy sklep nadaje po swojemu.
     */
    function isStoreCode(code, format) {
        const c = String(code || '');
        if (/^\d{13}$/.test(c)) return c[0] === '2' || (c.slice(0, 2) === '02' || c.slice(0, 2) === '04');
        if (/^\d{12}$/.test(c)) return c[0] === '2' || c[0] === '4';
        if (/^\d{8}$/.test(c) && format === 'ean_8') return c[0] === '2';
        return false;
    }

    // ---------- Dekoder ----------
    let detectorPromise = null;

    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.async = true;
            s.onload = resolve;
            s.onerror = () => reject(new Error('load ' + src));
            document.head.appendChild(s);
        });
    }

    async function nativeDetector() {
        if (!('BarcodeDetector' in window)) return null;
        try {
            const supported = await window.BarcodeDetector.getSupportedFormats();
            if (!supported || !supported.includes('ean_13')) return null;
            return new window.BarcodeDetector({ formats: FORMATS.filter((f) => supported.includes(f)) });
        } catch (e) {
            return null;
        }
    }

    async function zxingDetector() {
        if (!window.BarcodeDetectionAPI) await loadScript(VENDOR + 'barcode-detector.js');
        const api = window.BarcodeDetectionAPI;
        api.prepareZXingModule({
            overrides: {
                locateFile: (path, prefix) => (path.endsWith('.wasm') ? VENDOR + path : prefix + path)
            },
            fireImmediately: true
        });
        return new api.BarcodeDetector({ formats: FORMATS });
    }

    function getDetector() {
        if (!detectorPromise) {
            detectorPromise = (async () => (await nativeDetector()) || zxingDetector())();
            detectorPromise.catch(() => { detectorPromise = null; });
        }
        return detectorPromise;
    }

    // ---------- Kod -> numer zestawu ----------
    /** Numer zestawu wprost z treści kodu QR (np. adres strony produktu z numerem). */
    function setNumberFromQr(text) {
        const s = String(text || '');
        const m = s.match(/(?:product|set|sets|building-instructions|instructions)[^0-9]{0,40}?(\d{4,7})(?:-\d{1,2})?(?!\d)/i) ||
            s.match(/^\s*(\d{4,7})(?:-\d{1,2})?\s*$/);
        return m ? m[1] : null;
    }

    async function lookupViaWorker(code) {
        const res = await fetch('/api/barcode?code=' + encodeURIComponent(code), { headers: { Accept: 'application/json' } });
        let data = null;
        try { data = await res.json(); } catch (e) { /* brak treści */ }
        if (res.ok && data && data.setNumber) return data;
        if (res.status === 404) return { notFound: true, title: data && data.title };
        throw new Error((data && data.error) || ('HTTP ' + res.status));
    }

    /** Zapas: ta sama darmowa baza zapytana prosto z telefonu (osobny limit na adres IP). */
    async function lookupDirect(code) {
        const res = await fetch('https://api.upcitemdb.com/prod/trial/lookup?upc=' + encodeURIComponent(code), {
            headers: { Accept: 'application/json' }
        });
        if (!res.ok) return { notFound: res.status === 404 || res.status === 400 };
        const data = await res.json();
        const items = (data && data.items) || [];
        const nums = [];
        for (const it of items) {
            const fromModel = String(it.model || '').match(/^(?:lego\s*)?(\d{4,7})(?:-\d{1,2})?$/i);
            if (fromModel) nums.push(fromModel[1]);
            const re = /(^|[^\d.,#])(\d{4,7})(-\d{1,2})?(?![\d.,%])/g;
            let m;
            while ((m = re.exec(it.title || ''))) {
                const after = (it.title || '').slice(re.lastIndex, re.lastIndex + 10);
                if (/^\s*(\+|pcs|pc\b|pieces?|elements?|szt)/i.test(after)) continue;
                if (m[2].length === 4 && +m[2] >= 1949 && +m[2] <= 2035) continue;
                nums.push(m[2]);
            }
        }
        if (!nums.length) return { notFound: true, title: items[0] && items[0].title };
        return { code, setNumber: nums[0], candidates: [...new Set(nums)].slice(0, 5), title: items[0] && items[0].title, source: 'upcitemdb' };
    }

    async function lookup(code, format) {
        if (format === 'qr_code') {
            const n = setNumberFromQr(code);
            return n ? { code, setNumber: n, candidates: [n], source: 'qr' } : { code, setNumber: null };
        }
        let digits = code.replace(/\D/g, '');
        // UPC-A czytany jako EAN-13 z zerem z przodu -> ten sam kod co 12 cyfr
        if (digits.length === 13 && digits[0] === '0') digits = digits.slice(1);
        const known = memory()[digits];
        if (known) return { code: digits, setNumber: known, candidates: [known], source: 'memory' };
        const shared = await lookupShared(digits);
        if (shared) return { code: digits, setNumber: shared, candidates: [shared], source: 'shared' };

        let workerError = null;
        try {
            const r = await lookupViaWorker(digits);
            if (r.setNumber) return r;
            if (r.notFound) return { code: digits, setNumber: null, title: r.title };
        } catch (e) {
            workerError = e;
        }
        try {
            const r = await lookupDirect(digits);
            if (r.setNumber) return r;
            return { code: digits, setNumber: null, title: r.title };
        } catch (e) {
            return { code: digits, setNumber: null, error: (workerError || e).message };
        }
    }

    // ---------- Okienko skanera ----------
    let overlay = null;
    let stream = null;
    let running = false;

    function stopCamera() {
        running = false;
        if (stream) {
            stream.getTracks().forEach((t) => t.stop());
            stream = null;
        }
    }

    function close() {
        stopCamera();
        if (overlay) {
            overlay.remove();
            overlay = null;
        }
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
            '<div class="scan-view">' +
                '<video playsinline muted autoplay></video>' +
                '<div class="scan-frame"><span class="scan-line"></span></div>' +
            '</div>' +
            '<p class="scan-status" data-scan-status aria-live="polite"></p>' +
            '<div class="scan-actions">' +
                '<label class="btn scan-box">' +
                    '<input type="file" accept="image/*" capture="environment" hidden data-scan-box>' +
                    '<span data-scan-box-label></span>' +
                '</label>' +
                '<label class="btn btn-secondary scan-photo">' +
                    '<input type="file" accept="image/*" capture="environment" hidden data-scan-file>' +
                    '<span data-scan-photo-label></span>' +
                '</label>' +
                '<button type="button" class="btn btn-secondary" data-scan-manual></button>' +
            '</div>';

        overlay.querySelector('.scan-title').textContent = tr('scan.title', 'Zeskanuj zestaw');
        overlay.querySelector('[data-scan-close]').setAttribute('aria-label', tr('common.close', 'Zamknij'));
        overlay.querySelector('[data-scan-photo-label]').textContent = tr('scan.photo', '📷 Zrób zdjęcie kodu');
        overlay.querySelector('[data-scan-manual]').textContent = tr('scan.manual', '⌨️ Wpisz numer ręcznie');
        overlay.querySelector('[data-scan-box-label]').textContent = tr('scan.boxPhoto', '📦 Rozpoznaj ze zdjęcia pudełka');
        overlay.querySelector('[data-scan-box]').addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            e.target.value = '';
            if (file) await recognizeBox(file, opts);
        });

        overlay.querySelector('[data-scan-close]').addEventListener('click', close);
        overlay.querySelector('[data-scan-manual]').addEventListener('click', () => {
            close();
            opts.onResult({ code: null, setNumber: null, manual: true });
        });
        overlay.querySelector('[data-scan-file]').addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            setStatus(tr('scan.reading', 'Odczytuję kod…'));
            try {
                const detector = await getDetector();
                const bitmap = await createImageBitmap(file);
                const found = (await detector.detect(bitmap)) || [];
                const good = found.find((b) => b.rawValue && !isStoreCode(b.rawValue, b.format));
                if (good) {
                    await handleCode(good, opts);
                } else if (found.length) {
                    setStatus(tr('scan.storeCode', 'To kod z naklejki sklepu, nie z pudełka. Zeskanuj kod nadrukowany na pudełku (zwykle z boku lub na spodzie).'), 'warn');
                } else {
                    setStatus(tr('scan.noCodeInPhoto', 'Nie widać kodu na zdjęciu. Spróbuj z bliższej odległości.'), 'warn');
                }
            } catch (err) {
                setStatus(tr('scan.noCodeInPhoto', 'Nie widać kodu na zdjęciu. Spróbuj z bliższej odległości.'), 'warn');
            }
            e.target.value = '';
        });
        document.addEventListener('keydown', onKey);

        document.body.appendChild(overlay);
        document.documentElement.classList.add('scan-open');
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
        stopCamera();
        setStatus(tr('scan.recognizing', 'Rozpoznaję zestaw na zdjęciu…'));
        let res;
        let data = null;
        try {
            const img = await shrinkImage(file);
            res = await fetch('/api/recognize-set', {
                method: 'POST',
                headers: { 'Content-Type': img.type || 'image/jpeg' },
                body: img
            });
            try { data = await res.json(); } catch (e) { /* brak treści */ }
        } catch (e) {
            res = null;
        }
        if (!overlay) return;
        if (res && res.ok && data && data.candidates && data.candidates.length) {
            showCandidates(data.candidates, opts);
            return;
        }
        if (res && res.status === 404) {
            setStatus(tr('scan.boxNotFound', 'Nie rozpoznałem zestawu. Zrób zdjęcie przodu pudełka z bliska albo zeskanuj kod.'), 'warn');
        } else {
            setStatus(tr('scan.boxUnavailable', 'Rozpoznawanie ze zdjęcia chwilowo nie działa. Zeskanuj kod albo wpisz numer.'), 'warn');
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
                opts.onResult({ code: null, setNumber: c.setNumber, candidates: list.map((x) => x.setNumber), source: 'photo' });
            });
            view.appendChild(btn);
        });
        setStatus(tr('scan.pickHint', 'Nie ma go na liście? Wpisz numer ręcznie.'));
    }

    function onKey(e) {
        if (e.key === 'Escape' && overlay) {
            document.removeEventListener('keydown', onKey);
            close();
        }
    }

    async function handleCode(barcode, opts) {
        stopCamera();
        const raw = String(barcode.rawValue || '').trim();
        if (navigator.vibrate) { try { navigator.vibrate(60); } catch (e) { /* brak */ } }
        overlay && overlay.classList.add('scan-found');
        setStatus(tr('scan.searching', 'Kod {code} — szukam zestawu…', { code: raw }));
        const result = await lookup(raw, barcode.format);
        close();
        opts.onResult(Object.assign({ code: raw, format: barcode.format }, result));
    }

    async function startCamera(opts) {
        const video = overlay.querySelector('video');
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            setStatus(tr('scan.noCamera', 'Ten telefon nie udostępnia aparatu stronie. Zrób zdjęcie kodu albo wpisz numer.'), 'warn');
            return;
        }
        setStatus(tr('scan.starting', 'Uruchamiam aparat…'));
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
            });
        } catch (err) {
            const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
            setStatus(denied
                ? tr('scan.denied', 'Brak zgody na aparat. Zezwól na aparat w ustawieniach albo zrób zdjęcie kodu.')
                : tr('scan.noCamera', 'Ten telefon nie udostępnia aparatu stronie. Zrób zdjęcie kodu albo wpisz numer.'), 'warn');
            return;
        }
        if (!overlay) { stopCamera(); return; }
        video.srcObject = stream;
        try { await video.play(); } catch (e) { /* autoplay i tak ruszy */ }

        let detector;
        try {
            detector = await getDetector();
        } catch (err) {
            setStatus(tr('scan.decoderError', 'Nie udało się uruchomić czytnika kodów. Zrób zdjęcie kodu albo wpisz numer.'), 'warn');
            return;
        }
        if (!overlay) return;
        setStatus(tr('scan.hint', 'Nakieruj aparat na kod kreskowy z boku lub spodu pudełka.'));

        running = true;
        const tick = async () => {
            if (!running || !overlay) return;
            if (video.readyState >= 2 && video.videoWidth) {
                try {
                    const found = await detector.detect(video);
                    const codes = (found || []).filter((b) => b.rawValue && (b.format === 'qr_code' || /^\d{8,14}$/.test(b.rawValue)));
                    const hit = codes.find((b) => !isStoreCode(b.rawValue, b.format));
                    if (!hit && codes.length) {
                        setStatus(tr('scan.storeCode', 'To kod z naklejki sklepu, nie z pudełka. Zeskanuj kod nadrukowany na pudełku (zwykle z boku lub na spodzie).'), 'warn');
                    }
                    if (hit && running) {
                        await handleCode(hit, opts);
                        return;
                    }
                } catch (e) { /* następna klatka */ }
            }
            setTimeout(tick, 200);
        };
        tick();
    }

    /** Zdjęcie pudełka wybrane poza oknem skanera: pokaż okno i od razu rozpoznawaj. */
    function openWithBoxPhoto(file, opts) {
        if (overlay) close();
        build(opts || {});
        overlay.classList.add('scan-box-mode');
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
                '<button type="button" class="add-choice-opt" data-choice="barcode"><span class="add-choice-ico">▥</span>' +
                    '<span class="add-choice-txt"><strong></strong><small></small></span></button>' +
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
        fill('barcode', tr('add.barcode', 'Zeskanuj kod kreskowy'), tr('add.barcodeSub', 'Kod z boku lub spodu pudełka'));

        sheet.addEventListener('click', (e) => { if (e.target === sheet) closeChooser(); });
        sheet.querySelector('[data-choice-close]').addEventListener('click', closeChooser);
        sheet.querySelector('[data-choice="manual"]').addEventListener('click', () => {
            closeChooser();
            opts.onResult({ code: null, setNumber: null, manual: true });
        });
        sheet.querySelector('[data-choice-file]').addEventListener('change', (e) => {
            const file = e.target.files && e.target.files[0];
            closeChooser();
            if (file) openWithBoxPhoto(file, opts);
        });
        sheet.querySelector('[data-choice="barcode"]').addEventListener('click', () => {
            closeChooser();
            open(opts);
        });
        document.addEventListener('keydown', onChooserKey);
        document.body.appendChild(sheet);
    }

    function open(opts) {
        if (overlay) close();
        build(opts || {});
        startCamera(opts || {});
        // Wczytaj dekoder od razu, równolegle z aparatem
        getDetector().catch(() => {});
    }

    /** Czy „+ Dodaj zestaw” ma pokazywać wybór ze skanowaniem: w aplikacji na telefon albo z ?skaner w adresie (do testów). */
    function enabled() {
        const forced = /[?&]skaner\b/.test(location.search);
        if (forced) {
            try { sessionStorage.setItem('scanForced', '1'); } catch (e) { /* brak */ }
        }
        let wasForced = false;
        try { wasForced = sessionStorage.getItem('scanForced') === '1'; } catch (e) { /* brak */ }
        return forced || wasForced || !!(window.PWA && window.PWA.isApp());
    }

    window.BarcodeScan = { open, chooser, close, remember, lookup, enabled, setNumberFromQr, isStoreCode };
})();
