/* The work behind netlify/functions/connect.mjs, kept apart from Netlify so that it can be tested. */
import { NETWORKS, SUPABASE, forgetPages, lacks, pageOf, scrub, switchedOn } from "./common.mjs";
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

/* e: Netlify's variables. link: the store with the key. posts: automatic posting's own store.
   Answers [HTTP status, body]. */
export async function connect(e, jwt, ask, link, posts, now = Date.now()) {
  const who = await stranger(jwt);
  if (who) return [who === "signin" ? 401 : who === "owner" ? 403 : 502, { error: who }];
  const was = await read(link, true) || {}, at = new Date(now).toISOString();
  const only = list => NETWORKS.filter(n => list.includes(n));
  const save = value => write({ ...was, ...value, at }, link);
  const answer = async extra => [200, { ok: true, ...extra, ...(await status(await linked(e, link), posts)) }];

  /* "login": somebody said yes in Facebook's own window, and what comes back speaks for that person. The site takes
     only the Page's own key from it and forgets the rest. "connect": a permanent key, made at Meta and pasted. */
  if (ask.action === "login" || ask.action === "connect") {
    const login = ask.action === "login", said = String(ask.key || "");
    /* people copy more than the key: quotes, line breaks, the word in front of it */
    let key = login ? (said.match(/^[\w.|~+/=-]{30,2000}$/) || [])[0]
      : (said.replace(/[\s"'`]+/g, "").match(/^(?:FB_TOKEN|[Bb]earer|[:=])*(EAA[\w-]{30,1500})[.,;]*$/) || [])[1];
    if (!key) return [400, { error: login ? "nologin" : "badkey" }];
    let page;
    forgetPages();                                  /* perhaps something was put right at Meta a minute ago */
    try {
      page = await pageOf({ ...e, FB_TOKEN: key });
      if (login) page = await pageOf({ ...e, FB_TOKEN: key = page.token });
      if (login) forgetPages();                     /* the person's own key ends here */
      if (page.short) return [400, { error: "expires" }];
    } catch (err) {
      const why = reason(err);
      return [why === "network" ? 502 : 400, why === "video" ? { error: "other", text: scrub(err.message).slice(0, 300) } : { error: login && why === "notpage" ? "nopage" : why }];
    }
    const missing = [...new Set(NETWORKS.flatMap(n => lacks(page, n)))];
    const names = { facebook: page.name, instagram: page.ig ? "@" + page.ig.username : "" };
    const post = Array.isArray(ask.post) ? only(ask.post) : NETWORKS.slice();
    await save({ key, post, names });
    /* the first look, without videos: the Settings page can say at once whether everything is in place */
    await autopost({ ...e, FB_TOKEN: key, AUTOPOST: post.join(",") }, posts, { now, videos: [], log() {} });
    return answer({ missing });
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
    await save({ key: "", post: [], names: null });
    for (const n of NETWORKS) { await posts.delete("on/" + n); await posts.delete("last/" + n); }
    return answer();
  }
  return [400, { error: "other", text: "unknown action" }];
}
