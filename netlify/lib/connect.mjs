/* The work behind netlify/functions/connect.mjs, kept apart from Netlify so that it can be tested. */
import { META_APP, NETWORKS, SUPABASE, env, forgetPages, graph, lacks, pageOf, scrub, switchedOn } from "./common.mjs";
import { autopost, reason, status } from "./autopost.mjs";
import { linked, read, write } from "./link.mjs";

/* Only the newsroom's owner may connect or change this. The database itself answers who is asking:
   it checks the sign-in and knows the roles (is_god in supabase/newsroom.sql). "" means: yes, the owner. */
export async function stranger(jwt) {
  if (String(jwt || "").split(".").length !== 3) return "signin";
  let r, yes = null;
  try {
    r = await fetch(SUPABASE.url + "/rest/v1/rpc/is_god", { method: "POST", body: "{}", signal: AbortSignal.timeout(8000),
      headers: { apikey: SUPABASE.key, authorization: "Bearer " + jwt, "content-type": "application/json" } });
    yes = await r.json().catch(() => null);
  } catch (_) { return "database"; }
  if (r.status === 401 || r.status === 403) return "signin";
  if (!r.ok) return "database";
  return yes === true ? "" : "owner";
}

/* What comes back from Facebook's window mostly ends after an hour or two. With the app's secret, a server may change
   it for one that lasts, and the Page's own key taken from that one has no end of its own. right() asks Meta whether
   a secret is the right one and throws if not. */
const app = (e, secret, more) => graph({ ...e, FB_TOKEN: "" }, "GET", "/oauth/access_token", { client_id: env(e, "FB_APP_ID", META_APP), client_secret: secret, ...more })
  .catch(err => { throw err.code === 101 || /client secret/i.test(err.message) ? Object.assign(err, { code: "badsecret" }) : err; });
const right = (e, secret) => app(e, secret, { grant_type: "client_credentials" });
const lasting = async (e, secret, key) => (await app(e, secret, { grant_type: "fb_exchange_token", fb_exchange_token: key })).access_token || key;
const hex = s => (String(s || "").replace(/[\s"'`]+/g, "").match(/^[0-9a-f]{32}$/i) || [""])[0];

/* e: Netlify's variables. link: the store with the key. posts: automatic posting's own store.
   Answers [HTTP status, body, a line for the log]: neither the body nor the line ever holds a key. */
export async function connect(e, jwt, ask, link, posts, now = Date.now()) {
  const who = await stranger(jwt);
  if (who) return [who === "signin" ? 401 : who === "owner" ? 403 : 502, { error: who }];
  const at = new Date(now).toISOString();
  let was = await read(link, true) || {};
  const only = list => NETWORKS.filter(n => list.includes(n));
  const save = value => write(was = { ...was, ...value, at }, link);
  const answer = async extra => [200, { ok: true, ...extra, ...(await status(await linked(e, link), posts)) }];

  const refuse = (err, login) => {
    const why = reason(err);
    return [why === "network" ? 502 : 400, why === "video" ? { error: "other", text: scrub(err.message).slice(0, 300) } : { error: login && why === "notpage" ? "nopage" : why }];
  };

  /* the app's secret, pasted once. Meta says at once whether it is the right one. */
  if (ask.action === "secret") {
    const secret = hex(ask.secret);
    if (!secret) return [400, { error: "badsecret" }];
    try { await right(e, secret); } catch (err) { return refuse(err); }
    await save({ secret });
    return answer();
  }

  /* "login": somebody said yes in Facebook's own window, and what comes back speaks for that person. The site takes
     only the Page's own key from it and forgets the rest. "connect": a permanent key, made at Meta and pasted. */
  if (ask.action === "login" || ask.action === "connect") {
    const login = ask.action === "login", said = String(ask.key || "");
    /* people copy more than the key: quotes, line breaks, the word in front of it */
    let key = login ? (said.match(/^[\w.|~+/=-]{30,2000}$/) || [])[0]
      : (said.replace(/[\s"'`]+/g, "").match(/^(?:FB_TOKEN|[Bb]earer|[:=])*(EAA[\w-]{30,1500})[.,;]*$/) || [])[1];
    if (!key) return [400, { error: login ? "nologin" : "badkey" }];
    const secret = !login ? "" : ask.secret ? hex(ask.secret) : was.secret || env(e, "FB_APP_SECRET", "");
    if (login && ask.secret && !secret) return [400, { error: "badsecret" }];
    let page;
    const note = () => login ? "Facebook sent " + (ask.long ? "a lasting" : "only a short") + " key; app secret " + (secret ? "used" : "not there") + "; the Page's key ends " + (page ? page.ends || "never" : "?") : "";
    forgetPages();                                  /* perhaps something was put right at Meta a minute ago */
    try {
      if (login && ask.secret) { await right(e, secret); await save({ secret }); }      /* it stays, whatever comes next */
      if (secret) key = await lasting(e, secret, key);
      page = await pageOf({ ...e, FB_TOKEN: key });
      if (login) page = await pageOf({ ...e, FB_TOKEN: key = page.token });
      if (login) forgetPages();                     /* the person's own key ends here */
      if (page.short) return [400, { error: login && !secret ? "short" : "expires" }, note()];
      if (login && !secret && !page.sure) return [502, { error: "network" }, note()];      /* it may end within the hour, and Meta doesn't say */
    } catch (err) {
      /* a new secret was made at Meta since: the newsroom asks for it */
      if (err.code === "badsecret" && was.secret && !ask.secret) await save({ secret: "" });
      return [...refuse(err, login), note()];
    }
    const missing = [...new Set(NETWORKS.flatMap(n => lacks(page, n)))];
    const names = { facebook: page.name, instagram: page.ig ? "@" + page.ig.username : "" };
    const post = Array.isArray(ask.post) ? only(ask.post) : NETWORKS.slice();
    await save({ key, post, names });
    /* the first look, without videos: the Settings page can say at once whether everything is in place */
    await autopost({ ...e, FB_TOKEN: key, AUTOPOST: post.join(",") }, posts, { now, videos: [], log() {} });
    return [...await answer({ missing }), note()];
  }

  if (ask.action === "post" && NETWORKS.includes(ask.network)) {
    const have = await linked(e, link), on = switchedOn(have).filter(n => n !== ask.network);
    if (ask.on) on.push(ask.network);
    const post = only(on);
    await save({ post });
    await autopost({ ...have, AUTOPOST: post.join(",") }, posts, { now, videos: [], log() {} });
    return answer();
  }

  if (ask.action === "disconnect") {
    await save({ key: "", secret: "", post: [], names: null });
    for (const n of NETWORKS) { await posts.delete("on/" + n); await posts.delete("last/" + n); }
    return answer();
  }
  return [400, { error: "other", text: "unknown action" }];
}
