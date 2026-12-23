/* Shared by the functions in netlify/functions: settings, safe requests, YouTube's uploads, Facebook's API. */

export const CHANNEL = "UCB1g5SCLVSOKUzPVVkuXOQA";
export const NETWORKS = ["facebook", "instagram"];

export const env = (e, k, d) => (e && e[k] != null && e[k] !== "" ? e[k] : d);

/* never let a token reach a log line or an error response */
export function scrub(s) {
  return String(s == null ? "" : s)
    .replace(/\b(access_token|key)=[^&\s"']+/gi, "$1=***")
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

/* A channel's latest 15 uploads from YouTube's public list: no key, nothing to expire. Since December 2026
   it answers "503, unavailable" most of the time, for every channel. Measured from Netlify on the 23rd: one try
   in thirty gets through and takes a twentieth of a second. After that YouTube hands out its cached copy, but
   only to those who say who is asking. So: say it, and ask again in short steps for ms. Every sixth try goes to
   the second address of the same list, in case only the first one is down. */
const NAMED = { "user-agent": "VannatamilNews/1.0 (+https://vannatamilnews.netlify.app)", accept: "application/atom+xml, application/xml;q=0.9" };
export async function youtubeRss(ch, ms = 5500) {
  const list = "https://www.youtube.com/feeds/videos.xml?", began = Date.now();
  const byChannel = list + "channel_id=" + encodeURIComponent(ch), byUploads = list + "playlist_id=" + encodeURIComponent(uploads(ch));
  let why = "", empty = 0;
  for (let n = 1; empty < 2; n++) {
    const res = await fetch(n % 6 ? byChannel : byUploads, { headers: NAMED, signal: AbortSignal.timeout(4000) }).catch(() => null);
    const xml = res ? await res.text().catch(() => "") : "";
    if (res && res.ok) {
      const videos = readRss(xml);
      if (videos.length) return videos;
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
