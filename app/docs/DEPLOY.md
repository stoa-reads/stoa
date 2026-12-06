# Putting Stoa online

Stoa runs in one of two ways. Both use the same code.

- **Cloudflare (recommended).** It's free for a book club. Stoa runs as a Worker, and the club's data lives in a D1 database. There is no server to look after.
- **Your own server.** Run one Node process with a SQLite file. Use this on a home server, a VPS or a Raspberry Pi.

Each Stoa is home to **one club**. If you run several clubs, run one Stoa for each. On Cloudflare, give each club its own Worker and database. [CLUBS.md](CLUBS.md) shows how, including a club's own look and an invite-only front page.

## Option A: Cloudflare

You need a free [Cloudflare account](https://dash.cloudflare.com/sign-up), plus Node 22.13 or later on your computer. If you want your own domain on it, the domain must be on Cloudflare too.

### 1. Get the code and sign in

```sh
git clone https://github.com/stoa-reads/stoa.git && cd stoa/app
npm install
npx wrangler login          # opens your browser to approve
```

### 2. Create the database

```sh
npx wrangler d1 create stoa
```

The command prints a `database_id`. Copy it into `wrangler.toml` in place of `REPLACE_WITH_YOUR_D1_DATABASE_ID`. Stoa creates its tables the first time someone visits.

### 3. Set your address

In `wrangler.toml`, put your database id from step 2, your domain under `[[routes]]` (or delete those lines), and set `APP_URL` to the address members will use, such as `https://stoareads.app`. Emails use it in their links.

### 4. Deploy

```sh
npx wrangler deploy
```

Wrangler prints an address like `https://stoa.<you>.workers.dev`. Open it and you'll see the **set up your club** page.

The first person to open it creates the club and becomes its organizer, so set the club up straight away. To lock that page with a code until you're ready, run this before you deploy:

```sh
npx wrangler secret put SETUP_TOKEN    # type any long random phrase
```

### 5. Use your own domain

1. In the Cloudflare dashboard, open **Workers & Pages**, then **stoa**, then **Settings**, then **Domains & Routes**.
2. Choose **Add**, then **Custom domain**, and type your domain (for example `stoareads.app`).

Cloudflare sets up DNS and HTTPS for you, which takes a minute or two.

### 6. Email (optional, recommended)

Without email, Stoa still works. Members join with the invite link, move to a new device with a sign-in code from their profile, and an organizer can make sign-in links. See [ACCOUNTS.md](ACCOUNTS.md) for how signing in works and step-by-step Resend and Cloudflare setup.

With email, members get the following:

- sign-in links when they ask for one
- an email when a gathering's date is set, and a reminder the day before
- announcements and new votes

Members can switch the updates off on their profile.

Stoa sends email through [Resend](https://resend.com), which has a free tier that's plenty for a club. To set it up:

1. Sign up for Resend.
2. Add your domain and follow its DNS steps. On Cloudflare this is a couple of clicks.
3. Create an API key.

Then give Stoa the sender address and the key:

```sh
npx wrangler secret put EMAIL_FROM        # e.g.  Stoa <club@stoareads.app>
npx wrangler secret put RESEND_API_KEY    # re_...
npx wrangler secret put EMAIL_REPLY_TO    # optional: where replies go, e.g. your own address
npx wrangler secret put RECOVERY_TOKEN    # recommended: lets you sign a locked-out organizer back in at /recover
```

Stoa checks for reminders every 15 minutes, on the cron trigger in `wrangler.toml`.

Optional "Continue with Google" (or GitHub) sign-in needs an OAuth client of your own from Google or GitHub. Setting it up takes about ten minutes; the steps are in [ACCOUNTS.md](ACCOUNTS.md#sign-in-with-google-or-github). Then:

```sh
npx wrangler secret put GOOGLE_CLIENT_ID      # ....apps.googleusercontent.com
npx wrangler secret put GOOGLE_CLIENT_SECRET  # GOCSPX-...
npx wrangler secret put GITHUB_CLIENT_ID      # optional, with GITHUB_CLIENT_SECRET
npx wrangler secret put GITHUB_CLIENT_SECRET
```

### 7. Deploy from the Cloudflare dashboard instead (optional)

Cloudflare can build and deploy straight from your GitHub repository, so every change merged into `main` goes live by itself and you need nothing installed locally.

1. Create the D1 database (dashboard: **Storage & Databases → D1 → Create**). Put its id in `wrangler.toml`, along with your domain under `[[routes]]` (that domain must be on the same Cloudflare account), and commit.
2. Go to **Workers & Pages → Create → Import a repository**, connect GitHub and pick your fork.
3. Set the project name to `stoa` (it must match `name` in `wrangler.toml`), leave the build command empty, keep the deploy command `npx wrangler deploy`, and deploy.
4. Under the Worker's **Settings → Variables and Secrets**, add `SETUP_TOKEN` and the email secrets from step 6 if you want them.
5. (Optional) To build a test copy of every pull request, open **Settings → Builds → Previews Base**, turn on **Builds for Preview branches**, select **Enable Preview URLs**, and set **Preview command** to `npx wrangler preview`. Don't use `npx wrangler versions upload` here: it fails with "The name in your wrangler.toml file (stoa) must match the name of your Worker". Previews use the `[previews]` settings in `wrangler.toml`, which point at a separate `stoa-preview` database, so testing a pull request never touches your club's real data. Create that database with `npx wrangler d1 create stoa-preview` and put its id in `wrangler.toml`.

### Amazon links (optional)

Every book links to Amazon: a link a member pasted, or one Stoa builds from the ISBN or title. To earn from those links through Amazon Associates, add `AMAZON_AFFILIATE_TAG` (such as `myclub-20`) as a variable under the Worker's **Settings → Variables and Secrets**, or with `npx wrangler secret put AMAZON_AFFILIATE_TAG`. Set `AMAZON_DOMAIN` (such as `www.amazon.co.uk`) to link to another store. With a tag set, Stoa notes next to the links that the club may earn from purchases, as Amazon requires.

### Backups

```sh
npx wrangler d1 export stoa --remote --output stoa-backup.sql
```

D1 also keeps recent history, so it can roll the database back to an earlier point in time (`npx wrangler d1 time-travel`).

## Option B: your own server

You need Node 22.13 or later. Stoa has no runtime dependencies.

```sh
git clone https://github.com/stoa-reads/stoa.git && cd stoa/app
npm ci --omit=dev
PORT=8787 DB_PATH=/var/lib/stoa/stoa.db node server.js
```

Put it behind a web server that handles HTTPS, such as Caddy or nginx. Caddy needs only this:

```
stoa.example.com {
  reverse_proxy localhost:8787
}
```

Set these environment variables as needed:

| Variable                                         | What it does                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------ |
| `PORT`                                           | Port to listen on (default 8787)                                   |
| `DB_PATH`                                        | Where the SQLite file lives (default `./data/stoa.db`)             |
| `APP_URL`                                        | Your address, for links in emails                                  |
| `SETUP_TOKEN`                                    | Locks the first-time setup page until you're ready                 |
| `RECOVERY_TOKEN`                                 | Lets you sign an organizer back in at `/recover` (see ACCOUNTS.md) |
| `SITE_URL`                                       | Hosts many clubs, started from this website (see docs/CLUBS.md)    |
| `VENN_URL`                                       | The Venn server for scheduling polls (default `https://venn.day`)  |
| `VENN_APP_KEY`                                   | Lets Stoa make each club's Venn template (see below), a secret     |
| `EMAIL_FROM`, `RESEND_API_KEY`, `EMAIL_REPLY_TO` | Optional email, as in step 6 above                                 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`       | Optional "Continue with Google" sign-in (see ACCOUNTS.md)          |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`       | Optional "Continue with GitHub" sign-in (see ACCOUNTS.md)          |
| `AMAZON_AFFILIATE_TAG`                           | Optional Amazon Associates tag added to book links                 |
| `AMAZON_DOMAIN`                                  | Amazon store for book links (default `www.amazon.com`)             |

Reminders are checked every 15 minutes while the server runs. A systemd unit keeps it running:

```ini
[Unit]
Description=Stoa book club
After=network.target

[Service]
WorkingDirectory=/opt/stoa/app
ExecStart=/usr/bin/node server.js
Environment=PORT=8787 DB_PATH=/var/lib/stoa/stoa.db APP_URL=https://stoa.example.com
Restart=on-failure
User=stoa

[Install]
WantedBy=multi-user.target
```

**Backups:** copy the SQLite file, or run `sqlite3 /var/lib/stoa/stoa.db ".backup stoa-backup.db"` from cron.

**Updates:** run `git pull`, then restart the service.

## Scheduling and Venn

Stoa schedules gatherings with Venn polls at `https://venn.day` by default. Venn is a separate open source app ([sephmard/venn](https://github.com/sephmard/venn)), and you can run your own copy and point `VENN_URL` at it. Venn tells Stoa the moment a date is picked, but only when Stoa is served over HTTPS. Otherwise Stoa checks the poll whenever someone opens the gathering.

### Polls in the club's look

When Venn will make a brand template for Stoa, each club gets one, made from its look (colours in light and dark mode, fonts, corners) with Venn's name and logo hidden. Polls are made from it and sit right on the gathering's page, with the member's name filled in. When the club changes its look, the template follows the next time a poll is shown. Stoa adds its own address to the template's list of websites, so the same club can be framed on stoareads.app, a custom domain and a preview build (Venn keeps up to ten).

- **On a Venn with sign-in (venn.day):** ask whoever runs it for an app key (Venn's `APP_KEYS` setting), then add it to Stoa as the secret `VENN_APP_KEY` (`npx wrangler secret put VENN_APP_KEY`, or Settings, Variables and Secrets in the Cloudflare dashboard). Without it, polls are made in Venn's own look and members answer on Venn, as before.
- **On your own Venn without sign-in:** nothing to set.
- **Your own Venn at another address:** add its origin to `frame-src` in `public/_headers` too (the Node server adds `VENN_URL` itself). The browser blocks the frame otherwise.

Polls made before a club had a template keep the "Pick your dates on Venn" button.
