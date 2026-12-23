/* The last good posts of each network, kept in Netlify's own store (Blobs). A function's memory is empty
   again after a few quiet minutes, and YouTube's public list can be down for hours: with this copy the page
   is never left without videos. Where there is no such store, everything works as before. */
const box = async () => (await import("@netlify/blobs")).getStore("feed");
const soon = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms, null))]);
const WRITTEN = {};

export async function remember(network, list) {
  const mark = list.map(p => p.id + p.title).join("\n");
  if (WRITTEN[network] === mark) return;                       /* nothing new since the last time */
  try {
    await soon((await box()).setJSON("good/" + network, { at: new Date().toISOString(), list }), 2500);
    WRITTEN[network] = mark;
  } catch (_) { /* no store here */ }
}

export async function recall(network) {
  try {
    const x = await soon((await box()).get("good/" + network, { type: "json" }), 2500);
    return x && Array.isArray(x.list) && x.list.length ? x.list : null;
  } catch (_) { return null; }
}
