# Vannatamil News — deploy and run

Everything needed to go live. About 15 minutes.

---

## What you have

| File | Where it goes | What it does |
|---|---|---|
| `public/index.html` | your web root | the whole site + the admin panel |
| `netlify/functions/feed.mjs` | Netlify functions | pulls YouTube / Facebook / Instagram |
| `netlify/functions/share.mjs` | Netlify functions | headline and photo for shared stories |
| `netlify/functions/connect.mjs` | Netlify functions | lets the newsroom's owner connect Facebook and Instagram on the Settings page |
| `netlify/functions/autopost*.mjs` | Netlify functions | posts new YouTube videos to Facebook and Instagram, once they are connected |
| `supabase/newsroom.sql` | Supabase → SQL Editor, only in a new project | the newsroom database with all its rules |
| `supabase/save-netlify-feed.sql` | Supabase → SQL Editor, once | saves those posts in the database |
| `supabase/functions/team/index.ts` | Supabase → Edge Functions → `team` | adds people and resets passwords from the Team page |
| `SOCIAL-SETUP.md` | — | tokens for the three networks |

The newsroom database is already built, in the organisation **vannatamil Org**:

**Dashboard** → https://supabase.com/dashboard/project/ywqsubzpwccqtlnemizv
**Project URL** → `https://ywqsubzpwccqtlnemizv.supabase.co`

The URL and publishable key are already filled into `index.html`. Nothing to configure.

---

## 1. Put the site up

Drag `index.html` onto **app.netlify.com/drop** and it is live in about ten seconds.
Better, connect a Git repo on Netlify: `netlify.toml` already holds every setting, so
leave the build fields as they are. (On Vercel or Cloudflare Pages there is nothing to
build: leave the build command empty and publish the folder holding `index.html`.)

The address `vannatamil.news` is connected. `README.md`, *Your domain*, says how.

---

## 2. Sign in to the newsroom

1. Open **`yoursite.com/#/admin`** (also linked at the bottom of every page)
2. Sign in with your newsroom email and password

There is no public sign-up. To add a reporter, open **Team**, type their email and
press **Add**: you get a temporary password to send them, and they can change it
from the icon at the top right.

---

## 3. Fill the newsroom

On first login you will see **Import the starter stories**. That copies the
twelve stories currently built into the site into the database, where you can
edit them, rewrite them, or delete them. You don't need them for the site to run:
the channel's videos fill it by themselves, see *The front page keeps itself up to date*.

### Writing a story

**New article** gives you Tamil and English side by side. Only the Tamil headline
is required — leave an English field blank and the Tamil shows in both modes.

- **Body** — leave a blank line between paragraphs. `**two stars**` make text bold, `*one star*` italic.
- **Lead image** — Upload. Up to 10 MB, stored in your own Supabase bucket.
- **YouTube video** — paste the link, or just the video ID. The player appears under the story.
- **Unsaved text** is kept on that device: if the tab closes or the save fails, it comes back.
- **Make this the lead** — puts it top-left on the front page for 24 hours, whatever else comes in. Only one at a time;
  setting a new one clears the old.
- **Save as draft** — readers cannot see it. Not "hidden by CSS": the database refuses to serve it.
- **Publish now** — live immediately. On a story that is already live the buttons read
  **Save changes** and **Take off the site**.

### The front page keeps itself up to date

Nobody has to arrange anything. A video uploaded on YouTube is on the site within about five minutes:

- **The main story** is always the newest news video, or an article written after it. A Short or a recorded
  live stream leads only if there has been no ordinary video in the six hours before it.
- **The sections** sort themselves: the words in a video's headline decide whether it goes to Tamil Nadu, District,
  Business, Technology, Sports or Entertainment. The lists of words stand in `public/index.html` under `SECTIONS`.
- **A page that is open** looks for news every ten minutes, and when somebody comes back to it.
- The guides built into the site (ration card, UPI and the like) stay in their sections. The five built-in news reports of
  September 2026 are only found by the search. They come back to the front page only if there is no news at all,
  because neither the feed nor the database can be reached.

**Settings** holds the e-paper and a pinned live stream, so you never have to edit HTML
to change them. For the e-paper, paste the PDF's link (Supabase Storage, or Google Drive
shared with "Anyone with the link"):

- Leave the date alone and a new PDF gets today's date.
- When the date changes, the edition before it moves to **Back issues** on the e-paper
  page by itself. The same date means you corrected the link, so nothing is filed.
- Up to 60 back issues are kept, and each has a **Remove** button here.

**Ads** — the wide banner (970 × 250) stands between the stories, never above the news: on the front page below
*Video news*, on section pages below the main stories, on a story's page below the article. The sidebar ad (300 × 250)
stands beside the stories. While a space is empty, the site offers it for sale instead.

- A picture in another shape opens in the **picture editor** first: keep it whole, or choose a frame, drag it and zoom.
  An empty white margin around it is cut off by itself. **Save and show on the site** puts it there.
- **Edit picture** opens it again later, from the original that was uploaded, so nothing gets blurred.
- A slim banner, six times as wide as it is high or more (728 × 90, for example), fills the row from edge to edge. A taller
  one stands in the middle of the row, on a soft copy of its own colours. About 2000 pixels in width look sharp everywhere.

---

## 4. Connect the social wall

Your YouTube videos appear as soon as the site is deployed, with no keys at all. Add the free
YouTube key soon: it brings the full back catalogue, and YouTube's public feed has been
unreliable since December 2026 (`SOCIAL-SETUP.md`, part 3).

Facebook and Instagram are connected on the website itself: **Newsroom → Settings → Facebook and
Instagram → Connect with Facebook**. Only the owner of the newsroom can do it, and what is needed the first
time stands beside the button. It shows the posts of both on the site and posts new videos to both.

`index.html` already points at `/api/feed`. Skip the connector entirely and the
site still works — the wall shows saved posts, or follow cards if there are none.

Every post is also kept for good in the database, by the timer that
`supabase/save-netlify-feed.sql` set up there.

---

## How the security actually works

The key in `index.html` is the **publishable** key. It is designed to be public;
every Supabase site ships one. What protects your data is row level security
inside Postgres:

| Who | Can do |
|---|---|
| Any visitor | read published articles, saved social posts and settings. Nothing else. |
| Signed-in staff | read drafts, create, edit, delete, upload images |
| The owner (god admin) | all of that, the whole team, and connecting Facebook and Instagram |
| Anyone not on the allow-list | cannot even create an account |

These rules were tested, not assumed: a visitor gets the published row but not the
draft, and cannot write, see the team list or make an account; an editor cannot
change anybody's role, including their own.

**Never put the `service_role` key in `index.html`.** It bypasses every rule
above. It belongs only in server-side environment variables.

Three things worth knowing:

- The key for the Facebook Page and Instagram is kept in the site's own store at Netlify. No visitor, no member of the
  team and not even the Settings page can read it back.
- Passwords are handled by Supabase Auth and never touch the page beyond the login form.
- A signed-in session is stored in the browser and refreshes itself. Sign out on shared computers.

---

## If something looks wrong

Add **`?debug=1`** to any URL. A panel appears bottom-left showing whether the
newsroom is reachable, how many articles it returned, who is signed in, and the
state of each social network.

| Symptom | Cause |
|---|---|
| News of September 2026 on the front page | Neither YouTube nor the database answered, so the site fell back to its built-in copy. Check `?debug=1`. |
| A video stands in the wrong section | Its headline has none of the words the site knows for the right one. Add the word to `SECTIONS` in `public/index.html`. |
| "Can't reach the newsroom database" | The Supabase project is probably paused. Open the dashboard and press **Resume project**. |
| Social posts line on the newsroom page is red | The last copy from Netlify failed; the reason is shown next to it. It tries again every 15 minutes. |
| "Automatic posting" line on the newsroom page | Facebook or Instagram refused. The line says why and what to do; the steps are on the Settings page. |
| Signed in but cannot publish | Your address is not on the allow-list, or the profile row says `viewer`. |
| Red "Failed to load resource" lines for `supabase.co` in the browser console | The Supabase project is paused. The browser writes these itself; they stop once the project is resumed. |
| Social wall empty | Connector not deployed yet, or a token expired. Not an error — it shows follow cards. |

---

## Costs

Free. Supabase free tier gives 500 MB of database and 1 GB of file storage —
several thousand articles and a few thousand images. Netlify's free tier covers
the traffic. The only thing that ever costs money is a domain renewal.

Supabase pauses a free project after about a week with little activity, and a free
account can have only two active projects at a time. A paused project can be resumed
for 90 days, so do not leave it longer than that. Paid projects are never paused.
