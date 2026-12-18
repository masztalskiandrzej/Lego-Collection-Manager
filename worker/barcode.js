/**
 * Kod kreskowy z pudełka (EAN-13 / UPC-A) -> numer zestawu.
 *
 * W kodzie EAN/UPC nie ma numeru zestawu, więc pytamy darmową bazę produktów
 * UPCitemdb (plan „trial”: bez klucza, ok. 100 zapytań dziennie z jednego IP)
 * i wyciągamy numer z nazwy produktu / pola „model”.
 *
 * GET /api/barcode?code=5702016116977
 *   200 -> { code, setNumber, candidates: [...], title, source: 'upcitemdb' }
 *   404 -> { error: 'not_found' }       (brak w bazie albo brak numeru w nazwie)
 *   429 -> { error: 'limit' }           (wyczerpany dzienny limit bazy)
 *   400 -> { error: 'bad_code' }
 *   502 -> { error: 'unavailable' }
 */

const UPCITEMDB = 'https://api.upcitemdb.com/prod/trial/lookup?upc=';

export const isBarcode = (c) => /^\d{8,14}$/.test(c);

/** Numery zestawów z tekstu: 3–7 cyfr, bez liczby elementów, wieku i lat. */
export function setNumbersFromText(text) {
    const out = [];
    if (!text) return out;
    const re = /(^|[^\d.,#])(\d{3,7})(-\d{1,2})?(?![\d.,%])/g;
    let m;
    while ((m = re.exec(text))) {
        const num = m[2];
        const after = text.slice(re.lastIndex, re.lastIndex + 14);
        if (/^\s*(\+|pcs|pc\b|pieces?|piece|elements?|el\.|szt|teile|pz|pièces|stück|ml|mm|cm|g\b)/i.test(after)) continue;
        if (/^\s*-\s*(pcs|pieces?|piece)/i.test(after)) continue;
        // lata (np. „2024”) i bardzo krótkie liczby to raczej nie numer zestawu
        if (num.length === 4 && +num >= 1949 && +num <= 2035) continue;
        if (num.length === 3) continue;
        out.push(num);
    }
    return out;
}

/** Najbardziej prawdopodobne numery zestawów z wyników bazy (najlepszy pierwszy). */
export function pickSetNumbers(items) {
    const score = new Map();
    const add = (n, w) => score.set(n, (score.get(n) || 0) + w);
    for (const it of items || []) {
        const brick = /lego/i.test(`${it.brand || ''} ${it.title || ''}`) ? 2 : 1;
        if (it.model) {
            const mm = String(it.model).trim().match(/^(?:lego\s*)?(\d{4,7})(?:-\d{1,2})?$/i);
            if (mm) add(mm[1], 4 * brick);
        }
        for (const n of setNumbersFromText(it.title)) add(n, 3 * brick);
    }
    return [...score.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
}

export async function handleBarcode(url, json) {
    const code = (url.searchParams.get('code') || '').trim();
    if (!isBarcode(code)) return json({ error: 'bad_code' }, 400);

    let res;
    try {
        res = await fetch(UPCITEMDB + encodeURIComponent(code), {
            headers: { Accept: 'application/json', 'Content-Type': 'application/json' }
        });
    } catch (e) {
        return json({ error: 'unavailable' }, 502);
    }

    if (!res.ok) console.log(`barcode ${code}: UPCitemdb HTTP ${res.status}`);
    if (res.status === 429) return json({ error: 'limit' }, 429);
    if (res.status === 400 || res.status === 404) return json({ error: 'not_found' }, 404);
    if (!res.ok) return json({ error: 'unavailable' }, 502);

    let data;
    try { data = await res.json(); } catch (e) { return json({ error: 'unavailable' }, 502); }

    const items = (data && data.items) || [];
    const candidates = pickSetNumbers(items);
    if (!candidates.length) {
        console.log(`barcode ${code}: brak numeru (${items.length} wyników) ${items[0] ? items[0].title : ''}`);
        return json({ error: 'not_found', title: items[0] ? items[0].title : null }, 404);
    }
    return json({
        code,
        setNumber: candidates[0],
        candidates: candidates.slice(0, 5),
        title: items[0] ? items[0].title : null,
        source: 'upcitemdb'
    }, 200, 30 * 24 * 3600);
}
