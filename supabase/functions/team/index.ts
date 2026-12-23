// Vannatamil newsroom — team management.
// Every permission rule lives in the database (team_* functions, called with the
// caller's own sign-in). This function only adds the steps that need the service
// key: creating a sign-in for a new member, resetting a password, deleting a sign-in.
const URL_ = Deno.env.get("SUPABASE_URL")!;

// Supabase switches the old service_role and anon keys off around the end of 2026. The new keys
// arrive as {"default":"sb_secret_…"} and travel in the apikey header alone: they are not JWTs,
// so an Authorization header holding one is refused.
function named(name: string): string {
  try {
    const all = JSON.parse(Deno.env.get(name) || "{}");
    return String(all.default || Object.values(all)[0] || "");
  } catch { return ""; }
}
const SECRET = named("SUPABASE_SECRET_KEYS");
const OLD = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ANON = named("SUPABASE_PUBLISHABLE_KEYS") || Deno.env.get("SUPABASE_ANON_KEY") || "";
// the new key first; the old one only where the new one is missing or not accepted
const SERVICE: Record<string, string>[] = [];
if (SECRET) SERVICE.push({ apikey: SECRET });
if (OLD) SERVICE.push({ apikey: OLD, authorization: `Bearer ${OLD}` });

async function asService(path: string, init: RequestInit = {}) {
  let r: Response | null = null;
  for (const h of SERVICE) {
    if (r) await r.body?.cancel();
    r = await fetch(URL_ + path, { ...init, headers: { ...h, "content-type": "application/json" } });
    if (r.status !== 401 && r.status !== 403) break;
  }
  return r!;
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "content-type": "application/json" } });

function tempPassword() {
  const A = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const b = crypto.getRandomValues(new Uint8Array(12));
  const s = Array.from(b, (x) => A[x % A.length]).join("");
  return `Vt-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

async function rpc(fn: string, args: unknown, jwt: string, apikey: string) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey, authorization: `Bearer ${jwt}`, "content-type": "application/json" },
    body: JSON.stringify(args),
  });
  const t = await r.text();
  let body: any = null; try { body = t ? JSON.parse(t) : null; } catch { body = t; }
  if (!r.ok) throw new Error((body && (body.message || body.msg)) || `HTTP ${r.status}`);
  return body;
}
async function admin(path: string, init: RequestInit = {}) {
  const r = await asService(`/auth/v1/admin${path}`, init);
  const t = await r.text();
  let body: any = null; try { body = t ? JSON.parse(t) : null; } catch { body = t; }
  if (!r.ok) throw new Error((body && (body.msg || body.message || body.error_description)) || `HTTP ${r.status}`);
  return body;
}
async function userIdFor(email: string): Promise<string | null> {
  const r = await asService(`/rest/v1/profiles?select=id,email&email=ilike.${encodeURIComponent(email)}`);
  const rows: { id: string; email: string }[] = r.ok ? await r.json() : [];
  // "_" and "*" are wildcards in that search: a_b@x.com would also find acb@x.com. Only the very same address counts.
  const same = rows.find((x) => String(x.email || "").trim().toLowerCase() === email);
  return same ? same.id : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!SERVICE.length) return json({ error: "Server is missing its service key." }, 500);

  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const apikey = req.headers.get("apikey") || ANON;
  if (!jwt || jwt === apikey) return json({ error: "Please sign in first." }, 401);

  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const action = String(body.action || "");
  const email = String(body.email || "").trim().toLowerCase();
  if (!email) return json({ error: "Email is required." }, 400);

  try {
    if (action === "add") {
      await rpc("team_add", { p_email: email, p_role: body.role, p_note: body.note ?? null }, jwt, apikey);
      if (await userIdFor(email)) return json({ ok: true, created: false });
      const password = tempPassword();
      try {
        await admin("/users", { method: "POST", body: JSON.stringify({ email, password, email_confirm: true }) });
      } catch (e) {
        // roll the allow-list back so the team list never shows someone who can't sign in
        await rpc("team_remove", { p_email: email }, jwt, apikey).catch(() => {});
        throw e;
      }
      return json({ ok: true, created: true, password });
    }

    if (action === "reset") {
      const ok = await rpc("team_can_manage", { p_email: email }, jwt, apikey);
      if (ok !== true) return json({ error: "You do not have permission to reset this person's password." }, 403);
      const password = tempPassword();
      const id = await userIdFor(email);
      if (id) await admin(`/users/${id}`, { method: "PUT", body: JSON.stringify({ password }) });
      else await admin("/users", { method: "POST", body: JSON.stringify({ email, password, email_confirm: true }) });
      return json({ ok: true, password });
    }

    if (action === "remove") {
      await rpc("team_remove", { p_email: email }, jwt, apikey); // enforces who may remove whom
      const id = await userIdFor(email);
      if (id) await admin(`/users/${id}`, { method: "DELETE" }).catch(() => {});
      return json({ ok: true });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 400);
  }
});
