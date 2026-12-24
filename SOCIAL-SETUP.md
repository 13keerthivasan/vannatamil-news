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
| **Connect with Facebook**, in **Newsroom → Settings** (part 4) | your Facebook and Instagram posts as well, and new YouTube videos posted to both by themselves |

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
environment variables, the key for Facebook and Instagram in the site's own store. No visitor can read them. This is the part the old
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
| `FB_TOKEN` | a permanent token. Leave it out: the owner connects Facebook in the newsroom (part 4), and that wins | no |
| `AUTOPOST` | `facebook,instagram`. Leave it out as well: the switches are in the newsroom | no |
| `FB_APP_SECRET` | the secret of the app website1. Leave it out: the owner pastes it in the newsroom | no |
| `FB_PAGE_ID` / `IG_USER_ID` | leave unset — found from `FB_TOKEN` | no |
| `IG_TOKEN` | leave unset: `FB_TOKEN` covers Instagram too | no |
| `GRAPH_VERSION` | default `v23.0`. Bump if Meta deprecates it | no |
| `YT_MAX` / `IG_MAX` / `FB_MAX` | how far back to go: default 200 / 120 / 100 | no |
| `CACHE_SECONDS` | default `300` (5 min): how long the list is kept before YouTube is asked again | no |
| `ALLOWED_ORIGIN` | leave unset. Only to keep other sites out: `https://vannatamil.news` | no |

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

**Website → Newsroom → Settings → Facebook and Instagram → Connect with Facebook.** Only the owner of the
newsroom (the god admin) sees the button. It takes about three minutes. No access to Netlify is needed,
no developer, and nobody handles a token.

Three things are needed at Meta, the first time only. All are in the app **website1**
(developers.facebook.com → My Apps → **website1**), which belongs to the channel:

1. **Facebook Login for Business → Settings → Valid OAuth Redirect URIs**: add the address of the site,
   exactly as the Settings page shows it (`https://vannatamil.news/`, with the stroke at the end), and save.
2. **Publish → Publish.** Until then, only people with a role in the app can see what it posts.
3. **App settings → Basic → App secret → Show**: Facebook asks for the password, then copy the secret, paste it
   into the box on the Settings page and save. What Facebook's window gives ends after an hour or two; with the
   secret, the site's server changes it for a connection that lasts. The secret stays on that server and is never
   shown again. Never put it in a chat, in GitHub or in `index.html`.

Then press the button. Facebook asks on its own page: continue with the account that runs the Page, choose
**Vannatamilnews** and the Instagram account, leave every permission switched on, confirm. The site asks Meta
what it may do now and says at once whether something is missing. It applies immediately.

The site keeps only the Page's own key and forgets the person's. That key has no end of its own, but Meta
takes the person's word for about 90 days at a time, and it stops when that person changes their Facebook
password or loses their role at the Page. The newsroom shows the date from the first day on and speaks up two
weeks before. Then one press on **Connect again** is enough.

**Disconnect** on the same page deletes the key and the app secret from the site.

If Facebook shows an error instead of its question:

| It says | What to do |
|---|---|
| URL blocked, or the domain isn't included in the app's domains | Step 1: the address is missing there, or differs in one character. If the left menu has no **Facebook Login for Business**, add it first: **Add Products → Facebook Login for Business → Set Up**. |
| Invalid scopes | The app lacks a permission: **Use cases → Customize → Permissions and features → Add**. |
| The app isn't available, or isn't active | Step 2, or sign in with an account that has a role in the app. |

If a new app secret is made at Meta (**Reset**), the next **Connect again** asks for the new one.

### Another way: a token that never ends

For those who do not want to depend on one person's account at all. The link stands below the button. This
token belongs to the **website itself**: Meta calls that a "system user". No password change and no change of
staff touches it. It takes about ten minutes.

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

Paste it into the box in the newsroom, choose where new videos go, and press **Connect**.

Enter the token there only: never in a chat, in GitHub or in `index.html`.

If Meta offers this business no token without an end date, take the one for 60 days. The newsroom
then shows its last day on the Settings page from the start, and on its first page for the last two
weeks. A token that ends within three days is a test token and is refused.

**The token stops working only** if someone deletes the system user, revokes the token, or removes the
app. Then the newsroom says so, and step 4 makes a new one.

*For developers:* `FB_TOKEN`, `FB_APP_SECRET` and `AUTOPOST` as environment variables in Netlify work as well. What the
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
curl -s https://vannatamil.news/api/feed | head -c 400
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

1. Connect Facebook and Instagram as in part 4, with the two ticks beside the button set. That is all.
2. Upload a video and watch it arrive.

**Newsroom → Settings → Facebook and Instagram** shows both accounts, when they were last looked at and
the last post. **Switch off** beside each of them stops it at once.

### What it does and does not do

- It looks at the channel every 15 minutes. Videos from before it was switched on are never sent,
  nor anything older than 12 hours.
- A new video waits ten minutes, in case the team puts it there by hand. Live streams go out at once.
- At most 3 videos go to Facebook and 2 to Instagram per look; the rest follow 15 minutes later.
- It looks at the Page and the account first. What is there already is not posted again: a shared YouTube
  link, a video or Reel that was uploaded within ten minutes of YouTube, or one with the same headline.
  A post you delete stays deleted.
- On the website's social wall, a picture or Short that is on two or three networks appears once, with a
  mark for each of them. Posts that only pass on a video are left out.
- It needs Netlify (a timer and a small store). On another host the rest of the site works without it.

### If a red line appears on the Settings page

| It says | What to do |
|---|---|
| There is no connection | Connect again, part 4. |
| The connection doesn't include the Facebook Page | Connect again and choose the Page **Vannatamilnews**. |
| This connection lasts until … | Connect again before that day. |
| No Instagram account came along | Connect again and choose it too. If Facebook does not offer it: Facebook Page → Settings → Linked accounts → Instagram. It has to be a Business or Creator account. |
| Facebook no longer accepts the connection | A password was changed, or the access was withdrawn. Connect again. |
| The connection isn't allowed to post | Connect again and leave every permission switched on. |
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
