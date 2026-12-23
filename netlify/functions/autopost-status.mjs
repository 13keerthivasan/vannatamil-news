/* What automatic posting is doing, for the Settings page of the newsroom: /api/autopost
   Says whether it is on, which account it posts to and the last post. Never an id, a token or an error text. */
import { getStore } from "@netlify/blobs";
import { status } from "../lib/autopost.mjs";
import { linked } from "../lib/link.mjs";

export default async () => Response.json(
  await status(await linked(process.env), getStore({ name: "autopost", consistency: "strong" })),
  { headers: { "cache-control": "public, max-age=0, s-maxage=30" } });
export const config = { path: "/api/autopost" };
