# Vannatamil News — deploy to Netlify

```
vannatamil-news/
├── netlify.toml                 Netlify settings (don't rename)
├── package.json                 the one add-on the posting timer uses; Netlify installs it
├── package-lock.json
├── public/
│   ├── index.html               the whole website + admin panel
│   └── logo.png                 picture shown when the home page is shared
├── netlify/
│   ├── functions/
│   │   ├── feed.mjs             pulls your YouTube / Instagram / Facebook posts
│   │   ├── share.mjs            gives each story its own headline and photo when shared
│   │   ├── autopost.mjs         timer: posts new YouTube videos to Facebook and Instagram
│   │   └── autopost-status.mjs  tells the newsroom's Settings page how that is going
│   └── lib/                     code the functions share
└── supabase/
    ├── save-netlify-feed.sql    run once: keeps a copy of those posts in Supabase
    └── functions/team/index.ts  the Team page's server part, runs in Supabase
```

Keep this folder structure exactly as it is.

## Deploy (about 10 minutes, no coding)

1. **GitHub** — sign in at github.com → **New repository** → name it
   `vannatamil-news` → Create.
2. On the new repo page click **uploading an existing file**. Unzip this package
   and drag the **contents** of the `vannatamil-news` folder (everything in the list
   above) into the browser. Click **Commit changes**.
3. **Netlify** — app.netlify.com → **Add new site → Import an existing project →
   GitHub** → pick `vannatamil-news`. Netlify reads `netlify.toml` itself, so
   leave every build field as it is → **Deploy**.
4. When it goes green, open `https://<your-site>.netlify.app` — the site is live.
5. Open `https://<your-site>.netlify.app/api/feed` — you should see JSON with
   `"youtube":{"ok":true,...}`. That is your videos arriving, with no keys set.

## Save the posts in Supabase (once)

1. Open the project in the Supabase dashboard. If it says **paused**, press
   **Resume project** and wait until it is ready.
2. **SQL Editor → New query** → paste all of `supabase/save-netlify-feed.sql` → **Run**.
3. The result should say `"ok": true` and how many posts were saved.

From then on the database copies the Netlify feed by itself every 15 minutes, so
older posts stay on the site after YouTube stops listing them. No keys are needed.
The newsroom page shows how many are saved and when it last ran, with a **Copy now** button.
To take one post off the site, tick `hidden` on its row in the `social_posts` table.

## Turn on everything else

Netlify → your project → **Project configuration → Environment variables → Add a variable**,
then **Deploys → Trigger deploy** so the function picks them up:

| Variable | What for |
|---|---|
| `YT_API_KEY` | do this first, it is free: every video you've uploaded, and no gaps when YouTube's public feed is down |
| `FB_TOKEN` | Facebook Page token — shows your Facebook **and** Instagram posts |
| `AUTOPOST` | `facebook,instagram` — new YouTube videos are posted there by themselves |

How to get each value: see `SOCIAL-SETUP.md` (automatic posting is part 7).

## Admin

`https://<your-site>/#/admin` → sign in with your newsroom account. There is no
public sign-up: add people on the **Team** page. More in `DEPLOY.md`.

## Your domain

Until you do this, `vannatamil.news` keeps showing the older site, and this one is
at `vannatamilnews.netlify.app`.

1. Netlify → **Domain management → Add a domain** → `vannatamil.news`, then set the
   DNS records Netlify shows you at your domain registrar. HTTPS is automatic.
2. When it is connected, press **Deploys → Trigger deploy** once. That deploy writes the
   new address into the tags Google, Facebook and WhatsApp read (`netlify.toml` does it).

## Updating later

Edit a file on GitHub (or upload a new `index.html` into `public/`) and commit.
Netlify redeploys on its own within a minute.
