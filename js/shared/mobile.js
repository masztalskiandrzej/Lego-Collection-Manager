/**
 * Drobne usprawnienia dla telefonów (strony Zestawy i Minifigurki).
 * - Panel „Filtry” jest na wąskim ekranie zwinięty do jednego paska
 *   (wygląd w css/mobile.css); dotknięcie tytułu go rozwija/zwija.
 * - Na pasku widać liczbę aktywnych filtrów, żeby nie zapomnieć,
 *   że lista jest przefiltrowana.
 */
(function () {
    function init() {
        const sidebar = document.querySelector('.sidebar');
        const title = sidebar && sidebar.querySelector('.sidebar-title');
        if (!sidebar || !title) return;

        title.setAttribute('role', 'button');
        title.setAttribute('tabindex', '0');
        title.setAttribute('aria-expanded', 'false');

        function toggle() {
            const open = sidebar.classList.toggle('is-open');
            title.setAttribute('aria-expanded', open ? 'true' : 'false');
        }
        title.addEventListener('click', toggle);
        title.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggle();
            }
        });

        // Licznik aktywnych filtrów
        const badge = document.createElement('span');
        badge.className = 'filters-count';
        badge.hidden = true;
        title.appendChild(badge);

        function countActive() {
            let n = 0;
            sidebar.querySelectorAll('select').forEach(function (s) {
                if (s.value && s.value !== 'all') n++;
            });
            sidebar.querySelectorAll('input').forEach(function (i) {
                if (i.value) n++;
            });
            badge.textContent = String(n);
            badge.hidden = n === 0;
        }
        sidebar.addEventListener('change', countActive);
        sidebar.addEventListener('input', countActive);
        const clear = document.getElementById('clearFiltersBtn');
        if (clear) clear.addEventListener('click', function () { setTimeout(countActive, 0); });
        countActive();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
