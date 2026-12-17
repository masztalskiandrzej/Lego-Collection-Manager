/**
 * Currency — waluta zależna od języka interfejsu.
 *
 *   PL -> PLN (zł), EN -> USD ($)
 *
 * Każdy przedmiot zapisuje kwoty (cena, wartość rynkowa) w walucie, w której
 * je wpisano (pole item.currency, trafia do kolumny extra). Przedmioty bez
 * tego pola to stare wpisy w USD. Przy wyświetlaniu kwoty są przeliczane na
 * walutę bieżącego języka po kursie z /api/rates (EBC, zapas NBP).
 *
 * Użycie:
 *   Currency.code()                       -> 'PLN' | 'USD'
 *   Currency.symbol()                     -> 'zł' | '$'
 *   Currency.format(123.4)                -> '123,40 zł' | '$123.40'
 *   Currency.format(123.4, { decimals: 0 })
 *   Currency.amount(item, 'pricePaid')    -> kwota w bieżącej walucie (liczba)
 *   Currency.convert(10, 'USD', 'PLN')
 *   await Currency.ready()                -> czeka na kursy (jeśli potrzebne)
 *   await Currency.fetchSetValue('75192') -> { value, currency, kind, usd } | null
 */
(function () {
    const LANG_CURRENCY = { pl: 'PLN', en: 'USD' };
    const LOCALES = { PLN: 'pl-PL', USD: 'en-US', EUR: 'de-DE' };
    const SYMBOLS = { PLN: 'zł', USD: '$', EUR: '€' };
    const LEGACY_CURRENCY = 'USD';
    const RATES_KEY = 'fxRates';
    const RATES_MAX_AGE = 12 * 60 * 60 * 1000;

    // Kursy względem USD. Wartości zapasowe na wypadek braku sieci.
    let rates = { USD: 1, PLN: 4.17, EUR: 0.93 };
    let ratesLoaded = false;
    let ratesPromise = null;

    try {
        const saved = JSON.parse(localStorage.getItem(RATES_KEY) || 'null');
        if (saved && saved.rates && saved.rates.PLN) {
            rates = saved.rates;
            ratesLoaded = Date.now() - (saved.savedAt || 0) < RATES_MAX_AGE;
        }
    } catch (e) { /* brak localStorage */ }

    function lang() {
        return (window.I18N && window.I18N.lang) || 'pl';
    }

    function code() {
        return LANG_CURRENCY[lang()] || 'USD';
    }

    function symbol(c) {
        return SYMBOLS[c || code()] || (c || code());
    }

    async function fetchJson(url) {
        const r = await fetch(url, { headers: { Accept: 'application/json' } });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
    }

    function loadRates() {
        if (ratesLoaded) return Promise.resolve(rates);
        if (ratesPromise) return ratesPromise;
        ratesPromise = (async function () {
            let data = null;
            try {
                data = await fetchJson('/api/rates');
            } catch (e) {
                // Lokalny serwer bez Workera: zapytaj EBC bezpośrednio (CORS dozwolony)
                try {
                    const d = await fetchJson('https://api.frankfurter.dev/v1/latest?base=USD&symbols=PLN,EUR');
                    data = { rates: { USD: 1, PLN: d.rates.PLN, EUR: d.rates.EUR }, date: d.date };
                } catch (e2) { /* zostają kursy zapasowe */ }
            }
            if (data && data.rates && data.rates.PLN) {
                rates = data.rates;
                ratesLoaded = true;
                try {
                    localStorage.setItem(RATES_KEY, JSON.stringify({ rates: rates, date: data.date, savedAt: Date.now() }));
                } catch (e) {}
                document.dispatchEvent(new CustomEvent('currencyrates'));
            }
            ratesPromise = null;
            return rates;
        })();
        return ratesPromise;
    }

    function convert(value, from, to) {
        const v = parseFloat(value);
        if (!isFinite(v)) return 0;
        from = from || LEGACY_CURRENCY;
        to = to || code();
        if (from === to) return v;
        const rf = rates[from];
        const rt = rates[to];
        if (!rf || !rt) return v;
        return Math.round((v / rf) * rt * 100) / 100;
    }

    /** Waluta zapisana przy przedmiocie (stare wpisy: USD). */
    function itemCurrency(item) {
        return (item && item.currency) || LEGACY_CURRENCY;
    }

    /** Kwota z przedmiotu (pricePaid / marketValue) w walucie bieżącego języka. */
    function amount(item, field) {
        const v = parseFloat(item && item[field]);
        if (!isFinite(v) || v === 0) return 0;
        return convert(v, itemCurrency(item), code());
    }

    function format(value, opts) {
        opts = opts || {};
        const c = opts.currency || code();
        const decimals = opts.decimals !== undefined ? opts.decimals : 2;
        const v = parseFloat(value) || 0;
        try {
            return new Intl.NumberFormat(LOCALES[c] || undefined, {
                style: 'currency',
                currency: c,
                minimumFractionDigits: decimals,
                maximumFractionDigits: decimals
            }).format(v);
        } catch (e) {
            return symbol(c) + v.toFixed(decimals);
        }
    }

    /** Czy przeliczanie jest potrzebne dla tych przedmiotów. */
    function needsRates(items) {
        const c = code();
        return (items || []).some(function (it) { return itemCurrency(it) !== c; });
    }

    async function ready(items) {
        if (!items || needsRates(items)) await loadRates();
        return rates;
    }

    /**
     * Wycena zestawu z BrickEconomy (przez Workera) w bieżącej walucie.
     * Zwraca null, gdy BrickEconomy nie zna numeru albo usługa jest niedostępna.
     */
    async function fetchSetValue(number, currency) {
        const c = currency || code();
        const n = String(number || '').trim();
        if (!n) return null;
        const data = await fetchJson('/api/set-value?number=' + encodeURIComponent(n) + '&currency=' + encodeURIComponent(c));
        if (!data || !data.found || !(data.value > 0)) return null;
        return data;
    }

    document.addEventListener('languagechange', function () {
        if (code() !== 'USD') loadRates();
    });

    // Kursy w tle (tanie, z cache)
    loadRates();

    window.Currency = {
        code: code,
        symbol: symbol,
        format: format,
        convert: convert,
        amount: amount,
        itemCurrency: itemCurrency,
        ready: ready,
        loadRates: loadRates,
        fetchSetValue: fetchSetValue
    };
})();
