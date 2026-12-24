/* Facebook and Instagram, connected by the channel itself: Newsroom → Settings → Facebook and Instagram.
   What is saved there wins over Netlify's variables FB_TOKEN and AUTOPOST, and it applies at once, without a
   new deploy. It lies in Netlify's own store, which only this site's functions can open:
     key    the Page's or the business's key, or "" after "Disconnect"
     secret the secret of the channel's app at Meta: with it a key from Facebook's window lasts (connect.mjs)
     post   the networks that new videos go to, e.g. ["facebook","instagram"]
     names  the Page and the account the key was accepted for
   No answer of this site ever contains the key or the secret. */
const FILE = "social";
const box = async () => (await import("@netlify/blobs")).getStore({ name: "channel", consistency: "strong" });
const soon = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("the store did not answer")), ms))]);

let LAST = null;                                  /* for the rare moment in which the store does not answer */
export async function read(store, strict) {
  try { return LAST = await soon((store || await box()).get(FILE, { type: "json" }), 3000); }
  catch (err) { if (strict) throw err; return LAST; }
}
export async function write(value, store) {
  await soon((store || await box()).setJSON(FILE, value), 5000);
  LAST = value;
}

/* the settings everything else works with: Netlify's variables, and on top of them what the channel saved */
export async function linked(e, store) {
  const x = await read(store);
  if (!x) return e;
  const out = { ...e };
  if (typeof x.key === "string") out.FB_TOKEN = x.key;
  if (x.secret) out.FB_APP_SECRET = x.secret;
  if (Array.isArray(x.post)) out.AUTOPOST = x.post.join(",");
  if (x.names) out.NAMES = x.names;
  return out;
}
