/**
 * Podpowiedzi zestawów po nazwie w formularzu „Dodaj zestaw”.
 *
 * Wpisujesz nazwę (np. „Millennium Falcon”) -> lista pasujących zestawów z numerem,
 * rokiem, liczbą elementów i zdjęciem (Rebrickable przez Edge Function lookup-lego-item,
 * parametr `search`). Wybór wpisuje numer i uzupełnia formularz jak „Uzupełnij dane”.
 * Działa tylko przy dodawaniu (nie przy edycji istniejącego zestawu).
 */
(function () {
    'use strict';

    const MIN_CHARS = 3;
    const DEBOUNCE_MS = 450;

    const tr = (key, fallback, vars) => {
        if (window.I18N && typeof window.I18N.t === 'function') {
            const v = window.I18N.t(key, vars);
            if (v && v !== key) return v;
        }
        return fallback;
    };

    function init(onPick) {
        const input = document.getElementById('itemName');
        if (!input || input.dataset.nameSearch) return;
        input.dataset.nameSearch = '1';
        input.setAttribute('autocomplete', 'off');

        const box = document.createElement('div');
        box.className = 'name-suggest';
        box.setAttribute('role', 'listbox');
        box.hidden = true;
        input.insertAdjacentElement('afterend', box);

        let timer = null;
        let seq = 0;
        let lastQuery = '';
        let picking = false;

        const isEdit = () => {
            const id = document.getElementById('itemId');
            return !!(id && id.value);
        };

        function hide() {
            box.hidden = true;
            box.innerHTML = '';
        }

        function message(text) {
            box.innerHTML = '';
            const p = document.createElement('div');
            p.className = 'name-suggest-msg';
            p.textContent = text;
            box.appendChild(p);
            box.hidden = false;
        }

        function render(results) {
            box.innerHTML = '';
            if (!results.length) {
                message(tr('nameSearch.none', 'Brak zestawów o tej nazwie. Spróbuj po angielsku albo wpisz numer.'));
                return;
            }
            results.slice(0, 20).forEach((r) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'name-suggest-item';
                btn.setAttribute('role', 'option');
                const imgWrap = document.createElement('span');
                imgWrap.className = 'name-suggest-img';
                if (r.imageUrl && /^https:\/\//.test(r.imageUrl)) {
                    const img = document.createElement('img');
                    img.src = r.imageUrl;
                    img.alt = '';
                    img.loading = 'lazy';
                    img.addEventListener('error', () => img.remove());
                    imgWrap.appendChild(img);
                }
                const txt = document.createElement('span');
                txt.className = 'name-suggest-txt';
                const name = document.createElement('strong');
                name.textContent = r.name || r.setNumber;
                const meta = document.createElement('small');
                const parts = [r.setNumber];
                if (r.year) parts.push(String(r.year));
                if (r.pieceCount) parts.push(tr('nameSearch.pieces', '{n} el.', { n: r.pieceCount }));
                meta.textContent = parts.join(' · ');
                txt.appendChild(name);
                txt.appendChild(meta);
                btn.appendChild(imgWrap);
                btn.appendChild(txt);
                // pointerdown przed blur pola, żeby lista nie znikła przed kliknięciem
                btn.addEventListener('pointerdown', () => { picking = true; });
                btn.addEventListener('click', () => {
                    picking = false;
                    hide();
                    lastQuery = '';
                    onPick(r);
                });
                box.appendChild(btn);
            });
            box.hidden = false;
        }

        async function search(q) {
            const my = ++seq;
            message(tr('nameSearch.loading', 'Szukam zestawów…'));
            try {
                const fns = window.getBackendFunctions && window.getBackendFunctions();
                if (!fns) throw new Error('offline');
                const res = await fns.httpsCallable('lookupLegoItem')({ search: q, itemType: 'set' });
                if (my !== seq) return;
                const data = res && res.data;
                if (!data || !Array.isArray(data.results)) {
                    message(tr('nameSearch.error', 'Nie udało się wyszukać. Wpisz numer zestawu.'));
                    return;
                }
                render(data.results);
            } catch (e) {
                if (my === seq) message(tr('nameSearch.error', 'Nie udało się wyszukać. Wpisz numer zestawu.'));
            }
        }

        input.addEventListener('input', () => {
            clearTimeout(timer);
            if (isEdit()) { hide(); return; }
            const q = input.value.trim();
            if (q.length < MIN_CHARS || /^\d+(-\d+)?$/.test(q)) { seq++; hide(); return; }
            if (q === lastQuery) return;
            timer = setTimeout(() => { lastQuery = q; search(q); }, DEBOUNCE_MS);
        });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !box.hidden) { e.stopPropagation(); hide(); }
        });
        input.addEventListener('blur', () => {
            setTimeout(() => { if (!picking) hide(); picking = false; }, 200);
        });

        // Nowe otwarcie formularza czyści podpowiedzi
        window.SetNameSearch.reset = () => { clearTimeout(timer); seq++; lastQuery = ''; hide(); };
    }

    window.SetNameSearch = { init, reset() {} };
})();
