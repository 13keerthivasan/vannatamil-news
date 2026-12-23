# Social wall — setup

## What works the moment you deploy

Deploy the connector file and your **YouTube videos appear with no setup at all**.
Your channel ID (`UCB1g5SCLVSOKUzPVVkuXOQA`) is built in, and without a key the
connector reads YouTube's public channel feed. That gives the latest 15 uploads.

**Add the free YouTube key first (part 3, five minutes).** Since mid-December 2026 that
public feed often answers "503, unavailable", for every channel on YouTube. The site copes:
it tries two addresses several times and keeps the last good videos. But a new video can
arrive late. With a key it uses YouTube's official API instead.

| You add | You get |
|---|---|
| nothing | latest 15 YouTube videos |
| `YT_API_KEY` | **every** video you have ever uploaded (up to 200, raise with `YT_MAX`), without gaps |
| `FB_TOKEN` | your Facebook and Instagram posts as well |
| `AUTOPOST` | new YouTube videos posted to Facebook and Instagram by themselves (part 7) |

The site already points at `/api/feed`, so there is nothing to change in `index.html`.

Three networks, one endpoint, no tokens in the website.

```
Instagram ─┐
Facebook  ─┼──► your connector (server) ──► /api/feed ──► index.html
YouTube   ─┘        tokens live here          public JSON      social wall
```

Every 15 minutes Supabase saves a copy of the same JSON
(`supabase/save-netlify-feed.sql`), so posts stay on the site after the networks
stop listing them.

The website only ever receives finished JSON. Tokens sit in environment
variables on the host, where no visitor can read them. This is the part the old
site got wrong — its Facebook token was in the page source, which is both why it
expired unnoticed and why anyone could have copied it.

---

## 1. Deploy the connector

It is already in place for Netlify, at `netlify/functions/feed.mjs`.

There is nothing to set up. Deploy and open `https://yoursite/api/feed` — you should
get JSON.

---

## 2. Environment variables

Set these in your host's dashboard, **not** in the repo.

| Variable | Value | Required |
|---|---|---|
| `YT_API_KEY` | YouTube Data API v3 key (part 3) | recommended |
| `YT_CHANNEL_ID` | already set to your channel | no |
| `FB_TOKEN` | long-lived **Page** token (part 4) | for Facebook and Instagram |
| `AUTOPOST` | `facebook,instagram` — post new videos there (part 7) | no |
| `FB_PAGE_ID` / `IG_USER_ID` | leave unset — found from `FB_TOKEN` | no |
| `IG_TOKEN` | leave unset — reuses `FB_TOKEN`, which is correct | no |
| `GRAPH_VERSION` | default `v23.0`. Bump if Meta deprecates it | no |
| `YT_MAX` / `IG_MAX` / `FB_MAX` | how far back to go: default 200 / 120 / 100 | no |
| `CACHE_SECONDS` | default `900` (15 min) | no |
| `ALLOWED_ORIGIN` | leave unset. Only to keep other sites out, once `vannatamil.news` is connected: `https://vannatamil.news` | no |

`index.html` already calls `/api/feed`. There is no website change to make.

---

## 3. YouTube key

1. console.cloud.google.com → new project
2. APIs & Services → Library → enable **YouTube Data API v3**
3. Credentials → Create credentials → API key
4. Restrict it: **HTTP referrers** won't work here because the call is
   server-side — restrict by **API** (YouTube Data API v3 only) instead
5. Netlify → **Project configuration → Environment variables** → `YT_API_KEY` = the key,
   then **Deploys → Trigger deploy**

With a key, the connector walks your whole uploads playlist 50 videos at a
time. Each page costs 1 quota unit, so 200 videos is 4 units per refresh — about
500 a day, automatic posting included, against a free allowance of 10,000. Deleted and
private uploads are skipped automatically.

---

## 4. Facebook Page token that doesn't expire

This is the step that broke last time. A *user* token dies in 60 days. A **Page**
token derived from a long-lived user token has no expiry of its own.

1. developers.facebook.com → **My Apps** → Create App → type **Business**
2. Add the **Facebook Login** product
3. Open **Graph API Explorer**, pick your app, and request these permissions:
   - to show your posts on the site: `pages_show_list`, `pages_read_engagement`, `instagram_basic`
   - to post new videos (part 7): `pages_manage_posts`, `instagram_content_publish`
   - if the Page is managed in Business Suite / a business portfolio: `business_management`,
     `ads_read`, `ads_management`. Without them the list in step 6 can come back empty, or
     Instagram can refuse to post.

   Ask for all of them at once: adding one later means making a new token.
4. Generate the short-lived **User** token and copy it
5. Exchange it for a long-lived user token — run this yourself, never in a browser tab:

```bash
curl -s "https://graph.facebook.com/v23.0/oauth/access_token\
?grant_type=fb_exchange_token\
&client_id=YOUR_APP_ID\
&client_secret=YOUR_APP_SECRET\
&fb_exchange_token=SHORT_LIVED_USER_TOKEN"
```

6. Use that long-lived user token to fetch the **Page** token:

```bash
curl -s "https://graph.facebook.com/v23.0/me/accounts\
?fields=id,name,access_token\
&access_token=LONG_LIVED_USER_TOKEN"
```

Take `access_token` for the Vannatamil News page. **That** is `FB_TOKEN`. Enter it in
Netlify only: never in a chat, in GitHub or in `index.html`.

7. Confirm it never expires:

```bash
curl -s "https://graph.facebook.com/v23.0/debug_token\
?input_token=PAGE_TOKEN\
&access_token=APP_ID|APP_SECRET"
```

You want `"type":"PAGE"`, `"expires_at":0`, `"is_valid":true`.
If `expires_at` is anything other than `0`, you exchanged the wrong token — redo step 5.

**It can still be invalidated** by: changing the Facebook password, removing the
app, or losing the Page admin role. Set a calendar reminder to open
`/api/feed?` once a quarter and check all three sources still say `"ok":true`.

---

## 5. Instagram

Instagram **Basic Display API was shut down on 4 December 2024**. Personal
accounts have no API at all now. You need a Business or Creator account linked
to the Facebook Page — you confirmed yours already is.

There is nothing to look up: the Page token knows which Instagram account is linked
to the Page, and the connector asks it.

### App Review — not needed

Meta grants **Standard Access to every permission automatically**, and Standard
Access covers anyone with a role on the app. You are the app's admin, and the
connector fetches with your own Page token on the server — visitors to the site
never log in to Facebook or authorise anything. So there is nothing to submit
and nothing to wait for.

Apps of type Business have no Development/Live switch. If your app does show an
**App Mode** switch, set it to **Live** before using part 7: what an app posts while
it is in Development mode can only be seen by people with a role on that app.

App Review (Advanced Access) only matters for apps that ask *other people* to
connect *their* accounts. This one doesn't.

---

## 6. Checking it works

Add `?debug=1` to any page on the site. A small panel appears bottom-left
showing the endpoint and the live state of each network.

You can also hit the endpoint directly:

```bash
curl -s https://vannatamilnews.netlify.app/api/feed | head -c 400
```

Healthy response starts:

```json
{"ok":true,"updated":"…","sources":{"youtube":{"ok":true,"count":12},
"facebook":{"ok":true,"count":12},"instagram":{"ok":true,"count":12}},"posts":[…
```

---

## 7. New videos on Facebook and Instagram, by themselves

You upload to YouTube as usual. Everything else follows within about 30 minutes:

| Where | What appears |
|---|---|
| Website | the video itself, playing from YouTube. This already works, there is nothing to switch on. |
| Facebook Page | the title with the YouTube link; Facebook adds the picture |
| Instagram | the thumbnail as a photo, with the title and the short YouTube link in the caption |

The video file itself cannot be passed on: YouTube does not let programs download videos
(its Developer Policies, III.E.1). To have the video itself on Facebook and Instagram, upload
the file there as well, for example with Meta Business Suite, which posts to both at once.
A link in an Instagram caption cannot be tapped, so put the channel's address in the profile.

### Switch it on

0. Add the YouTube key (part 3) if you have not. Without it, new videos are noticed late
   whenever YouTube's public feed is down.
1. Make the Page token as in part 4, **with the two posting permissions**.
2. Netlify → **Project configuration → Environment variables → Add a variable**, twice:
   - `FB_TOKEN` = the Page token (tick *Contains secret values*)
   - `AUTOPOST` = `facebook,instagram` (or only one of them)
3. **Deploys → Trigger deploy**. Netlify gives new values to the functions only then.
4. Within 15 minutes **Newsroom → Settings → Automatic posting** shows the Page and the
   Instagram account it found. To skip the wait: Netlify → **Functions → autopost → Run now**.
5. Upload a video and watch it arrive.

To stop it, delete `AUTOPOST` and trigger a deploy again.

### What it does and does not do

- It looks at the channel every 15 minutes. Videos from before it was switched on are never sent,
  nor anything older than 12 hours.
- At most 3 videos go to Facebook and 2 to Instagram per look; the rest follow 15 minutes later.
- It looks at the Page and the account first. A video you shared by hand is not posted again, and a
  post you delete stays deleted.
- On the website's social wall, posts that only pass on a video are left out, so the same video does
  not show up three times.
- It needs Netlify (a timer and a small store). On another host the rest of the site works without it.

### If a red line appears on the Settings page

| It says | What to do |
|---|---|
| FB_TOKEN is missing | Step 2, then step 3. |
| … is a personal token | You copied the *user* token. Take the Page's own from part 4, step 6. |
| No Instagram account is linked | Facebook Page → Settings → Linked accounts → Instagram. The account has to be a Business or Creator account. |
| Facebook no longer accepts the token | The password or your role on the Page changed. Make a new token (part 4). |
| The token isn't allowed to post | A posting permission is missing. Make a new token with all of them (part 4, step 3). |
| Facebook is blocking posts | Open the Page: Facebook says there what it wants, for example that you confirm who you are ("Page Publishing Authorization"). |
| It hasn't run for over an hour | Netlify → Functions → autopost → look at the log. |

Everything else it says sorts itself out at the next look.

---

## How it behaves when something breaks

This was designed around the failure you already hit.

| What happens | What visitors see |
|---|---|
| The Facebook token dies | YouTube posts still show, and the older Facebook and Instagram posts saved in Supabase. |
| A network fails, for a minute or for hours | Its last good posts, kept in Netlify's own store, and another try every minute. |
| The YouTube key stops working | The latest 15 videos from the public feed, plus the older ones it had. `?debug=1` says why. |
| All three fail | The posts saved in Supabase, or a clean "follow us" panel. **Never** a raw API error. |
| Connector not deployed yet | Same follow panel. The site works normally. |
| Endpoint slow or down | Last CDN-cached copy serves for up to 24 hours. |

Errors are written to the browser console for you, and every token string is
stripped from them before they leave the server — a leaked token in an error
message is how these things get abused.

---

## Cost

Free at this traffic level. The endpoint is cached for 15
minutes at the CDN, so a thousand visitors trigger roughly four upstream calls
an hour, not a thousand.
