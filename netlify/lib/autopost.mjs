/* The work behind netlify/functions/autopost.mjs, kept apart from Netlify so that it can be tested. */
import { cut, env, graph, lacks, pageOf, youtube, videosIn, switchedOn, NETWORKS } from "./common.mjs";

const HOURS = 12;                                   /* older news is not worth sending any more */
const TRIES = 5;                                    /* then a video is left alone */
const PAUSE = 8 * 60e3;                             /* before the same video is tried again */
const PER_RUN = { facebook: 3, instagram: 2 };      /* the rest follows 15 minutes later */
const TWIN = 10 * 60e3;                             /* a film put there within ten minutes of YouTube is the same film */
const PATIENCE = 10 * 60e3;                         /* so long the team has time to put a new video there by hand */
const LIVE = /🔴|நேரலை|\blive\b/iu;                 /* a live stream can't wait, and nobody uploads it by hand */
const iso = t => new Date(t).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));
const key = (n, id) => "v/" + n + "/" + id;

/* What went wrong, in one word the newsroom page can explain.
   token, permission, limit, account: nothing will get through, so stop. video, network: only this one. */
export function reason(err) {
  const c = err && err.code;
  if (["notoken", "notpage", "noaccount", "permission", "network", "badsecret"].includes(c)) return c;
  if (c === 190 || c === 102 || c === 463 || c === 467) return "token";
  if (c === 3 || c === 10 || (c >= 200 && c <= 299)) return "permission";
  if (c === 4 || c === 17 || c === 32 || c === 613 || (c === 9 && err.sub === 2207042)) return "limit";
  if (c === 368) return "blocked";
  return c === 1 || c === 2 || /^http5/.test(c) ? "network" : "video";
}
const STOP = ["notoken", "notpage", "noaccount", "token", "permission", "limit", "blocked"];

/* the sharpest thumbnail YouTube has: not every video has the large one */
async function thumbnail(id) {
  for (const f of ["maxresdefault", "sddefault"]) {
    const url = "https://i.ytimg.com/vi/" + id + "/" + f + ".jpg";
    const r = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(3000) }).catch(() => null);
    if (r && r.ok) return url;
  }
  return "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg";
}

/* two titles, compared without hashtags, emojis and punctuation */
const words = s => String(s || "").toLowerCase().replace(/https?:\S+|#\S+/g, " ").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().slice(0, 40);
const alike = (a, b) => { a = words(a); b = words(b); const n = Math.min(a.length, b.length); return n > 14 && a.slice(0, n) === b.slice(0, n); };

/* Which of YouTube's videos are on the account although nothing there points to YouTube? The team puts its Shorts there
   by hand, a minute or two before or after, mostly without a word. So the time decides: one film stands for one video,
   the nearest, and the same title makes a pair of two that are up to half a day apart.
   films: [{ at, url, text }]. Answers a Map of video id → link. */
export function twins(videos, films) {
  const pairs = [], m = new Map(), used = new Set();
  for (const f of films) for (const v of videos) {
    const far = Math.abs(Date.parse(v.published) - f.at), same = alike(v.title, f.text);
    if (far <= TWIN || (same && far <= HOURS * 3600e3)) pairs.push([same ? far - 1e9 : far, v.videoId, f]);
  }
  for (const [, id, f] of pairs.sort((a, b) => a[0] - b[0])) if (!m.has(id) && !used.has(f)) { m.set(id, f.url); used.add(f); }
  return m;
}

/* recent(): what is on the account already. links: Map of video id → link, for posts that point to YouTube, by hand or
   by this job. films: the videos that were put there themselves. */
const NET = {
  facebook: {
    async recent(e) {
      const j = await graph(e, "GET", "/me/posts", { fields: "id,created_time,permalink_url,message,attachments{media_type,url,unshimmed_url}", limit: 50 });
      const links = new Map(), films = [];
      for (const p of j.data || []) {
        const url = p.permalink_url || "https://www.facebook.com/" + p.id, ids = videosIn(JSON.stringify(p)), a = ((p.attachments || {}).data || [])[0] || {};
        for (const v of ids) links.set(v, url);
        if (!ids.length && (/video/.test(a.media_type) || /\/(reel|videos)\//.test(url))) films.push({ at: Date.parse(p.created_time), url, text: p.message });
      }
      return { links, films };
    },
    async post(e, page, v) {
      const r = await graph(e, "POST", "/me/feed", { message: v.title, link: v.url });
      return "https://www.facebook.com/" + r.id;
    }
  },
  instagram: {
    async recent(e, page) {
      const j = await graph(e, "GET", "/" + page.ig.id + "/media", { fields: "id,caption,permalink,media_type,timestamp", limit: 50 });
      const links = new Map(), films = [];
      for (const p of j.data || []) {
        const url = p.permalink || "https://www.instagram.com/", ids = videosIn(p.caption);
        for (const v of ids) links.set(v, url);
        if (!ids.length && p.media_type === "VIDEO") films.push({ at: Date.parse(p.timestamp), url, text: p.caption });
      }
      return { links, films };
    },
    /* Instagram takes a picture from a public address in two steps: prepare, then publish */
    async post(e, page, v) {
      const caption = cut(v.title, 1800) + "\n\n▶️ முழு வீடியோ YouTube-இல்: youtu.be/" + v.videoId;
      const box = await graph(e, "POST", "/" + page.ig.id + "/media", { image_url: await thumbnail(v.videoId), caption, alt_text: cut(v.title, 900) });
      for (let i = 0; ; i++) {
        const s = await graph(e, "GET", "/" + box.id, { fields: "status_code" });
        if (!s.status_code || s.status_code === "FINISHED") break;
        if (s.status_code !== "IN_PROGRESS" || i > 4) throw Object.assign(new Error("Instagram could not use the picture: " + s.status_code), { code: "video" });
        await wait(1500);
      }
      const r = await graph(e, "POST", "/" + page.ig.id + "/media_publish", { creation_id: box.id });
      const p = await graph(e, "GET", "/" + r.id, { fields: "permalink" }, 4000).catch(() => ({}));
      return p.permalink || "https://www.instagram.com/" + (page.ig.username ? page.ig.username + "/" : "");
    }
  }
};

/* One look at the channel. store: Netlify Blobs, which remembers
     on/<network>          since when posting is switched on: nothing older is ever sent
     v/<network>/<video>   what happened to each video, so that none is posted twice
     last/<network>        the latest result, for the newsroom page */
export async function autopost(e, store, opt) {
  const o = Object.assign({ now: Date.now(), ms: 21000, listMs: 8000, log: console.error }, opt);
  const stop = Date.now() + o.ms, on = switchedOn(e);
  /* switched off: forget since when, so that switching it on again does not send what came in between */
  for (const n of NETWORKS) if (!on.includes(n)) await store.delete("on/" + n);
  if (!on.length) return {};

  let videos = o.videos || null;                              /* given: only look at the accounts, see connect.mjs */
  if (!videos) try { videos = await youtube(e, 50, o.listMs); if (videos.warn) o.log("autopost:", videos.warn); }
  catch (err) {
    /* the website may have had more luck in the last few minutes: its copy of the list is as good */
    videos = o.saved ? await o.saved() : null;
    o.log("autopost: YouTube's list did not load,", videos ? "using the website's last copy —" : "trying again in 15 minutes —", err.message);
  }

  const result = {};
  await Promise.all(on.map(async n => {
    const note = { at: iso(o.now), name: "", problem: "", posted: null, until: null };
    try {
      await store.setJSON("on/" + n, { at: iso(o.now) }, { onlyIfNew: true });
      const page = await pageOf(e); note.until = page.until;
      if (n === "instagram" && !page.ig) throw Object.assign(new Error("no Instagram account is linked to the Page"), { code: "noaccount" });
      note.name = n === "facebook" ? page.name : "@" + page.ig.username;
      const lacking = lacks(page, n);
      if (lacking.length) throw Object.assign(new Error("the key lacks " + lacking.join(", ")), { code: "permission" });
      if (videos) await one(n, page, note); else note.problem = "youtube";
    } catch (err) {
      note.problem = reason(err);
      o.log("autopost: " + n + " —", note.problem, "—", err.message);
    }
    const before = await store.get("last/" + n, { type: "json" }).catch(() => null);
    if (!note.posted && before) note.posted = before.posted || null;
    if (!note.name && before) note.name = before.name || "";
    await store.setJSON("last/" + n, note);
    result[n] = note;
  }));
  return result;

  async function one(n, page, note) {
    const me = { ...e, FB_TOKEN: page.token };                 /* from here on, the Page speaks for itself */
    const began = await store.get("on/" + n, { type: "json" });
    const from = Math.max(Date.parse(began && began.at) || o.now, o.now - HOURS * 3600e3);
    const todo = [], ripe = v => o.now - Date.parse(v.published) >= PATIENCE || LIVE.test(v.title);
    for (const v of videos.filter(v => Date.parse(v.published) > from && ripe(v)).reverse()) {      /* oldest first */
      const hit = await store.getWithMetadata(key(n, v.videoId), { type: "json" }), was = hit && hit.data;
      if (!was || (was.state !== "posted" && was.tries < TRIES && o.now - Date.parse(was.at) > PAUSE)) todo.push([v, was, hit && hit.etag]);
    }
    if (!todo.length) return;

    /* Look at the account itself before sending anything. A video that is there already — put there or shared
       by hand, or sent last time although the answer got lost — is not sent again. */
    const { links, films } = await NET[n].recent(me, page), hand = twins(videos.filter(v => !links.has(v.videoId)), films);
    let sent = 0;
    for (const [v, was, etag] of todo) {
      const k = key(n, v.videoId), rec = { state: "sending", at: iso(o.now), tries: (was ? was.tries : 0) + 1, title: v.title };
      /* claim it: if two runs meet ("Run now" while the timer fires), only one of them gets the video */
      const claim = value => store.setJSON(k, value, was ? { onlyIfMatch: etag } : { onlyIfNew: true });
      if (hand.has(v.videoId)) { await claim({ ...rec, state: "posted", hand: true, url: hand.get(v.videoId) }); continue; }
      if (sent >= PER_RUN[n] || Date.now() > stop) continue;
      sent++;
      if (!(await claim(rec)).modified) continue;
      try {
        const url = links.get(v.videoId) || await NET[n].post(me, page, v);
        await store.setJSON(k, { ...rec, state: "posted", url });
        note.posted = { title: v.title, url, at: iso(o.now) };
      } catch (err) {
        const why = reason(err);
        if (STOP.includes(why)) {                                /* not this video's fault: it keeps its turn */
          if (was) await store.setJSON(k, was); else await store.delete(k);
          throw err;
        }
        await store.setJSON(k, { ...rec, state: "failed", why });
        note.problem = why;
        o.log("autopost: " + n + " " + v.videoId + " try " + rec.tries + " —", err.message);
      }
    }
  }
}

/* for the newsroom page: no ids, no tokens, no raw error texts. linked: there is a key to work with. */
export async function status(e, store) {
  const on = switchedOn(e), names = e.NAMES || {}, out = { linked: !!env(e, "FB_TOKEN"), lasting: !!env(e, "FB_APP_SECRET") };
  for (const n of NETWORKS) {
    const l = on.includes(n) ? await store.get("last/" + n, { type: "json" }).catch(() => null) : null;
    out[n] = { on: on.includes(n), checked: l && l.at, name: (l && l.name) || names[n] || "", problem: (l && l.problem) || "", posted: (l && l.posted) || null, until: (l && l.until) || null };
  }
  return out;
}
