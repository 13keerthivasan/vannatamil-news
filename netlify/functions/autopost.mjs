/* ────────────────────────────────────────────────────────────────────────────
   VANNATAMIL NEWS — a new YouTube video goes to Facebook and Instagram by itself

   Every 15 minutes this looks at the channel. A new video that nobody has put there by hand is sent
     · to the Facebook Page: its title and the YouTube link (Facebook adds the picture)
     · to Instagram: its thumbnail, with the title and the short link in the caption
   The video file itself cannot be sent: YouTube does not let programs download videos.

   The channel switches it on itself: Newsroom → Settings → Facebook and Instagram (see connect.mjs).

   ENVIRONMENT VARIABLES do the same for whoever prefers them; what the newsroom saved wins
     AUTOPOST   facebook,instagram     which ones to post to. Not set: nothing is ever posted.
     FB_TOKEN   the business's permanent key, with permission to post — see SOCIAL-SETUP.md, parts 4 and 7

   Netlify runs this on the published site only, never on a preview. To start it by hand:
   Netlify → Functions → autopost → Run now.
   ──────────────────────────────────────────────────────────────────────────── */
import { getStore } from "@netlify/blobs";
import { autopost } from "../lib/autopost.mjs";
import { recall } from "../lib/keep.mjs";
import { linked } from "../lib/link.mjs";

export default async () => {
  const r = await autopost(await linked(process.env), getStore({ name: "autopost", consistency: "strong" }), { saved: () => recall("youtube") });
  console.log("autopost:", JSON.stringify(r));
};
export const config = { schedule: "4,19,34,49 * * * *" };
