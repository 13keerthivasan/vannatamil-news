/* ── NETLIFY ─────────────────────────────────────────────────────────────
   Save as:  netlify/functions/connect.mjs
   Live at:  https://your-site.netlify.app/api/connect

   WHY THIS FILE EXISTS
   The channel connects Facebook and Instagram itself, in the newsroom: Settings → Facebook and Instagram.
   The page sends the business's key here, together with the sign-in of the person who pasted it. This checks
   that the person is the newsroom's owner, asks Meta what the key may do, and keeps it in Netlify's own
   store. The key never comes back out: not to the owner, not to a visitor, not into a log.
   ──────────────────────────────────────────────────────────────────── */
import { getStore } from "@netlify/blobs";
import { connect } from "../lib/connect.mjs";
import { scrub } from "../lib/common.mjs";

export default async (request) => {
  const say = (code, body) => Response.json(body, { status: code, headers: { "cache-control": "no-store" } });
  if (request.method !== "POST") return say(405, { error: "other", text: "POST only" });
  let ask = null;
  try { const raw = await request.text(); if (raw.length < 5000) ask = JSON.parse(raw); } catch (_) {}
  if (!ask || typeof ask !== "object") return say(400, { error: "other", text: "not readable" });
  try {
    const strong = name => getStore({ name, consistency: "strong" });
    const jwt = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const [code, body] = await connect(process.env, jwt, ask, strong("channel"), strong("autopost"));
    if (body.error) console.log("connect:", ask.action, "—", body.error);
    return say(code, body);
  } catch (err) {
    console.error("connect:", scrub(err && err.message));
    return say(500, { error: "store" });
  }
};
export const config = { path: "/api/connect" };
