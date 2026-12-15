// Supabase Edge Function: lookup-lego-item
// Proxy do Rebrickable API, żeby klucz REBRICKABLE_API_KEY nie trafiał do przeglądarki.
// Zastępuje Firebase Cloud Function `lookupLegoItem` (te same parametry i odpowiedzi).
//
// Body: { itemNumber, itemType = 'set' | 'minifigure', listMinifigs?, themes? }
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

  const { itemNumber, itemType = "set", listMinifigs = false, themes = false } = body;
  if (!itemNumber && !themes) return json({ error: "itemNumber is required" }, 400);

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
      let setNum = num;
      let minifigs = await fetchSetMinifigs(setNum);
      if ((!minifigs || minifigs.length === 0) && !setNum.includes("-")) {
        setNum = `${setNum}-1`;
        minifigs = await fetchSetMinifigs(setNum);
      }
      return json(minifigs === null ? null : { minifigs });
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
