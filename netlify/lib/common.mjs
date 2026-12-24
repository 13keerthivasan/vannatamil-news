/* Shared by the functions in netlify/functions: settings, safe requests, YouTube's uploads, Facebook's API. */

export const CHANNEL = "UCB1g5SCLVSOKUzPVVkuXOQA";
export const NETWORKS = ["facebook", "instagram"];
/* the channel's own app at Meta, the same number as CONFIG.meta.app in public/index.html. It is public, its secret isn't. */
export const META_APP = "962042212978677";
/* the same two values as CONFIG.supabase in public/index.html — both are public */
export const SUPABASE = { url: "https://ywqsubzpwccqtlnemizv.supabase.co", key: "sb_publishable_PyONGlwFCjcpLhHXPr4P4A_xTo-gFBS" };

export const env = (e, k, d) => (e && e[k] != null && e[k] !== "" ? e[k] : d);

/* How Netlify's network keeps an answer. durable: one copy for all its regions, so a function runs once for everybody
   and not once per region. query=v: one copy whatever follows the "?", because Facebook adds a different mark to every
   link that is clicked. old: for so long the last copy is still handed out while a new one is being made. */
export const keptFor = (seconds, old) => ({
  "netlify-cdn-cache-control": "public, durable, s-maxage=" + seconds + (old ? ", stale-while-revalidate=" + old : ""),
  "netlify-vary": "query=v"
});

/* never let a token reach a log line or an error response */
export function scrub(s) {
  return String(s == null ? "" : s)
    .replace(/\b(access_token|client_secret|fb_exchange_token|key)=[^&\s"']+/gi, "$1=***")
    .replace(/\b[0-9a-f]{32}\b/gi, "***")
    .replace(/\bAIza[\w-]{20,}/g, "***")
    .replace(/\b(EAA|IGQ|IGA)[A-Za-z0-9_\-]{12,}/g, "***");
}

/* never wait for ever on a network that has stopped answering */
export const get = (url, ms) => fetch(url, { signal: AbortSignal.timeout(ms || 8000) });
/* shorten by whole characters: cutting an emoji in half makes text a database refuses */
export const cut = (s, n) => Array.from(String(s || "")).slice(0, n).join("");

const post = (vid, title, text, image, published) => ({
  id: "yt_" + vid, source: "youtube", type: "video", videoId: vid,
  url: "https://www.youtube.com/watch?v=" + vid,
  image: image || "https://i.ytimg.com/vi/" + vid + "/hqdefault.jpg",
  title, text: cut(text, 300), published: published || null
});
/* every channel has a list with all its uploads: the channel's own id with UU in place of UC */
const uploads = ch => "UU" + String(ch).replace(/^UC/, "");

/* A channel's uploads from YouTube's official API, newest first. It needs a key, which is free.
   A page of 50 videos costs 1 unit; 10,000 units a day are free. */
export async function youtubeApi(ch, key, max) {
  const out = [];
  let page = "", guard = 0;
  while (out.length < max && guard++ < 20) {
    const res = await get("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=50"
      + "&playlistId=" + encodeURIComponent(uploads(ch)) + "&key=" + encodeURIComponent(key)
      + (page ? "&pageToken=" + encodeURIComponent(page) : ""), 4000);
    const j = await res.json().catch(() => null);
    if (!res.ok || !j || j.error) throw new Error(scrub((j && j.error && j.error.message) || "HTTP " + res.status));
    for (const it of j.items || []) {
      const s = it.snippet || {}, t = s.thumbnails || {}, vid = (s.resourceId && s.resourceId.videoId) || "";
      /* removed uploads linger in the list as placeholders */
      if (!vid || s.title === "Deleted video" || s.title === "Private video") continue;
      out.push(post(vid, s.title || "", s.description,
        (t.maxres || t.standard || t.high || t.medium || t.default || {}).url,
        (it.contentDetails && it.contentDetails.videoPublishedAt) || s.publishedAt));
    }
    page = j.nextPageToken || "";
    if (!page) break;
  }
  if (!out.length) throw new Error("no uploads returned — check YT_CHANNEL_ID");
  return out.slice(0, max);
}

/* Which of the newest videos are Shorts? YouTube keeps a list of those as well, with UUSH in place of UC. Its guide doesn't
   mention the list, so nothing depends on it: without an answer no video is marked. Costs 1 unit. */
export async function shortsOf(e) {
  const key = env(e, "YT_API_KEY"), list = uploads(env(e, "YT_CHANNEL_ID", CHANNEL)).replace(/^UU/, "UUSH");
  if (!key) return new Set();
  try {
    const res = await get("https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&maxResults=50&playlistId=" + encodeURIComponent(list) + "&key=" + encodeURIComponent(key), 4000);
    return new Set(((await res.json()).items || []).map(i => i.contentDetails.videoId));
  } catch (_) { return new Set(); }
}

/* A channel's latest 15 uploads from YouTube's public list: no key, nothing to expire. Since December 2026
   it answers "503, unavailable" most of the time, for every channel. Measured from Netlify on the 23rd: one try
   in thirty gets through and takes a twentieth of a second. After that YouTube hands out its cached copy, but
   only to those who say who is asking. So: say it, and ask again in short steps for ms. Every sixth try goes to
   the second address of the same list, in case only the first one is down. */
const NAMED = { "user-agent": "VannatamilNews/1.0 (+https://vannatamil.news)", accept: "application/atom+xml, application/xml;q=0.9" };
export async function youtubeRss(ch, ms = 5500) {
  const list = "https://www.youtube.com/feeds/videos.xml?", began = Date.now();
  const byChannel = list + "channel_id=" + encodeURIComponent(ch), byUploads = list + "playlist_id=" + encodeURIComponent(uploads(ch));
  let why = "", empty = 0;
  for (let n = 1; empty < 2; n++) {
    const res = await fetch(n % 6 ? byChannel : byUploads, { headers: NAMED, signal: AbortSignal.timeout(4000) }).catch(() => null);
    const xml = res ? await res.text().catch(() => "") : "";
    if (res && res.ok) {
      const videos = readRss(xml);
      if (videos.length) return Object.assign(videos, { latest: true });       /* 15 at most: see keep.mjs */
      why = "returned no videos — check YT_CHANNEL_ID"; empty++;
    } else why = res ? "returned HTTP " + res.status : "did not answer";
    if (Date.now() + 180 - began > ms) break;
    await new Promise(r => setTimeout(r, 180));
  }
  throw new Error("channel feed " + why);
}
function readRss(xml) {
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
    out.push(post(vid, unesc(one(block, /<title>([\s\S]*?)<\/title>/)),
      unesc(one(block, /<media:description>([\s\S]*?)<\/media:description>/)),
      one(block, /<media:thumbnail[^>]*url="([^"]+)"/), one(block, /<published>([^<]+)<\/published>/)));
  }
  return out;
}

/* The newest uploads, up to max: the official API where there is a key, the public list where there is none
   or where the API does not answer. In that last case .warn says why, and the list is only 15 long.
   ms: how long to keep trying. The last try may take 4 seconds more. */
export async function youtube(e, max, ms = 5500) {
  const ch = env(e, "YT_CHANNEL_ID", CHANNEL), key = env(e, "YT_API_KEY");
  if (!key) return youtubeRss(ch, ms);
  const began = Date.now();
  try { return await youtubeApi(ch, key, max); }
  catch (err) {
    const warn = "YT_API_KEY did not work: " + scrub(err && err.message);
    try { return Object.assign(await youtubeRss(ch, ms - (Date.now() - began)), { warn }); }
    catch (_) { throw new Error(warn); }
  }
}

/* the YouTube videos a text or link points at: youtu.be/…, watch?v=…, /shorts/…, /live/… */
export function videosIn(s) {
  /* Facebook wraps links in its own, with the real address written as %3A%2F%2F… inside */
  const t = String(s || "").replace(/%([2-7][0-9a-f])/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return [...new Set([...t.matchAll(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^\s"']*?&)?v=|shorts\/|live\/|embed\/))([\w-]{11})(?![\w-])/g)].map(m => m[1]))];
}

/* One request to Facebook's Graph API. The token travels in the request body or a header, not in the address
   (two exceptions, because Meta wants it so: /debug_token below and /oauth/access_token in connect.mjs). An error
   carries Meta's own code, so the caller can tell a dead token from a busy server. */
export async function graph(e, method, path, params, ms) {
  const url = new URL("https://graph.facebook.com/" + env(e, "GRAPH_VERSION", "v23.0") + path);
  const tok = env(e, "FB_TOKEN", "");
  const init = { method, headers: tok ? { authorization: "Bearer " + tok } : {}, signal: AbortSignal.timeout(ms || 9000) };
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

/* The Page that FB_TOKEN works for, and the Instagram account linked to it, so that nobody has to look up an id.
   FB_TOKEN is one of these two:
     · the key of a "system user" of the business that owns the Page. It belongs to no person, so it outlives
       passwords and staff. It is only used to ask for the Page's own token, and that one does all the work.
     · the Page's own token.
   Where the key has an end, the newsroom shows the date from the first day on: .until. One that ends within
   three days was made for trying things out: .short, and connect.mjs refuses it. */
const PAGES = new Map();
const no = (code, msg) => Object.assign(new Error(msg), { code });
export async function pageOf(e) {
  const tok = env(e, "FB_TOKEN");
  if (!tok) throw no("notoken", "FB_TOKEN not set");
  const known = PAGES.get(tok);
  if (known && Date.now() - known.at < 3600e3) return known.page;
  const linked = "instagram_business_account{id,username}";
  let me, own = tok;
  try { me = await graph(e, "GET", "/me", { fields: "id,name,category," + linked }); }
  catch (err) {
    if (err.code !== 100) throw err;                          /* 100: this is somebody, not a Page */
    const all = (await graph(e, "GET", "/me/accounts", { fields: "id,name,access_token," + linked, limit: 100 })).data || [];
    const id = env(e, "FB_PAGE_ID"), pages = all.filter(p => p.access_token);
    me = id ? pages.find(p => p.id === id) : pages.length === 1 ? pages[0] : pages.find(p => /vanna\s*tamil/i.test(p.name));
    if (!me) throw no("notpage", "FB_TOKEN may not act for the Page (it sees " + pages.length + ")");
    own = me.access_token;
  }
  /* What Meta knows about the key: what it may do, and when it ends. No answer is no reason to stop.
     Two dates count, in seconds since 1970, 0 for never: the end of the key itself and, where a person said yes
     in Facebook's window, the day about 90 days on until which Meta takes their word for it. */
  const about = await graph(e, "GET", "/debug_token", { input_token: tok }, 5000).then(j => j.data || {}, () => ({}));
  const stops = 1000 * (about.expires_at || 0), end = Math.min(stops || Infinity, 1000 * (about.data_access_expires_at || 0) || Infinity);
  const may = Array.isArray(about.scopes) && about.scopes.length ? about.scopes : null, short = !!stops && stops - Date.now() < 3 * 864e5;
  const ig = me.instagram_business_account;
  const page = { id: me.id, name: me.name || "", ig: ig ? { id: ig.id, username: ig.username || "" } : null, until: end < Infinity ? new Date(end).toISOString() : null,
    ends: stops ? new Date(stops).toISOString() : null, short, sure: about.expires_at != null, may };
  Object.defineProperty(page, "token", { value: own });       /* hidden: it can't slip into a log line or an answer */
  PAGES.set(tok, { at: Date.now(), page });
  return page;
}
export const forgetPages = () => PAGES.clear();

/* the permissions the key would need for a network and does not have. Meta did not say: none. */
const NEEDS = {
  facebook: ["pages_read_engagement", "pages_manage_posts"],
  instagram: ["pages_read_engagement", "instagram_basic", "instagram_content_publish"]
};
export const lacks = (page, network) => page.may ? NEEDS[network].filter(p => !page.may.includes(p)) : [];

/* AUTOPOST = facebook,instagram — one of them, both, or "on" for both. Anything else means off. */
export function switchedOn(e) {
  const v = String(env(e, "AUTOPOST", "")).toLowerCase();
  if (/^\s*(on|yes|true|all|both|1)\s*$/.test(v)) return NETWORKS.slice();
  return NETWORKS.filter(n => new RegExp("(^|[^a-z])" + n + "([^a-z]|$)").test(v));
}
