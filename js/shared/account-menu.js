/**
 * Menu konta (przycisk z ludzikiem #userBtn) na stronach Zestawy i Minifigurki.
 *
 * Zamiast osobnego zielonego przycisku eksportu wszystkie opcje kolekcji są
 * tutaj: podsumowanie, karta kolekcji, eksport CSV/JSON, import, publiczny
 * link, kod QR, a na dole „Wyloguj”.
 *
 * Pozycje z data-account-click="<id>" klikają istniejące przyciski z okna
 * „Eksport i udostępnianie” (ich obsługa jest w sets.html / minifigs.html),
 * więc logika eksportu/importu jest w jednym miejscu.
 *
 * Menu jest poza nagłówkiem (na telefonie nagłówek ma overflow:hidden),
 * ma position:fixed i jest ustawiane pod przyciskiem przy otwarciu.
 */
(function () {
    'use strict';

    function init() {
        const btn = document.getElementById('userBtn');
        const menu = document.getElementById('accountMenu');
        if (!btn || !menu) return;

        let open = false;

        function place() {
            const r = btn.getBoundingClientRect();
            const vw = document.documentElement.clientWidth;
            const margin = 8;
            const width = Math.min(menu.offsetWidth || 260, vw - margin * 2);
            // prawa krawędź menu pod prawą krawędzią przycisku, ale w kadrze
            let right = Math.max(margin, vw - r.right);
            if (vw - right - width < margin) right = vw - width - margin;
            menu.style.top = Math.round(r.bottom + 6) + 'px';
            menu.style.right = Math.round(right) + 'px';
            menu.style.maxHeight = Math.max(160, window.innerHeight - r.bottom - 16) + 'px';
        }

        function fillEmail() {
            const box = document.getElementById('accountMenuEmail');
            if (!box) return;
            const email = (window.Auth && typeof window.Auth.getUserEmail === 'function')
                ? (window.Auth.getUserEmail() || '') : '';
            box.textContent = email;
            box.hidden = !email;
        }

        function setOpen(v) {
            open = v;
            if (v) {
                fillEmail();
                place();
            }
            menu.classList.toggle('active', v);
            menu.setAttribute('aria-hidden', v ? 'false' : 'true');
            btn.setAttribute('aria-expanded', v ? 'true' : 'false');
        }

        btn.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(!open);
        });

        // Klik poza menu zamyka je
        document.addEventListener('click', function (e) {
            if (open && !menu.contains(e.target) && !btn.contains(e.target)) setOpen(false);
        });
        document.addEventListener('keydown', function (e) {
            if (open && e.key === 'Escape') {
                setOpen(false);
                btn.focus();
            }
        });
        window.addEventListener('resize', function () { if (open) place(); });
        window.addEventListener('scroll', function () { if (open) place(); }, { passive: true });

        menu.addEventListener('click', async function (e) {
            const item = e.target.closest('.account-menu-item');
            if (!item) return;
            setOpen(false);

            const target = item.getAttribute('data-account-click');
            if (target) {
                const el = document.getElementById(target);
                if (el) el.click();
                return;
            }

            const action = item.getAttribute('data-account-action');
            if (action === 'summary') {
                if (typeof window.showExportDialog === 'function') window.showExportDialog();
            } else if (action === 'logout') {
                const ok = await window.Dialogs.confirm(t('msg.logoutConfirm'), { danger: true });
                if (!ok) return;
                try {
                    await window.Auth.logout();
                    window.location.href = 'login.html';
                } catch (error) {
                    window.Dialogs.alert(t('msg.logoutError') + (error && error.message ? error.message : ''));
                }
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
