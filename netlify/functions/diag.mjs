/* temporary: how does YouTube's public list answer from here? Removed again before publishing. */
const Q = "https://www.youtube.com/feeds/videos.xml?channel_id=UCB1g5SCLVSOKUzPVVkuXOQA";
const NAMED = { "user-agent": "VannatamilNews/1.0 (+https://vannatamilnews.netlify.app)", accept: "application/atom+xml, application/xml;q=0.9" };
export default async () => {
  const n = { plain: [0, 0], named: [0, 0], fresh: [0, 0] }; let body = "", head = {};
  const t0 = Date.now();
  for (let i = 0; i < 12 && Date.now() - t0 < 8500; i++) for (const k of ["plain", "named", "fresh"]) {
    const r = await fetch(k === "fresh" ? Q + "&n=" + Date.now() : Q, { headers: k === "plain" ? {} : NAMED, signal: AbortSignal.timeout(3000) }).catch(e => ({ status: 0, text: async () => String(e), headers: new Headers() }));
    const x = await r.text(); n[k][r.status === 200 ? 0 : 1]++;
    if (r.status !== 200 && !body) { body = x.slice(0, 260); head = Object.fromEntries([...r.headers].filter(h => /server|retry|content-type|x-/.test(h[0]))); }
  }
  return Response.json({ region: process.env.AWS_REGION, node: process.version, ms: Date.now() - t0, ok_failed: n, body, head });
};
export const config = { path: "/api/diag" };
