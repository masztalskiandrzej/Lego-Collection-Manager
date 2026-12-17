/**
 * Cloudflare Worker: LEGO Collection Manager
 *
 * - Pliki strony (HTML/CSS/JS/obrazki) serwuje Cloudflare jako static assets,
 *   zanim ten kod w ogóle się uruchomi. fetch() obsługuje tylko adresy,
 *   dla których nie ma pliku.
 * - /api/rates      — kursy walut (USD -> PLN, EUR) z EBC (frankfurter), zapas: NBP.
 * - /api/set-value  — wycena zestawu z oficjalnego badge'a BrickEconomy (USD),
 *                     opcjonalnie przeliczona na ?currency=PLN|EUR|USD.
 *   Przeglądarka nie może sama czytać badge'a (brak CORS), więc robi to Worker.
 * - scheduled() raz dziennie wysyła drobne zapytanie do Supabase, żeby darmowy
 *   projekt nie został wstrzymany po 7 dniach bez ruchu.
 */

const SUPABASE_URL = 'https://oscjielqlfgdhfugspzm.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_TiUIqq3kZtcdRg2Kr65b5A_-kjFFkqA';

const SUPPORTED_CURRENCIES = ['USD', 'PLN', 'EUR'];
const RATES_TTL = 6 * 60 * 60;       // 6 h
const VALUE_TTL = 12 * 60 * 60;      // 12 h (BrickEconomy odświeża wyceny raz dziennie)

function json(data, status = 200, maxAge = 0) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store'
        }
    });
}

/** Odpowiedź z cache Cloudflare albo świeżo wyliczona i zapisana. */
async function cached(request, ctx, ttl, compute) {
    const cache = caches.default;
    const key = new Request(new URL(request.url).toString(), { method: 'GET' });
    const hit = await cache.match(key);
    if (hit) return hit;
    const res = await compute();
    if (res.status === 200) {
        const copy = new Response(res.clone().body, res);
        copy.headers.set('Cache-Control', `public, max-age=${ttl}`);
        ctx.waitUntil(cache.put(key, copy));
    }
    return res;
}

/** Kursy względem USD: { USD: 1, PLN: 3.6, EUR: 0.86 } */
async function fetchRates() {
    try {
        const r = await fetch('https://api.frankfurter.dev/v1/latest?base=USD&symbols=PLN,EUR', {
            headers: { Accept: 'application/json' }
        });
        if (r.ok) {
            const d = await r.json();
            if (d && d.rates && d.rates.PLN && d.rates.EUR) {
                return { base: 'USD', date: d.date, source: 'ECB', rates: { USD: 1, PLN: d.rates.PLN, EUR: d.rates.EUR } };
            }
        }
    } catch (e) { /* spróbuj NBP */ }

    // Zapas: NBP (tabela A, kursy średnie w PLN)
    const r = await fetch('https://api.nbp.pl/api/exchangerates/tables/a/?format=json', {
        headers: { Accept: 'application/json' }
    });
    if (!r.ok) throw new Error('rates unavailable');
    const d = await r.json();
    const table = d && d[0];
    const mid = (code) => {
        const x = table && table.rates.find((it) => it.code === code);
        return x ? x.mid : null;
    };
    const usdPln = mid('USD');
    const eurPln = mid('EUR');
    if (!usdPln || !eurPln) throw new Error('rates unavailable');
    return { base: 'USD', date: table.effectiveDate, source: 'NBP', rates: { USD: 1, PLN: usdPln, EUR: usdPln / eurPln } };
}

/**
 * Badge BrickEconomy ma w <title> np.:
 *  "LEGO 10179 ..., new and sealed value $3,029, +506% since retail, on BrickEconomy"
 *  "LEGO 75192 ..., retail price $849.99, on BrickEconomy"
 * Dla nieznanego numeru badge jest ogólny (bez kwoty).
 */
function parseBadge(svg) {
    const titleMatch = svg.match(/<title[^>]*>([^<]*)<\/title>/i);
    const title = titleMatch ? titleMatch[1].replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").trim() : '';
    const source = title || svg.replace(/<[^>]+>/g, ' ');
    const m = source.match(/\$\s?([\d,]+(?:\.\d+)?)/);
    if (!m) return null;
    const usd = parseFloat(m[1].replace(/,/g, ''));
    if (!isFinite(usd) || usd <= 0) return null;
    const kind = /retail price/i.test(source) && !/value/i.test(source) ? 'retail' : 'value';
    const nameMatch = title.match(/^LEGO\s+(.+?),\s/);
    return { usd, kind, name: nameMatch ? nameMatch[1] : null };
}

async function handleSetValue(url, ctx, request) {
    let number = (url.searchParams.get('number') || '').trim();
    if (!/^[0-9A-Za-z]{1,12}(-\d{1,3})?$/.test(number)) {
        return json({ error: 'invalid number' }, 400);
    }
    if (!/-\d+$/.test(number)) number += '-1';
    const currency = (url.searchParams.get('currency') || 'USD').toUpperCase();
    if (!SUPPORTED_CURRENCIES.includes(currency)) {
        return json({ error: 'unsupported currency' }, 400);
    }

    return cached(request, ctx, VALUE_TTL, async () => {
        const r = await fetch(`https://www.brickeconomy.com/badge/set/${encodeURIComponent(number)}.svg`, {
            headers: { Accept: 'image/svg+xml,*/*', 'User-Agent': 'LegoCollectionManager/1.0 (+value badge)' }
        });
        if (!r.ok) return json({ number, found: false, error: `BrickEconomy HTTP ${r.status}` }, 502);
        const parsed = parseBadge(await r.text());
        if (!parsed) return json({ number, found: false }, 200, VALUE_TTL);

        let rate = 1;
        let ratesDate = null;
        if (currency !== 'USD') {
            const rates = await fetchRates();
            rate = rates.rates[currency];
            ratesDate = rates.date;
        }
        return json({
            number,
            found: true,
            kind: parsed.kind,         // 'value' (wycena rynkowa) albo 'retail' (cena katalogowa)
            name: parsed.name,
            usd: parsed.usd,
            currency,
            value: Math.round(parsed.usd * rate * 100) / 100,
            rate,
            ratesDate
        }, 200, VALUE_TTL);
    });
}

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);

        if (url.pathname === '/api/rates') {
            return cached(request, ctx, RATES_TTL, async () => {
                try {
                    return json(await fetchRates(), 200, RATES_TTL);
                } catch (e) {
                    return json({ error: 'rates unavailable' }, 502);
                }
            });
        }

        if (url.pathname === '/api/set-value') {
            try {
                return await handleSetValue(url, ctx, request);
            } catch (e) {
                return json({ error: 'value lookup failed' }, 502);
            }
        }

        return env.ASSETS.fetch(request);
    },

    async scheduled(controller, env, ctx) {
        ctx.waitUntil(
            fetch(`${SUPABASE_URL}/rest/v1/items?select=id&limit=1`, {
                headers: { apikey: SUPABASE_PUBLISHABLE_KEY }
            }).then((res) => {
                console.log(`Supabase keep-alive: HTTP ${res.status}`);
            })
        );
    }
};
