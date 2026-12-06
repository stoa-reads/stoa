# Running Stoa for your own club

Each Stoa is home to one club. To run another club from the same code, give it its own Worker, its own D1 database and its own copy of the Worker config. `wrangler.cltbb.toml` (Charlotte Books & Bourbon, at cltbb.com) is a complete example.

## What a club config sets

| Setting            | What it does                                                                                                                                                                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`             | The Worker's name. It must match the Worker you create in Cloudflare.                                                                                                                                                                        |
| `[[d1_databases]]` | The club's own database. Create it with `npx wrangler d1 create <name>`.                                                                                                                                                                     |
| `[[routes]]`       | The club's domain, as a custom domain.                                                                                                                                                                                                       |
| `APP_URL`          | The club's address, for links in emails.                                                                                                                                                                                                     |
| `PRIVATE = "true"` | Invite only. Signed-out visitors see the club's name, tagline and a sign-in form. The Stoa welcome page and the brand guide are hidden from them.                                                                                            |
| `[vars.BRAND]`     | The club's look, on top of `brand/brand.json`. It takes the same fields as the Brand page: `name`, `tagline`, `description`, `story`, `colors.light`, `colors.dark`, `type`, `shape`, `logo` and `labels`. Leave a field out to keep Stoa's. |

The organizer can still fine-tune the look on the Brand page. Resetting it there goes back to the club's `BRAND`, not to Stoa's defaults. A mistake in `BRAND` (an unknown color role, a color that isn't `#RRGGBB`, a font Stoa doesn't ship) makes every brand request fail with an error in the Worker logs, so check the site after you deploy.

Every Stoa club needs an invite link to join and a sign-in to see anything: the session from joining, an emailed sign-in link, or a link from the organizer. `PRIVATE` only changes what signed-out visitors see.

## Deploying it from the Cloudflare dashboard

1. Open **Workers & Pages**, choose **Create**, then **Import a repository**, and pick this repository.
2. Name the project the same as `name` in the club's config.
3. Set the deploy command to `npx wrangler deploy --config wrangler.<club>.toml`, and the non-production branch deploy command to `npx wrangler versions upload --config wrangler.<club>.toml`.
4. Before anyone visits, add a `SETUP_TOKEN` secret under **Settings**, then **Variables and Secrets**, so only you can create the club.

## Hosting many clubs, like stoareads.app

Set `SITE_URL` to a website, and one Stoa hosts any number of clubs. stoareads.app sets it to `https://stoareads.com`.

- Clubs start on the website. Its "Start a club" form posts `{ clubName, tagline, timezone, name, email }` to `POST /api/clubs` on the app, which answers `{ signInUrl }`: a one-time sign-in link for the new organizer. The website sends them straight to it. With email on, the link is emailed to them too.
- Only the website's origin (and its `www.` twin) may call `/api/clubs` from a browser. Each address can start 5 clubs an hour, and a hidden `website` field catches simple bots.
- The app's setup page is off. Signed-out visitors to the app see a sign-in page that links to `SITE_URL/start`.
- Each member belongs to one club. Invite links, sign-in links and every page are scoped to the member's club. A person in two clubs gets an emailed sign-in link for each, and the app shows one club at a time.
- Turn email on (step 6 of DEPLOY.md), so organizers and members can always sign back in.
- Clubs are private (invite link only) unless an organizer makes them public. Public clubs are listed on `/explore`, where anyone can look and anyone with an account can join. A club at its own address (below) can only be made public from the main app.

## A club at its own address, on a hosted Stoa

A club on a hosted Stoa can also have its own domain. Charlotte Books & Bourbon lives on stoareads.app and is also reached at cltbb.com. The same Worker and the same database serve both addresses, so there is one club and one set of accounts, with nothing to keep in sync. Add a table per address to `CLUB_SITES` in wrangler.toml, and a `[[routes]]` entry so the Worker answers on that domain:

```toml
[vars.CLUB_SITES."cltbb.com"]
club = "gkqfrNGynQ"        # the club's id
about = """A few lines for the signed-out page."""

[[routes]]
pattern = "cltbb.com"
custom_domain = true
```

On the club's address (src/club-sites.js):

- Signed-out visitors see the club's members-only door, in the club's own look (its Brand settings) and with `about`.
- People sign in with the same email, password or Google account as on the main address. Signing in opens this club, even when another club of theirs was open last. Each address keeps its own session cookie, so people sign in once on each.
- An account outside the club sees a "not a member yet" page with a field for the invite link, never another club. Only this club's invite links work here, and new clubs start on the main address.
- Links in reminder emails about the club point at its own address.
- For "Continue with Google", add `https://<the address>/api/auth/google/callback` to the Google client's redirect URIs.
