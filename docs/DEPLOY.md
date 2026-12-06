# Deploying stoareads.com

The website (stoa-reads/stoa) deploys as a Cloudflare Worker named
`stoareads-website` that serves the static files in `./site/`. Its `wrangler.toml` already
attaches **stoareads.com** and **www.stoareads.com** as custom domains, so Cloudflare creates
the DNS records and certificates itself on the first deploy. The one thing code can't do is
send www to the bare domain, so step 4 adds a redirect rule.

It is the same flow as the `stoa` Worker on stoareads.app (see stoareads-app `docs/DEPLOY.md`).

## 0. Before you start (GitHub, 2 minutes)

1. **Default branch.** The repo was empty, so the first branch pushed became its default.
   If the default isn't `main`, go to the repo's **Settings > General > Default branch**,
   click the pencil/switch icon and rename it to `main` (renaming keeps open PRs pointed at it).
   Merge the website PR into `main`.
2. **Cloudflare's GitHub access.** The repo is private. Go to
   GitHub **Settings > Applications > Installed GitHub Apps > Cloudflare Workers and Pages >
   Configure**, and under *Repository access* add `stoa` (or allow all repos).
   If you skip this, the repo won't appear in the Cloudflare picker.

## 1. Check the domain is ready (Cloudflare)

1. In the Cloudflare dashboard, open **Account home**. `stoareads.com` should be listed as
   **Active** (domains bought through Cloudflare Registrar are added automatically).
2. Open the zone, go to **DNS > Records**. If there are existing records named
   `stoareads.com` (`@`) or `www` (for example a parking page), **delete them**. A custom
   domain can't be attached to a hostname that already has a record, and the deploy fails
   with "a DNS record already exists".

## 2. Import the repo as a Worker

1. Go to **Workers & Pages > Create application > Import a repository**.
2. Pick GitHub, account `stoa-reads`, repo **stoa**.
3. Settings:
   - **Project name:** `stoareads-website` (must match `name` in `wrangler.toml`)
   - **Production branch:** `main`
   - **Build command:** `npm ci && npm run books` (builds the book pages; needs the `ARGMAX_READ_TOKEN` build secret, see "Private inputs" in the README)
   - **Deploy command:** `npm run deploy` (it refuses to deploy an open-mode build: scripts/assert-not-open.mjs)
   - **Root directory:** `/` (leave default)
4. Click **Create and deploy** and wait for the build log to finish green.

## 3. Confirm the domains

Open the new Worker > **Settings > Domains & Routes**. You should see both
`stoareads.com` and `www.stoareads.com` as **Custom domains**. Certificates can take a few
minutes to show as active.

If they're missing (for example step 1.2 was skipped), delete the old DNS records and click
**Retry deployment** under **Deployments**, or add them with **+ Add > Custom domain**.

## 4. Redirect www to stoareads.com

1. Open the `stoareads.com` zone > **Rules > Overview > Create rule > Redirect Rule**.
2. Pick the template **Redirect from WWW to Root**. It should fill in:
   - **If incoming requests match:** Wildcard pattern, Request URL `https://www.stoareads.com/*`
   - **Then:** Target URL `https://stoareads.com/${1}`, Status code **301**,
     **Preserve query string** on
3. Click **Deploy**.

The rule runs before the Worker, so it works even though www is also attached to the Worker
(that attachment is what gives www its proxied DNS record and certificate).

## 5. Test it (use cellular data)

A brand-new domain can be cached as "doesn't exist" by your home network for a while (as it
was with stoareads.app). Test from a phone on cellular data:

- `https://stoareads.com` shows the site
- `https://www.stoareads.com/start` lands on `https://stoareads.com/start`
- `https://stoareads.com/nope` shows the site's 404 page

From a terminal: `curl -sI https://www.stoareads.com/start` should print `301` and
`location: https://stoareads.com/start`.

## After this

Every merge to `main` redeploys automatically. Pull requests get preview builds if you turn
them on under the Worker's **Settings > Build > Branch control** (same as stoareads.app).

The site's sign-up form posts to `https://stoareads.app/api/accounts`, so it only works
once the matching stoareads-app change (accounts before clubs) is merged and the `stoa`
Worker has redeployed.
