/**
 * Zdjęcie pudełka / zbudowanego modelu -> możliwe zestawy (Brickognize).
 *
 * Brickognize (https://brickognize.com) rozpoznaje zestawy ze zdjęć. Darmowe
 * adresy bez klucza są u nich oznaczone jako „legacy”, więc mogą kiedyś zniknąć;
 * wtedy endpoint zwraca 502, a aplikacja prosi o wpisanie numeru.
 *
 * POST /api/recognize-set   (treść: obraz JPEG/PNG/WebP, max 6 MB)
 *   200 -> { candidates: [{ setNumber, name, imageUrl, score }] }  (najlepszy pierwszy)
 *   404 -> { error: 'not_found' }
 *   413 -> { error: 'too_big' }, 415 -> { error: 'bad_type' }, 502 -> { error: 'unavailable' }
 */

const BRICKOGNIZE_SETS = 'https://api.brickognize.com/predict/sets/';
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

export async function handleRecognizeSet(request, json) {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const type = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    if (!TYPES.includes(type)) return json({ error: 'bad_type' }, 415);

    const body = await request.arrayBuffer();
    if (!body.byteLength) return json({ error: 'bad_type' }, 415);
    if (body.byteLength > MAX_BYTES) return json({ error: 'too_big' }, 413);

    const form = new FormData();
    const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
    form.append('query_image', new Blob([body], { type }), 'box.' + ext);

    let res;
    try {
        res = await fetch(BRICKOGNIZE_SETS, { method: 'POST', body: form, headers: { Accept: 'application/json' } });
    } catch (e) {
        console.log('recognize-set: Brickognize nie odpowiada', e && e.message);
        return json({ error: 'unavailable' }, 502);
    }
    if (!res.ok) {
        console.log(`recognize-set: Brickognize HTTP ${res.status}`);
        return json({ error: 'unavailable' }, 502);
    }

    let data;
    try { data = await res.json(); } catch (e) { return json({ error: 'unavailable' }, 502); }
    const candidates = candidatesFromBrickognize(data);
    if (!candidates.length) return json({ error: 'not_found' }, 404);
    return json({ candidates });
}
