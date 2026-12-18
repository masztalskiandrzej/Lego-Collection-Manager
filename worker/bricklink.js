/**
 * Katalog BrickLink: oficjalne numery figurek (np. sw0196).
 * Serwer Supabase dostaje od BrickLink HTTP 405, dlatego pytamy z Workera.
 *
 * GET /api/bricklink/minifig?no=sw0196        -> { name, theme, themeName, year, imageUrl, figureNumber }
 * GET /api/bricklink/set-minifigs?set=75021   -> { minifigs: [{ figureNumber, name, quantity, imageUrl }] }
 * Brak w katalogu -> 404, BrickLink nie odpowiada -> 502.
 */

const BL = 'https://www.bricklink.com';
const BL_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml',
    'Accept-Language': 'en-US,en;q=0.9'
};

export const isBrickLinkFigNum = (n) => /^[a-z]{1,8}\d{2,5}[a-z]?$/i.test(n) && !/^fig/i.test(n);
const isSetNum = (n) => /^[0-9a-z]{2,12}(-\d{1,2})?$/i.test(n);

const NAMED = {
    amp: '&', eacute: 'é', Eacute: 'É', aacute: 'á', iacute: 'í', oacute: 'ó', uacute: 'ú',
    egrave: 'è', agrave: 'à', ouml: 'ö', uuml: 'ü', auml: 'ä', ntilde: 'ñ', ccedil: 'ç', reg: '®', trade: '™'
};

function decodeHtml(s) {
    return s
        .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
        .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
        .replace(/&nbsp;/g, ' ')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&([a-z]+);/gi, (m, n) => NAMED[n] || m)
        .replace(/\s+/g, ' ')
        .trim();
}

const blImage = (num) => `https://img.bricklink.com/ItemImage/MN/0/${num}.png`;

async function fetchHtml(url) {
    const res = await fetch(url, { headers: BL_HEADERS });
    if (!res.ok) {
        console.warn('BrickLink HTTP', res.status, url);
        const err = new Error('bricklink ' + res.status);
        err.upstream = true;
        throw err;
    }
    return res.text();
}

export function parseMinifigPage(html) {
    const title = (html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '';
    const m = title.match(/^([\s\S]*?)\s*:\s*Minifigure\s+(\S+)\s*\|/i);
    if (!m) return null; // np. "BrickLink Page Not Found"
    const year = (html.match(/id="yearReleasedSec"[^>]*>\s*(\d{4})/i) || [])[1];
    // Pierwsza kategoria w ścieżce katalogu (np. "Star Wars")
    const theme = (html.match(/catType=M&(?:amp;)?catString=\d+["'][^>]*>([^<]+)</i) || [])[1];
    const figureNumber = decodeHtml(m[2]);
    const themeName = theme ? decodeHtml(theme) : '';
    return {
        name: decodeHtml(m[1]),
        theme: themeName,
        themeName,
        year: year ? parseInt(year, 10) : null,
        imageUrl: blImage(figureNumber),
        figureNumber,
        source: 'bricklink'
    };
}

export function parseSetInventory(html) {
    const rows = html.split(/<TR class="IV_/i).slice(1);
    const out = [];
    for (const row of rows) {
        const num = (row.match(/catalogitem\.page\?M=([A-Za-z0-9-]+)/i) || [])[1];
        if (!num) continue;
        const qty = (row.match(/<TD ALIGN="RIGHT">(?:&nbsp;|\s)*(\d+)/i) || [])[1];
        const name = (row.match(/<TD><B>([\s\S]*?)<\/B>/i) || [])[1] || '';
        const q = qty ? parseInt(qty, 10) : 1;
        const existing = out.find((f) => f.figureNumber === num);
        if (existing) { existing.quantity += q; continue; }
        out.push({ figureNumber: num, name: decodeHtml(name), quantity: q, imageUrl: blImage(num) });
    }
    return out;
}

/** Zakładka inwentarza z nowego katalogu (catalogitem_invtab.page). */
export function parseInvTab(html) {
    const rows = html.split(/class="pciinvItemRow/i).slice(1);
    const out = [];
    for (const row of rows) {
        const num = (row.match(/catalogitem\.page\?M=([A-Za-z0-9-]+)/i) || [])[1];
        if (!num) continue;
        const qty = (row.match(/<\/span><\/TD>\s*<TD>\s*(\d+)\s*<\/TD>/i) || [])[1];
        const name = (row.match(/<b>([\s\S]*?)<\/b>/i) || [])[1] || '';
        const q = qty ? parseInt(qty, 10) : 1;
        const existing = out.find((f) => f.figureNumber === num);
        if (existing) { existing.quantity += q; continue; }
        out.push({ figureNumber: num, name: decodeHtml(name), quantity: q, imageUrl: blImage(num) });
    }
    return out;
}

async function setMinifigs(set) {
    // Nowy katalog (stare catalogItemInv.asp nie odpowiada Workerowi)
    const page = await fetchHtml(`${BL}/v2/catalog/catalogitem.page?S=${encodeURIComponent(set)}`);
    const idItem = (page.match(/idItem\s*:\s*(\d+)/) || [])[1];
    if (idItem) {
        const inv = await fetchHtml(`${BL}/v2/catalog/catalogitem_invtab.page?idItem=${idItem}&st=1`);
        const list = parseInvTab(inv);
        if (list.length) return list;
    }
    try {
        return parseSetInventory(await fetchHtml(`${BL}/catalogItemInv.asp?S=${encodeURIComponent(set)}&viewItemType=M`));
    } catch (e) {
        return [];
    }
}

export async function handleBrickLink(url, json) {
    try {
        if (url.pathname === '/api/bricklink/minifig') {
            const no = (url.searchParams.get('no') || '').trim().toLowerCase();
            if (!isBrickLinkFigNum(no)) return json({ error: 'bad number' }, 400);
            const data = parseMinifigPage(await fetchHtml(`${BL}/v2/catalog/catalogitem.page?M=${encodeURIComponent(no)}`));
            return data ? json(data, 200, 7 * 24 * 3600) : json(null, 404);
        }
        if (url.pathname === '/api/bricklink/set-minifigs') {
            let set = (url.searchParams.get('set') || '').trim();
            if (!isSetNum(set)) return json({ error: 'bad set number' }, 400);
            if (!set.includes('-')) set += '-1';
            const minifigs = await setMinifigs(set);
            // Zestaw bez figurek albo brak w katalogu — klient użyje Rebrickable
            if (!minifigs.length) return json({ minifigs: null }, 404);
            return json({ minifigs, source: 'bricklink' }, 200, 7 * 24 * 3600);
        }
        return json({ error: 'not found' }, 404);
    } catch (e) {
        return json({ error: 'bricklink unavailable' }, 502);
    }
}
