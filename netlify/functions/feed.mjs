/* ── NETLIFY ─────────────────────────────────────────────────────────────
   Save as:  netlify/functions/feed.mjs
   Env vars: Project configuration → Environment variables
   Live at:  https://vannatamil.news/api/feed
   ──────────────────────────────────────────────────────────────────── */

/* ────────────────────────────────────────────────────────────────────────────
   VANNATAMIL NEWS — social feed connector
   Pulls YouTube uploads, Facebook Page posts and Instagram media, merges them
   into one time-sorted JSON feed, and serves it to the website.

   WHY THIS FILE EXISTS
   Facebook and Instagram access tokens must never appear in page source. Anyone
   could copy one and post as the page. They live here, on the server, as
   environment variables the browser can never read.

   ENVIRONMENT VARIABLES
     YT_CHANNEL_ID    already defaults to your channel — nothing to set
     YT_API_KEY       recommended. With it the videos come from YouTube's official API: your
                      entire back catalogue, and it keeps working when YouTube's public list,
                      which is used without a key (latest 15 uploads), is down.
     FB_TOKEN         not needed: the channel connects Facebook and Instagram itself, in the newsroom's
                      settings (connect.mjs). Set here, the key works too — see SOCIAL-SETUP.md, part 4
     FB_PAGE_ID       optional — only if the key was given several Pages
     IG_USER_ID       optional — found from the token, if Instagram is linked to the Page
     IG_TOKEN         optional — defaults to FB_TOKEN, which is normally correct
     GRAPH_VERSION    optional — default v23.0. Bump when Meta deprecates.
     FEED_LIMIT       optional — floor per network, default 12
     YT_MAX           optional — cap on videos pulled, default 200
     IG_MAX           optional — cap on Instagram posts, default 120
     FB_MAX           optional — cap on Facebook posts, default 100
     CACHE_SECONDS    optional — default 300 (5 min)
     ALLOWED_ORIGIN   optional — default *, set to https://vannatamil.news to lock down
   ──────────────────────────────────────────────────────────────────────────── */

import { env, scrub, get, youtube, shortsOf, videosIn, pageOf, keptFor } from "../lib/common.mjs";
import { remember, recall } from "../lib/keep.mjs";
import { linked } from "../lib/link.mjs";

/* numeric env that respects 0 — `Number(x) || d` would turn a deliberate 0 back into d */
function num(e, k, d) {
  const v = env(e, k, null);
  if (v == null || v === "") return d;
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

async function getJSON(url) {
  const res = await get(url);
  let j = null;
  try { j = await res.json(); } catch (_) {}
  if (!res.ok || (j && j.error)) {
    const m = (j && j.error && (j.error.message || j.error.type)) || "HTTP " + res.status;
    throw new Error(scrub(m));
  }
  return j || {};
}

/* Meta writes 2026-12-24T05:29:09+0000. Safari reads a time zone only as +00:00 or Z. */
const when = t => { const d = Date.parse(String(t || "").replace(/([+-]\d\d)(\d\d)$/, "$1:$2")); return d ? new Date(d).toISOString() : null; };

/* ── Facebook Page posts ─────────────────────────────────────────────────
   Pages through the history up to FB_MAX. No App Review required: Standard
   Access is granted automatically for every permission and covers people who
   hold a role on the app, which is you. */
async function facebook(e, limit, gv) {
  const page = await pageOf(e), tok = page.token, id = page.id;
  const fields = "id,message,story,created_time,permalink_url,full_picture,"
    + "attachments{media_type,url,unshimmed_url,media{image{src}}}";
  const max = Math.max(limit, num(e, "FB_MAX", 100));
  let url = "https://graph.facebook.com/" + gv + "/" + encodeURIComponent(id) + "/posts"
    + "?fields=" + encodeURIComponent(fields)
    + "&limit=50&access_token=" + encodeURIComponent(tok);
  const out = [];
  let guard = 0;
  while (url && out.length < max && guard++ < 12) {
    const j = await getJSON(url);
    for (const p of (j.data || [])) {
      if (!p.permalink_url) continue;
      /* a shared YouTube video (see autopost.mjs): the site shows the video itself, so not a second time */
      if (videosIn(JSON.stringify([p.message, p.attachments])).length) continue;
      const att = (p.attachments && p.attachments.data && p.attachments.data[0]) || null;
      const img = p.full_picture
        || (att && att.media && att.media.image && att.media.image.src) || "";
      const mt = (att && att.media_type) || "";
      out.push({
        id: "fb_" + p.id, source: "facebook",
        type: mt === "video" ? "video" : (img ? "image" : "text"),
        url: p.permalink_url, image: img,
        title: "", text: p.message || "",
        published: when(p.created_time)
      });
    }
    url = (j.paging && j.paging.next) || "";
  }
  return out.slice(0, max);
}

/* ── Instagram media ──────────────────────────────────────────────────────
   Instagram Graph API. Basic Display was retired on 4 Dec 2024, so this needs
   a Business/Creator account linked to the Facebook Page, authenticated with
   the same key.

   No App Review needed here either: your server fetches with your own token,
   so site visitors never authorise the app. Pages through the full media
   history up to IG_MAX. */
async function instagram(e, limit, gv) {
  const own = env(e, "IG_TOKEN"), known = env(e, "IG_USER_ID");
  const page = own && known ? null : await pageOf(e);
  const tok = own || page.token, id = known || (page.ig || {}).id;
  if (!id) throw new Error("the Page has no linked Instagram account, and IG_USER_ID is not set");
  const fields = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,"
    + "children{media_url,media_type,thumbnail_url}";
  const max = Math.max(limit, num(e, "IG_MAX", 120));
  let url = "https://graph.facebook.com/" + gv + "/" + encodeURIComponent(id) + "/media"
    + "?fields=" + encodeURIComponent(fields)
    + "&limit=50&access_token=" + encodeURIComponent(tok);
  const out = [];
  let guard = 0;
  while (url && out.length < max && guard++ < 12) {
    const j = await getJSON(url);
    for (const m of (j.data || [])) {
      if (!m.permalink || videosIn(m.caption).length) continue;      /* same here */
      let img = m.media_type === "VIDEO" ? (m.thumbnail_url || m.media_url) : m.media_url;
      if (m.media_type === "CAROUSEL_ALBUM") {
        const c = (m.children && m.children.data && m.children.data[0]) || null;
        if (c) img = (c.media_type === "VIDEO" ? (c.thumbnail_url || c.media_url) : c.media_url) || img;
      }
      out.push({
        id: "ig_" + m.id, source: "instagram",
        type: m.media_type === "VIDEO" ? "video"
            : (m.media_type === "CAROUSEL_ALBUM" ? "carousel" : "image"),
        url: m.permalink, image: img || "", title: "", text: m.caption || "",
        published: when(m.timestamp)
      });
    }
    url = (j.paging && j.paging.next) || "";
  }
  return out.slice(0, max);
}

/* ── Aggregate ───────────────────────────────────────────────────────────
   Each network is fetched independently. One dead token never takes the
   others down, and the site still gets everything that did work.

   A network that fails is answered with its last good posts, from this function's
   memory or from Netlify's store, and asked again after three minutes. With
   nothing at all to show, it is asked again after one.                       */
let MEM = { at: 0, ttl: 0, shaky: false, body: null };
const GOOD = {};                     /* last good posts from each network */
const RETRY_SECONDS = { posts: 180, none: 60 };

async function buildFeed(e) {
  const limit = Math.max(1, Math.min(50, num(e, "FEED_LIMIT", 12)));
  const gv    = env(e, "GRAPH_VERSION", "v23.0");
  const ttl   = Math.max(0, num(e, "CACHE_SECONDS", 300)) * 1000;

  if (MEM.body && Date.now() - MEM.at < MEM.ttl) return MEM;
  e = await linked(e);                                       /* the key the channel saved in the newsroom */

  const names = ["youtube", "facebook", "instagram"];
  const settled = await Promise.allSettled([
    Promise.all([youtube(e, Math.max(limit, num(e, "YT_MAX", 200))), shortsOf(e)]).then(([list, short]) => {
      for (const p of list) if (short.has(p.videoId)) p.type = "short";
      return list;
    }),
    facebook(e, limit, gv), instagram(e, limit, gv)
  ]);

  const sources = {}, posts = [], seen = new Set(), lists = [];
  let shaky = false;                       /* something that should work did not, just now */
  await Promise.all(settled.map(async (r, i) => {
    const n = names[i];
    let list = null, error = "", warn = "";
    if (r.status === "fulfilled") {
      list = r.value; warn = list.warn || "";
      if (!warn) { GOOD[n] = list; await remember(n, list); }
      else { shaky = true; list = list.concat(GOOD[n] || await recall(n) || []); }      /* the latest 15, then what we had */
    } else {
      error = scrub(r.reason && r.reason.message || r.reason);
      if (!/ not set$/.test(error)) { shaky = true; list = GOOD[n] || await recall(n); }
    }
    lists[i] = { n, list, error, warn };
  }));
  for (const { n, list, error, warn } of lists) {
    if (!list) { sources[n] = { ok: false, error }; continue; }
    let kept = 0;
    for (const p of list) {
      if (seen.has(p.id)) continue;        /* same item returned twice across pages */
      seen.add(p.id); posts.push(p); kept++;
    }
    sources[n] = { ok: true, count: kept, ...(error ? { stale: true, error } : warn ? { stale: true, error: warn } : {}) };
  }

  posts.sort((a, b) => new Date(b.published || 0) - new Date(a.published || 0));
  /* share: tells the page that /s/<story> links work here (netlify/functions/share.mjs) */
  const body = { ok: posts.length > 0, updated: new Date().toISOString(), share: true, sources, posts };
  MEM = { at: Date.now(), ttl: shaky ? Math.min(ttl, (body.ok ? RETRY_SECONDS.posts : RETRY_SECONDS.none) * 1000) : ttl, shaky, body };
  return MEM;
}

async function handleRequest(request, e) {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": env(e, "ALLOWED_ORIGIN", "*"),
    "cache-control": "public, max-age=30, s-maxage=" + RETRY_SECONDS.none,
    ...keptFor(RETRY_SECONDS.none)
  };
  if (request && request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  try {
    const { at, ttl, body } = await buildFeed(e);
    const s = Math.max(1, Math.round((at + ttl - Date.now()) / 1000));        /* what is left of its time, not all of it again */
    /* An answer with posts may be handed out once more while a new one is fetched, so nobody waits; an empty one may not.
       Netlify's own address is read by the database, four times an hour: that one waits for the new list instead. */
    if (body.ok) {
      const old = request && /\.netlify\.app$/i.test(new URL(request.url).hostname) ? 300 : 86400;
      headers["cache-control"] = "public, max-age=" + Math.min(60, s) + ", s-maxage=" + s + ", stale-while-revalidate=" + old;
      Object.assign(headers, keptFor(s, old));
    }
    return new Response(JSON.stringify(body), { status: 200, headers });
  } catch (err) {
    /* always 200 with ok:false — the website falls back cleanly and visitors
       never see an API error the way they did on the old site */
    return new Response(JSON.stringify({
      ok: false, updated: new Date().toISOString(), sources: {}, posts: [],
      error: scrub(err && err.message)
    }), { status: 200, headers });
  }
}

export default async (request) => handleRequest(request, process.env);
export const config = { path: "/api/feed" };
