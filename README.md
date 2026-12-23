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
│   │   ├── connect.mjs          the button "Connect with Facebook": checks the owner, keeps the Page's key
│   │   ├── autopost.mjs         timer: posts new YouTube videos to Facebook and Instagram
│   │   └── autopost-status.mjs  tells the newsroom's Settings page how that is going
│   └── lib/                     code the functions share
└── supabase/
    ├── newsroom.sql             the newsroom database: only for a new Supabase project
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

## The database (already done)

The site uses the Supabase project `vannatamil-news` in the organisation
**vannatamil Org**. Both setup files have been run there; there is nothing to do.

To move to another Supabase account one day:

1. Create a project there, region **South Asia (Mumbai)**.
2. **SQL Editor → New query** → paste `supabase/newsroom.sql` with the owner's address at
   the end → **Run**. Then the same with `supabase/save-netlify-feed.sql`; its result
   should say `"ok": true` and how many posts were saved.
3. **Edge Functions → Deploy a new function** → name `team` → paste `supabase/functions/team/index.ts`.
4. **Authentication → Users → Add user** → the owner's address and a password, **Auto confirm** ticked.
5. Put the new project's URL and publishable key into `public/index.html` (`CONFIG.supabase`)
   and `netlify/lib/common.mjs` (`SUPABASE`). Stories and pictures move separately.

The database copies the Netlify feed by itself every 15 minutes, so
older posts stay on the site after YouTube stops listing them. No keys are needed.
The newsroom page shows how many are saved and when it last ran, with a **Copy now** button.
To take one post off the site, tick `hidden` on its row in the `social_posts` table.

## Turn on everything else

**YouTube:** Netlify → your project → **Project configuration → Environment variables → Add a
variable** → `YT_API_KEY`, then **Deploys → Trigger deploy**. It is free and brings every video you've
uploaded, without gaps when YouTube's public feed is down. How to get it: `SOCIAL-SETUP.md`, part 3.

**Facebook and Instagram:** nothing to do in Netlify. The newsroom's owner signs in on the website and
opens **Settings → Facebook and Instagram** and presses **Connect with Facebook**. What Meta wants the first
time stands beside the button, in Tamil and English. After that the posts from both appear on the site, and
new YouTube videos are posted there by themselves.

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
