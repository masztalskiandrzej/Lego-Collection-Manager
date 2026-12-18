// Supabase Edge Function: lookup-lego-item
// Proxy do Rebrickable API, żeby klucz REBRICKABLE_API_KEY nie trafiał do przeglądarki.
// Figurki: najpierw katalog BrickLink (oficjalne numery typu sw0196), potem Rebrickable
// (numery fig-XXXXXX). Lista figurek z zestawu też najpierw z BrickLink.
// Zastępuje Firebase Cloud Function `lookupLegoItem` (te same parametry i odpowiedzi).
//
// Body: { itemNumber, itemType = 'set' | 'minifigure', listMinifigs?, themes? }
//    albo { search: 'millennium falcon', itemType: 'set' } -> { results: [...] } (podpowiedzi po nazwie)
// Wymaga zalogowanego użytkownika (verify_jwt = true).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const BASE = "https://rebrickable.com/api/v3/lego";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

type Json = Record<string, any>;

function mapRebrickableData(data: Json | null, itemType: string) {
  if (!data) return null;
  if (itemType === "set") {
    const setNum: string = data.set_num || "";
    return {
      name: data.name || "",
      theme: data.theme_id != null ? String(data.theme_id) : "",
      year: data.year ? parseInt(data.year) : null,
      imageUrl: data.set_img_url || null,
      setNumber: setNum.split("-")[0],
      pieceCount: data.num_parts ? parseInt(data.num_parts) : null,
      pricePaid: null,
    };
  }
  return {
    name: data.name || "Unknown Minifigure",
    theme: data.theme_id != null ? String(data.theme_id) : "",
    year: data.year ? parseInt(data.year) : null,
    imageUrl: data.fig_img_url || data.set_img_url || null,
    figureNumber: (data.fig_num || data.set_num || "").replace(/-\d{1,2}$/, ""),
  };
}


const BL = "https://www.bricklink.com";
const BL_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml",
  "Accept-Language": "en-US,en;q=0.9",
};

function decodeHtml(s: string) {
  return s
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

const blImage = (num: string) => `https://img.bricklink.com/ItemImage/MN/0/${num}.png`;

async function fetchBrickLinkHtml(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: BL_HEADERS });
    if (!res.ok) {
      console.warn("BrickLink HTTP", res.status, url);
      return null;
    }
    return await res.text();
  } catch (e) {
    console.warn("BrickLink fetch failed", url, String(e));
    return null;
  }
}

// Numer figurki w formacie BrickLink, np. sw0196, col123, hp001, njo0001a.
// Numery Rebrickable (fig-001234) idą prosto do Rebrickable.
const isBrickLinkFigNum = (n: string) => /^[a-z]{1,8}\d{2,5}[a-z]?$/i.test(n) && !/^fig/i.test(n);

async function lookupBrickLinkMinifig(num: string) {
  const html = await fetchBrickLinkHtml(`${BL}/v2/catalog/catalogitem.page?M=${encodeURIComponent(num)}`);
  if (!html) return null;
  const title = (html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || "";
  const m = title.match(/^([\s\S]*?)\s*:\s*Minifigure\s+(\S+)\s*\|/i);
  if (!m) {
    console.warn("BrickLink: brak figurki", num, title.slice(0, 120));
    return null; // np. "BrickLink Page Not Found"
  }
  const year = (html.match(/id="yearReleasedSec"[^>]*>\s*(\d{4})/i) || [])[1];
  // Pierwsza kategoria w ścieżce katalogu (np. "Star Wars")
  const theme = (html.match(/catType=M&(?:amp;)?catString=\d+["'][^>]*>([^<]+)</i) || [])[1];
  const figureNumber = decodeHtml(m[2]);
  return {
    name: decodeHtml(m[1]),
    theme: theme ? decodeHtml(theme) : "",
    themeName: theme ? decodeHtml(theme) : "",
    year: year ? parseInt(year) : null,
    imageUrl: blImage(figureNumber),
    figureNumber,
    source: "bricklink",
  };
}

async function listBrickLinkSetMinifigs(setNum: string) {
  const full = setNum.includes("-") ? setNum : `${setNum}-1`;
  const html = await fetchBrickLinkHtml(
    `${BL}/catalogItemInv.asp?S=${encodeURIComponent(full)}&viewItemType=M`,
  );
  if (!html) return null;
  const rows = html.split(/<TR class="IV_/i).slice(1);
  const out: Json[] = [];
  for (const row of rows) {
    const num = (row.match(/catalogitem\.page\?M=([A-Za-z0-9-]+)/i) || [])[1];
    if (!num) continue;
    const qty = (row.match(/<TD ALIGN="RIGHT">(?:&nbsp;|\s)*(\d+)/i) || [])[1];
    const name = (row.match(/<TD><B>([\s\S]*?)<\/B>/i) || [])[1] || "";
    const existing = out.find((f) => f.figureNumber === num);
    if (existing) {
      existing.quantity += qty ? parseInt(qty) : 1;
      continue;
    }
    out.push({
      figureNumber: num,
      name: decodeHtml(name),
      quantity: qty ? parseInt(qty) : 1,
      imageUrl: blImage(num),
    });
  }
  return out.length ? out : null;
}

const isValidItemNumber = (v: unknown) =>
  (typeof v === "string" || typeof v === "number") &&
  /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,28}[A-Za-z0-9])?$/.test(String(v).trim());

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const apiKey = Deno.env.get("REBRICKABLE_API_KEY");
  if (!apiKey) return json({ error: "Lookup service is not configured." }, 500);

  let body: Json = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const { itemNumber, itemType = "set", listMinifigs = false, themes = false, search = "" } = body;
  const searchText = typeof search === "string" ? search.trim().slice(0, 80) : "";
  if (!itemNumber && !themes && !searchText) return json({ error: "itemNumber is required" }, 400);
  if (itemType !== "set" && itemType !== "minifigure") return json({ error: "Invalid itemType" }, 400);
  // Numer trafia do ścieżki adresu Rebrickable/BrickLink (z kluczem API), więc
  // dopuszczamy tylko litery, cyfry i myślnik: 75192, 75192-1, sw0196, fig-001234.
  // Bez kropek i ukośników nie da się „wyjść” do innego adresu API (np. ../).
  if (itemNumber && !isValidItemNumber(itemNumber)) return json({ error: "Invalid itemNumber" }, 400);

  const num = itemNumber ? encodeURIComponent(String(itemNumber).trim()) : "";
  const endpoint = itemType === "minifigure" ? "minifigs" : "sets";
  const withKey = (url: string) => url + (url.includes("?") ? "&" : "?") + "key=" + apiKey;

  const fetchJson = async (url: string) => {
    const res = await fetch(withKey(url));
    if (!res.ok) return null;
    return await res.json();
  };

  // Rebrickable zwraca "next" z kluczem w URL albo bez — normalizujemy.
  const nextUrl = (next: string | null) =>
    next ? next.replace(/([?&])key=[^&]*&?/, "$1").replace(/[?&]$/, "") : null;

  const fetchSetMinifigs = async (setNum: string) => {
    const results: Json[] = [];
    let url: string | null = `${BASE}/sets/${setNum}/minifigs/?page_size=100`;
    while (url) {
      const page = await fetchJson(url);
      if (!page) return null;
      results.push(...(page.results || []));
      url = nextUrl(page.next);
    }
    return results.map((r) => ({
      figureNumber: (r.set_num || r.fig_num || "").replace(/-\d{1,2}$/, ""),
      name: r.set_name || r.name || "",
      quantity: r.quantity || 1,
      imageUrl: r.set_img_url || r.fig_img_url || null,
    }));
  };

  try {
    // Podpowiedzi po nazwie: zestawy Rebrickable pasujące do tekstu, najnowsze pierwsze.
    if (searchText && itemType === "set") {
      if (searchText.length < 2) return json({ results: [] });
      const page = await fetchJson(
        `${BASE}/sets/?search=${encodeURIComponent(searchText)}&page_size=30&ordering=-year`,
      );
      if (!page) return json(null);
      const results = (page.results || [])
        .filter((r: Json) => r && r.set_num)
        .map((r: Json) => {
          const setNum: string = r.set_num;
          const [base, variant] = setNum.split("-");
          return {
            setNumber: variant && variant !== "1" ? setNum : base,
            name: r.name || "",
            year: r.year ? parseInt(r.year) : null,
            pieceCount: r.num_parts ? parseInt(r.num_parts) : null,
            imageUrl: r.set_img_url || null,
          };
        });
      return json({ results, count: page.count || results.length });
    }

    if (themes) {
      const map: Record<string, string> = {};
      let url: string | null = `${BASE}/themes/?page_size=1000`;
      while (url) {
        const page = await fetchJson(url);
        if (!page) break;
        for (const th of page.results || []) {
          if (th.id != null) map[String(th.id)] = th.name || "";
        }
        url = nextUrl(page.next);
      }
      return json(Object.keys(map).length ? { themes: map } : null);
    }

    if (listMinifigs && itemType === "set") {
      const fromBl = await listBrickLinkSetMinifigs(String(itemNumber).trim());
      if (fromBl) return json({ minifigs: fromBl, source: "bricklink" });
      let setNum = num;
      let minifigs = await fetchSetMinifigs(setNum);
      if ((!minifigs || minifigs.length === 0) && !setNum.includes("-")) {
        setNum = `${setNum}-1`;
        minifigs = await fetchSetMinifigs(setNum);
      }
      return json(minifigs === null ? null : { minifigs });
    }

    const rawNum = String(itemNumber).trim().toLowerCase();
    if (itemType === "minifigure" && isBrickLinkFigNum(rawNum)) {
      const fromBl = await lookupBrickLinkMinifig(rawNum);
      if (fromBl) return json(fromBl);
      // Rebrickable szuka też po zewnętrznych numerach — próbujemy jako zapas.
      const search = await fetchJson(`${BASE}/minifigs/?search=${num}&page_size=5`);
      console.warn("Rebrickable search", rawNum, search ? search.count : "error");
      const hit = search && Array.isArray(search.results) && search.results.length === 1
        ? search.results[0]
        : null;
      if (hit) {
        const mapped = mapRebrickableData(hit, itemType) as Json;
        mapped.figureNumber = rawNum;
        return json(mapped);
      }
      return json(null);
    }

    let data = await fetchJson(`${BASE}/${endpoint}/${num}/`);
    if (!data && itemType === "set" && !num.includes("-")) {
      data = await fetchJson(`${BASE}/${endpoint}/${num}-1/`);
    }
    if (!data) return json(null);

    const mapped: Json | null = mapRebrickableData(data, itemType);
    if (mapped && data.theme_id != null) {
      const theme = await fetchJson(`${BASE}/themes/${data.theme_id}/`).catch(() => null);
      if (theme && theme.name) mapped.themeName = theme.name;
    }
    return json(mapped);
  } catch (e) {
    console.error("Rebrickable lookup failed:", e);
    return json(null);
  }
});
