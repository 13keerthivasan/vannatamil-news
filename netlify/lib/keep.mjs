/* The last good posts of each network, kept in Netlify's own store (Blobs). A function's memory is empty
   again after a few quiet minutes, and YouTube's public list can be down for hours: with this copy the page
   is never left without videos. Where there is no such store, everything works as before. */
const box = async () => (await import("@netlify/blobs")).getStore("feed");
const soon = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms, null))]);
const WRITTEN = {};

/* A list that says .latest is YouTube's public one, with the newest 15 only. A preview of the site has no key and
   knows nothing else, and it shares this store with the live site: such a list goes in front of the videos kept
   here and never takes their place. */
export async function remember(network, list) {
  const mark = list.map(p => p.id + p.title).join("\n");
  if (WRITTEN[network] === mark) return;                       /* nothing new since the last time */
  try {
    const store = await box(), file = "good/" + network;
    let older = [];
    if (list.latest) {
      const had = await soon(store.get(file, { type: "json" }).then(x => [x && x.list || []]), 2500);
      if (!had) return;                                        /* no answer: leave what is there */
      const now = new Set(list.map(p => p.id));
      older = had[0].filter(p => !now.has(p.id));
    }
    const kept = { at: new Date().toISOString(), list: list.concat(older).slice(0, Math.max(list.length, 200)) };
    if (await soon(store.setJSON(file, kept).then(() => true), 2500)) WRITTEN[network] = mark;
  } catch (_) { /* no store here */ }
}

export async function recall(network) {
  try {
    const x = await soon((await box()).get("good/" + network, { type: "json" }), 2500);
    return x && Array.isArray(x.list) && x.list.length ? x.list : null;
  } catch (_) { return null; }
}
