/**
 * Cloudflare Worker: LEGO Collection Manager
 *
 * - Pliki strony (HTML/CSS/JS/obrazki) serwuje Cloudflare jako static assets,
 *   zanim ten kod w ogóle się uruchomi. fetch() obsługuje tylko adresy,
 *   dla których nie ma pliku.
 * - /api/rates      — kursy walut (USD -> PLN, EUR) z EBC (frankfurter), zapas: NBP.
 * - /api/bricklink/* — dane figurek z katalogu BrickLink (numery sw0196 itp.), patrz bricklink.js.
 * - /api/recognize-set — zdjęcie pudełka -> możliwe zestawy (Brickognize), patrz recognize.js.
 *   Tylko dla zalogowanych: token Supabase sprawdzamy w /auth/v1/user.
 * - /api/recognize-fig — zdjęcie figurki -> możliwe figurki (numer BrickLink), też tylko dla zalogowanych.
 * - scheduled() raz dziennie wysyła drobne zapytanie do Supabase, żeby darmowy
 *   projekt nie został wstrzymany po 7 dniach bez ruchu.
 */

import { handleBrickLink } from './bricklink.js';
import { handleRecognizeSet, handleRecognizeFig } from './recognize.js';

const SUPABASE_URL = 'https://oscjielqlfgdhfugspzm.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_TiUIqq3kZtcdRg2Kr65b5A_-kjFFkqA';

const SUPPORTED_CURRENCIES = ['USD', 'PLN', 'EUR'];
const RATES_TTL = 6 * 60 * 60;       // 6 h

function json(data, status = 200, maxAge = 0) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store'
        }
    });
}

/** Czy zapytanie ma ważny token zalogowanego użytkownika Supabase. */
async function isSignedIn(request) {
    const auth = request.headers.get('Authorization') || '';
    const m = auth.match(/^Bearer\s+([A-Za-z0-9._-]{20,4096})$/);
    if (!m) return false;
    try {
        const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${m[1]}` }
        });
        return res.ok;
    } catch (e) {
        return false;
    }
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

        if (url.pathname.startsWith('/api/bricklink/')) {
            if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
            return cached(request, ctx, 7 * 24 * 3600, () => handleBrickLink(url, json));
        }

        if (url.pathname === '/api/recognize-set' || url.pathname === '/api/recognize-fig') {
            if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
            if (!(await isSignedIn(request))) return json({ error: 'unauthorized' }, 401);
            return url.pathname === '/api/recognize-fig'
                ? handleRecognizeFig(request, json)
                : handleRecognizeSet(request, json);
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
