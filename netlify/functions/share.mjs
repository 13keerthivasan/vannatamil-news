/* ── NETLIFY ─────────────────────────────────────────────────────────────
   Save as:  netlify/functions/share.mjs
   Live at:  https://your-site.netlify.app/s/<story>

   WHY THIS FILE EXISTS
   Story pages live after a # in the address, and Facebook and WhatsApp drop
   everything after the #. A shared story arrived as the home page, with the
   home page's title. This gives every story a plain address that carries its
   own headline and photo, then sends the reader straight on to the story.
   ──────────────────────────────────────────────────────────────────── */

/* the same two values as CONFIG.supabase in public/index.html — both are public */
const SB_URL = "https://lzqworlvhufxjzucpzzz.supabase.co";
const SB_KEY = "sb_publishable_nG9HOIHkjdAkR8_QWUypdg_oWOxwErx";
const SITE = "Vannatamil News";
const ABOUT = "வண்ணதமிழ் நியூஸ் — தமிழ்நாடு, மாவட்டம், வணிகம், தொழில்நுட்பம், விளையாட்டு, சினிமா செய்திகள்.";

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function story(slug) {
  const res = await fetch(SB_URL + "/rest/v1/articles?select=title_ta,title_en,dek_ta,dek_en,hero_url,video_id"
    + "&status=eq.published&limit=1&slug=eq." + encodeURIComponent(slug),
    { headers: { apikey: SB_KEY }, signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return (await res.json())[0] || null;
}

export default async (request) => {
  const url = new URL(request.url);
  let slug = url.pathname.replace(/^\/s\//, "").replace(/\/+$/, "");
  try { slug = decodeURIComponent(slug); } catch (_) {}

  let a = null, answered = true;
  try { a = await story(slug); } catch (_) { answered = false; }   /* the reader still gets passed on */

  const id = encodeURIComponent(slug);
  const to = url.origin + "/#/story/" + id, self = url.origin + "/s/" + id;
  const title = (a && (a.title_ta || a.title_en)) || SITE, about = (a && (a.dek_ta || a.dek_en)) || ABOUT;
  /* older rows may hold a whole YouTube link instead of the video id */
  const vid = ((a && a.video_id || "").match(/(?:^|youtu\.be\/|[?&]v=|\/(?:live|shorts|embed|v)\/)([\w-]{11})(?![\w-])/) || [])[1];
  const image = a && /^https:\/\//.test(a.hero_url || "") ? a.hero_url
    : vid ? "https://i.ytimg.com/vi/" + vid + "/hqdefault.jpg"
    : url.origin + "/logo.png";

  const html = `<!doctype html>
<html lang="ta"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${SITE}</title>
<meta name="description" content="${esc(about)}">
<meta name="robots" content="noindex">
<meta property="og:type" content="article">
<meta property="og:site_name" content="${SITE}">
<meta property="og:locale" content="ta_IN">
<meta property="og:url" content="${esc(self)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(about)}">
<meta property="og:image" content="${esc(image)}">
<meta name="twitter:card" content="summary_large_image">
<script>location.replace(${JSON.stringify(to).replace(/</g, "\\u003c")})</script>
</head><body><p><a href="${esc(to)}">${esc(title)}</a></p></body></html>`;

  return new Response(html, { status: 200, headers: {
    "content-type": "text/html; charset=utf-8",
    "cache-control": answered && a ? "public, max-age=60, s-maxage=600" : "public, max-age=0, s-maxage=30"
  } });
};
export const config = { path: "/s/:slug" };
