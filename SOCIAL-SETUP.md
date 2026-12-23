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
| the token, in **Newsroom → Settings** (part 4) | your Facebook and Instagram posts as well, and new YouTube videos posted to both by themselves |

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

The website only ever receives finished JSON. Tokens stay on the server: the YouTube key in Netlify's
environment variables, the Facebook and Instagram token in the site's own store. No visitor can read them. This is the part the old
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
| `FB_TOKEN` | the business's permanent token. Leave it out: the owner enters it in the newsroom (part 4), and that wins | no |
| `AUTOPOST` | `facebook,instagram`. Leave it out as well: the switches are in the newsroom | no |
| `FB_PAGE_ID` / `IG_USER_ID` | leave unset — found from `FB_TOKEN` | no |
| `IG_TOKEN` | leave unset: `FB_TOKEN` covers Instagram too | no |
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

## 4. Facebook and Instagram: the channel connects them itself

**Website → Newsroom → Settings → Facebook and Instagram.** Only the owner of the newsroom (the god
admin) sees the box. The four steps stand there with links to the right pages at Meta, in Tamil and
English. It takes about ten minutes, once. No access to Netlify is needed, and no developer.

The old site broke because its token belonged to a person and ran out after 60 days. This one belongs
to the **website itself**: Meta calls that a "system user". It never expires, and no password change and
no change of staff touches it. The site uses it only to ask for the Page and the Instagram account; it
finds both by itself.

**Who can do this:** anyone with *full control* of the business "vannatamil" at Meta. To give someone
that right, open business.facebook.com → **Settings → Users → People → Invite people**, type their
e-mail, and choose *Full control*.

The Page **Vannatamilnews** and the Meta app **website1** already belong to that business. The steps:

1. **The app** (developers.facebook.com → My Apps → **website1**)
   - **Use cases → Manage messaging & content on Instagram → Customize → Permissions and features**:
     press **Add** beside `ads_read` and `ads_management`. Meta asks for these two wherever the right to
     a Page comes from a business. The token still cannot touch any advertising, because step 3 gives it
     no ad account.
   - **Publish → Publish.** Until then, only people with a role in the app can see what it posts.
2. **The website's own user** (business.facebook.com → Settings → **Users → System users**) → **Add**:
   name `vannatamil-website`, role *Employee*.
3. **Assign assets**, and nothing beyond these three:
   - Pages → Vannatamilnews → *Content*
   - Instagram accounts → vannatamilnews → *Content*
   - Apps → website1 → *Manage app* (it can take a few minutes until Meta offers it in step 4)
4. **Generate token**: app *website1*, expiry **Never**, and tick
   `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `business_management`,
   `instagram_basic`, `instagram_content_publish`, `ads_read`, `ads_management`.
   Copy the token at once: Meta shows it only this one time.

Paste it into the box in the newsroom, choose where new videos go, and press **Connect**. The site asks
Meta what the token may do and says at once whether something is missing. It applies immediately.

Enter the token there only: never in a chat, in GitHub or in `index.html`.

If Meta offers this business no token without an end date, take the one for 60 days. The newsroom
then shows its last day on the Settings page from the start, and on its first page for the last two
weeks. A token that ends within three days is a test token and is refused.

**The token stops working only** if someone deletes the system user, revokes the token, or removes the
app. Then the newsroom says so, and step 4 makes a new one.

**Disconnect** on the same page deletes the token from the site.

*For developers:* `FB_TOKEN` and `AUTOPOST` as environment variables in Netlify still work. What the
owner saves in the newsroom wins over them, "Disconnect" included.

---

## 5. Instagram

Personal Instagram accounts have no programming access at all since December 2024. It takes a Business or
Creator account that is linked to the Facebook Page; `vannatamilnews` appears as linked. There is
nothing to look up: the key knows which Instagram account belongs to the Page.

**App Review is not needed.** Meta gives every app *Standard Access* to all permissions, and that
covers the Pages and accounts of the business the app belongs to. Visitors to the site never sign in
to Facebook. Review only matters for apps that ask *other people* to connect *their* accounts.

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

1. Connect Facebook and Instagram as in part 4, with the two ticks set. That is all.
2. Upload a video and watch it arrive.

**Newsroom → Settings → Facebook and Instagram** shows both accounts, when they were last looked at and
the last post. **Switch off** beside each of them stops it at once.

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
| There is no token | Connect again, part 4. |
| This token has not been given the Facebook Page | Part 4, step 3. |
| This is a temporary token | Part 4, step 4, with expiry *Never*. |
| This token works only until … | Make a new one before that day and connect it: part 4, step 4. |
| No Instagram account is linked | Facebook Page → Settings → Linked accounts → Instagram. The account has to be a Business or Creator account. |
| Facebook no longer accepts the token | It was revoked, or the system user was deleted. Part 4, step 4. |
| The token isn't allowed to post | A permission is missing. Part 4, step 4, with all eight ticked. |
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
