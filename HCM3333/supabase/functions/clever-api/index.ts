// Edge Function: clever-api  (Gemini proxy for js/gemini.js)
// The Gemini key stays on the server (Supabase secret), never in the browser.
// Request  : { model: "gemini-2.5-flash", payload: { systemInstruction, contents, generationConfig } }
// Response : { ok, status, body }   <- exactly what js/gemini.js expects
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const ALLOWED = /^gemini-[a-z0-9.\-]+$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) {
    return json({ ok: false, status: 500, body: { error: { message: "GEMINI_API_KEY secret is not set in Supabase" } } });
  }

  let model = "", payload: unknown = null;
  try {
    ({ model, payload } = await req.json());
  } catch (_) {
    return json({ ok: false, status: 400, body: { error: { message: "Invalid JSON body" } } });
  }
  if (!model || !ALLOWED.test(model) || !payload) {
    return json({ ok: false, status: 400, body: { error: { message: "model and payload are required" } } });
  }

  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(payload),
      },
    );
    let body: unknown = null;
    try { body = await r.json(); } catch (_) { body = { error: { message: "Gemini returned a non-JSON reply" } }; }
    return json({ ok: r.ok, status: r.status, body });
  } catch (e) {
    return json({ ok: false, status: 502, body: { error: { message: "Could not reach Gemini: " + (e as Error).message } } });
  }
});
