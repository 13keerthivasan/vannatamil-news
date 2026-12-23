/* Shared by the functions in netlify/functions: settings, safe requests, the YouTube list, Facebook's API. */

export const CHANNEL = "UCB1g5SCLVSOKUzPVVkuXOQA";
export const NETWORKS = ["facebook", "instagram"];

export const env = (e, k, d) => (e && e[k] != null && e[k] !== "" ? e[k] : d);

/* never let a token reach a log line or an error response */
export function scrub(s) {
  return String(s == null ? "" : s)
    .replace(/access_token=[^&\s"']+/gi, "access_token=***")
    .replace(/\b(EAA|IGQ|IGA)[A-Za-z0-9_\-]{12,}/g, "***");
}

/* never wait for ever on a network that has stopped answering */
export const get = (url, ms) => fetch(url, { signal: AbortSignal.timeout(ms || 8000) });
/* shorten by whole characters: cutting an emoji in half makes text a database refuses */
export const cut = (s, n) => Array.from(String(s || "")).slice(0, n).join("");

/* Public Atom feed of a channel: no key, no quota, nothing to expire. Latest 15 uploads, newest first. */
export async function youtubeRss(ch) {
  const url = "https://www.youtube.com/feeds/videos.xml?channel_id=" + encodeURIComponent(ch);
  /* this public feed answers "503, unavailable" now and then for a second or two: ask up to three times,
     but stay well inside the ten seconds a function may take */
  const began = Date.now();
  let res = null;
  for (const pause of [0, 500, 1800]) {
    if (Date.now() + pause - began > 5000) break;
    if (pause) await new Promise(r => setTimeout(r, pause));
    res = await get(url, 4000).catch(() => null);
    if (res && res.ok) break;
  }
  if (!res) throw new Error("the channel feed did not answer");
  if (!res.ok) throw new Error("channel feed returned HTTP " + res.status);
  const xml = await res.text();
  const one = (block, re) => { const m = block.match(re); return m ? m[1] : ""; };
  const unesc = s => String(s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  const out = [];
  for (const raw of xml.split("<entry>").slice(1)) {
    const block = raw.split("</entry>")[0];
    const vid = one(block, /<yt:videoId>([^<]+)<\/yt:videoId>/);
    if (!vid) continue;
    out.push({
      id: "yt_" + vid, source: "youtube", type: "video", videoId: vid,
      url: "https://www.youtube.com/watch?v=" + vid,
      image: one(block, /<media:thumbnail[^>]*url="([^"]+)"/)
             || "https://i.ytimg.com/vi/" + vid + "/hqdefault.jpg",
      title: unesc(one(block, /<title>([\s\S]*?)<\/title>/)),
      text: cut(unesc(one(block, /<media:description>([\s\S]*?)<\/media:description>/)), 300),
      published: one(block, /<published>([^<]+)<\/published>/) || null
    });
  }
  if (!out.length) throw new Error("channel feed returned no videos — check YT_CHANNEL_ID");
  return out;
}

/* the YouTube videos a text or link points at: youtu.be/…, watch?v=…, /shorts/…, /live/… */
export function videosIn(s) {
  /* Facebook wraps links in its own, with the real address written as %3A%2F%2F… inside */
  const t = String(s || "").replace(/%([2-7][0-9a-f])/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return [...new Set([...t.matchAll(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^\s"']*?&)?v=|shorts\/|live\/|embed\/))([\w-]{11})(?![\w-])/g)].map(m => m[1]))];
}

/* One request to Facebook's Graph API. The token travels in the request body or a header, never in the
   address. An error carries Meta's own code, so the caller can tell a dead token from a busy server. */
export async function graph(e, method, path, params, ms) {
  const url = new URL("https://graph.facebook.com/" + env(e, "GRAPH_VERSION", "v23.0") + path);
  const init = { method, headers: { authorization: "Bearer " + env(e, "FB_TOKEN", "") }, signal: AbortSignal.timeout(ms || 9000) };
  if (method === "GET") for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, v);
  else init.body = new URLSearchParams(params || {});
  let res, j = null;
  try { res = await fetch(url, init); j = await res.json().catch(() => null); }
  catch (err) { throw Object.assign(new Error("Meta did not answer: " + scrub(err && err.message)), { code: "network" }); }
  if (!res.ok || !j || j.error) {
    const x = (j && j.error) || {};
    throw Object.assign(new Error(scrub(x.error_user_msg || x.message || "HTTP " + res.status)),
      { code: x.code == null ? "http" + res.status : x.code, sub: x.error_subcode || 0 });
  }
  return j;
}

/* The Page that FB_TOKEN belongs to, and the Instagram account linked to it. A Page token knows both,
   so nobody has to look up an id. A personal token is refused: it would show a private profile. */
const PAGES = new Map();
export async function pageOf(e) {
  const tok = env(e, "FB_TOKEN");
  if (!tok) throw Object.assign(new Error("FB_TOKEN not set"), { code: "notoken" });
  const known = PAGES.get(tok);
  if (known && Date.now() - known.at < 3600e3) return known.page;
  let me;
  try { me = await graph(e, "GET", "/me", { fields: "id,name,category,instagram_business_account{id,username}" }); }
  catch (err) {
    if (err.code === 100) throw Object.assign(new Error("FB_TOKEN is a personal token, not a Page token"), { code: "notpage" });
    throw err;
  }
  const ig = me.instagram_business_account;
  const page = { id: me.id, name: me.name || "", ig: ig ? { id: ig.id, username: ig.username || "" } : null };
  PAGES.set(tok, { at: Date.now(), page });
  return page;
}
export const forgetPages = () => PAGES.clear();

/* AUTOPOST = facebook,instagram — one of them, both, or "on" for both. Anything else means off. */
export function switchedOn(e) {
  const v = String(env(e, "AUTOPOST", "")).toLowerCase();
  if (/^\s*(on|yes|true|all|both|1)\s*$/.test(v)) return NETWORKS.slice();
  return NETWORKS.filter(n => new RegExp("(^|[^a-z])" + n + "([^a-z]|$)").test(v));
}
