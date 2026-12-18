/**
 * Zdjęcie pudełka / zbudowanego modelu -> możliwe zestawy (Brickognize).
 * Zdjęcie figurki -> możliwe figurki z numerem BrickLink, np. sw0196 (POST /api/recognize-fig).
 *
 * Brickognize (https://brickognize.com) rozpoznaje zestawy ze zdjęć. Darmowe
 * adresy bez klucza są u nich oznaczone jako „legacy”, więc mogą kiedyś zniknąć;
 * wtedy endpoint zwraca 502, a aplikacja prosi o wpisanie numeru.
 *
 * POST /api/recognize-set   (treść: obraz JPEG/PNG/WebP, max 6 MB)
 *   200 -> { candidates: [{ setNumber, name, imageUrl, score }] }  (najlepszy pierwszy)
 *   404 -> { error: 'not_found' }
 *   413 -> { error: 'too_big' }, 415 -> { error: 'bad_type' }, 502 -> { error: 'unavailable' }
 * POST /api/recognize-fig   (to samo, figurki)
 *   200 -> { candidates: [{ figureNumber, name, imageUrl, score }] }
 */

const BRICKOGNIZE_SETS = 'https://api.brickognize.com/predict/sets/';
const BRICKOGNIZE_FIGS = 'https://api.brickognize.com/predict/figs/';
const MAX_BYTES = 6 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Lista kandydatów z odpowiedzi Brickognize (odporna na drobne zmiany pól). */
export function candidatesFromBrickognize(data) {
    const items = (data && (data.items || data.results)) || [];
    const out = [];
    const seen = new Set();
    for (const it of items) {
        if (it && it.type && it.type !== 'set') continue;
        const raw = String((it && (it.id || it.set_num || it.number)) || '').trim();
        const m = raw.match(/^([0-9a-z]{2,12})(?:-(\d{1,2}))?$/i);
        if (!m) continue;
        const setNumber = m[1];
        if (seen.has(setNumber)) continue;
        seen.add(setNumber);
        out.push({
            setNumber,
            name: it.name ? String(it.name) : '',
            imageUrl: typeof it.img_url === 'string' && /^https:\/\//.test(it.img_url) ? it.img_url : null,
            score: typeof it.score === 'number' ? Math.round(it.score * 100) / 100 : null
        });
        if (out.length >= 5) break;
    }
    return out;
}

/** Figurki z odpowiedzi Brickognize: id to numer BrickLink (np. sw0196, col123, hp001a). */
export function figCandidatesFromBrickognize(data) {
    const items = (data && (data.items || data.results)) || [];
    const out = [];
    const seen = new Set();
    for (const it of items) {
        if (it && it.type && it.type !== 'fig' && it.type !== 'minifig') continue;
        let raw = String((it && (it.id || it.number)) || '').trim().toLowerCase();
        // Numer BrickLink (sw0196) albo Rebrickable (fig-001234); końcówka wersji -1 niepotrzebna.
        if (!/^fig-\d{6}$/.test(raw)) raw = raw.replace(/-\d{1,2}$/, '');
        if (!/^(?:[a-z]{1,8}\d{1,5}[a-z]?|fig-\d{6})$/.test(raw)) continue;
        if (seen.has(raw)) continue;
        seen.add(raw);
        out.push({
            figureNumber: raw,
            name: it.name ? String(it.name) : '',
            imageUrl: typeof it.img_url === 'string' && /^https:\/\//.test(it.img_url) ? it.img_url : null,
            score: typeof it.score === 'number' ? Math.round(it.score * 100) / 100 : null
        });
        if (out.length >= 5) break;
    }
    return out;
}

export function handleRecognizeSet(request, json) {
    return recognize(request, json, BRICKOGNIZE_SETS, candidatesFromBrickognize, 'recognize-set', 'box');
}

export function handleRecognizeFig(request, json) {
    return recognize(request, json, BRICKOGNIZE_FIGS, figCandidatesFromBrickognize, 'recognize-fig', 'fig');
}

async function recognize(request, json, endpoint, pick, label, fileName) {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const type = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    if (!TYPES.includes(type)) return json({ error: 'bad_type' }, 415);

    const body = await request.arrayBuffer();
    if (!body.byteLength) return json({ error: 'bad_type' }, 415);
    if (body.byteLength > MAX_BYTES) return json({ error: 'too_big' }, 413);

    const form = new FormData();
    const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
    form.append('query_image', new Blob([body], { type }), fileName + '.' + ext);

    let res;
    try {
        res = await fetch(endpoint, { method: 'POST', body: form, headers: { Accept: 'application/json' } });
    } catch (e) {
        console.log(label + ': Brickognize nie odpowiada', e && e.message);
        return json({ error: 'unavailable' }, 502);
    }
    if (!res.ok) {
        console.log(`${label}: Brickognize HTTP ${res.status}`);
        return json({ error: 'unavailable' }, 502);
    }

    let data;
    try { data = await res.json(); } catch (e) { return json({ error: 'unavailable' }, 502); }
    const candidates = pick(data);
    if (!candidates.length) return json({ error: 'not_found' }, 404);
    return json({ candidates });
}
