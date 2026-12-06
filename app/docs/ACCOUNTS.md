# Signing in and accounts

Passwords are optional in Stoa. Most ways in work once (an emailed link, a code, an organizer's link), or use an account people already have with Google or GitHub. Anyone who would rather type a password can set one, when they join or later from their profile, and sign in with their email and that password.

## How people get in

| Way in                          | Who makes it                                                                                                                                                             | Works for           |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- |
| The club's invite link          | An organizer shares it                                                                                                                                                   | Until it's replaced |
| Email and password              | The member, when joining or in Settings (optional)                                                                                                                       | Any time            |
| Google or GitHub                | The member, from "Continue with Google" (needs keys set up)                                                                                                              | Any time            |
| An emailed sign-in link         | The member, from "Already a member?" (needs email set up)                                                                                                                | An hour, once       |
| A sign-in code like `K7QM-2XPA` | The member, from **Sign in on another device** in Settings, or in the sign-in email (for Stoa installed on a home screen, where links open in the browser instead)       | 10 minutes, once    |
| Added by email                  | An organizer, from **add someone by email** under Invite your club. Stoa emails them a sign-in link (when email is set up) and shows the organizer the same link to send | A week, once        |
| A copied sign-in link           | An organizer, from the member's page                                                                                                                                     | A week, once        |
| A recovery link                 | Whoever runs the server, at `/recover` (see below)                                                                                                                       | An hour, once       |

Someone added by email is in the club right away and shows as **Not signed in yet** to organizers until they first sign in. After the first link, any way in that matches the address works: an emailed link, Google or GitHub with that verified email, or a password they set. An address that already has an account here (on a hosted Stoa) is never moved, copied or given a sign-in link: Stoa emails them the club's invite link (or shows it to the organizer to send), and they join if they choose. The organizer sees a new member's sign-in link only when Stoa couldn't email it. Adding someone an organizer had kept out lets them back in.

Joining or signing in starts a session: an `HttpOnly`, `SameSite=Lax` cookie (`Secure` on https). A session ends when you sign out, after 90 days without a visit, or a year after signing in, whichever comes first.

## Accounts before clubs (hosted Stoa)

On a hosted Stoa (`SITE_URL` set, as on stoareads.app), signing up and starting a club are two steps:

1. **Sign up** on the website's `/start` form (name, email, optional password, which posts to `POST /api/accounts`), or with **Continue with Google** anywhere. Google makes an account for anyone it doesn't recognise, so signing in and signing up are the same button.
2. **Start a club** or **join one** from the app. Someone with no club gets a home page with both, plus their profile, sign-in settings and help. Club pages answer `409` until they're in one.

An account with no club is a `members` row whose `club_id` is empty. Starting a club (`POST /api/me/clubs`) or opening an invite while signed in (`POST /api/join` with just `{ code }`) moves that row into the club, so its password, Google link and sessions come along. Someone already in a club gets a second membership with the same profile and password, and chooses between clubs when they next sign in. Sign-in links, password sign-in and Google never offer the empty account when the same person has a club.

A self-hosted Stoa without `SITE_URL` keeps one club, made on its setup page, and has none of this.

## Invite-only (hosted Stoa)

With `INVITE_ONLY = "on"` (wrangler.toml), a new account needs an invite (`src/invites.js`). Signing in never does, so every existing member keeps working as before.

- **Two kinds of invite.** A member's own **Stoa invite link** (`stoareads.com/invite/<code>`), or a **club's invite link** (`/join/<code>`): an organizer bringing people into their club is an invite too, so club links work exactly as they did.
- **How many.** Each account can make 10 Stoa invites. One counts from when it's made until it's cancelled; a used one keeps counting. The admins in the `INVITE_ADMIN_HASHES` secret (SHA-256 hashes of their lowercase emails; a secret, because a plain hash can confirm a guessed address) have no limit.
- **Where.** **Settings › Invite friends** (`/settings#invites`): make a link (with an optional note only you see), copy or share it, see who joined with it, and cancel one nobody has used, which stops it at once and gives the invite back.
- **Using one.** The invite page shows who sent it and the sign-up form; the code goes with `POST /api/accounts`, `POST /api/clubs` (start a club with no account) or Google (`intent=signup&invite=<code>`). The invite is held before the account is made, so two people can't share one, and an email that already has an account never uses one up.
- **Without an invite**, sign-up answers 403 "Stoa is invite-only for now. Ask a member for an invite link." and Google sends people to `/auth#error=invite-only`.
- **Privacy.** The public lookup (`GET /api/stoa-invite/<code>`) gives only the inviter's name. Erasing an account erases the invites it made, and forgets its name on the invite it joined with.

Every new account gets the **welcome email**: an overview of Stoa (the ranked shelves, today's book and the Book of the Month, My Shelf, clubs, your invites, your settings), with a one-time Sign in button for the website's form, or Open Stoa after Google.

## More than one club (hosted Stoa)

One account can belong to any number of clubs. Each club holds its own membership (role, RSVPs, reviews), and they share one profile, password, linked Google or GitHub account and personal books.

- **Joining:** signed in, an invite link joins as you in one tap. Signed out with an email that already has an account, the invite page asks you to sign in first and then brings you back to join, so nobody ends up with a second, unconnected account. Joining with Google while in another club joins as the same person too.
- **Switching:** "Your clubs" in the account menu (the You sheet on a phone) opens another club in one tap. The menu also has **Join another club** (paste an invite link) and **Start another club**.
- **Leaving:** leaving one of your clubs keeps you signed in, in another of them. Leaving your last one keeps your account with no club.
- **A club's own address** (such as cltbb.com) only ever opens that club. Your other clubs are a link back to the main app.

## Your account

The avatar at the top right of every page opens a menu with **Your profile** (`/me`: name, photo, bio), **Settings**, **Help and privacy** (`/help`, open to anyone) and **Sign out**.

In **Settings** (`/settings`), each member can:

- see **where they're signed in** (for example "Safari on iPhone"), sign out one device, or sign out all the others
- make a **sign-in code** for another device
- set, change or remove a **password** (see below)
- **change their email**. With email set up, the new address takes effect only after its owner opens the confirmation link sent there (good for a day), and the old address gets a note about the change. Without email, it changes at once.
- choose which club emails they get (gathering dates and reminders, an RSVP nudge, announcements, new votes), or switch them all off. Every club email also ends with a one-tap link that stops that kind, at `/unsubscribe/<token>`, with no sign-in, and carries `List-Unsubscribe` headers for one-click unsubscribe in mail apps.
- sign out, leave the club (their reviews and posts stay), or **delete their account**, which also erases their reviews, posts, reactions, RSVPs, open-vote ballots and ranking (`DELETE /api/me` with `{ "confirm": "delete" }`)

## Passwords

A password is one more way in, never the only one (`src/password.js`).

- **Setting one**: the join form, the setup page and the website's "Start a club" form each have an optional password field. Members can also set, change or remove one under **Password** in Settings. A password needs an email address, since that's what you sign in with. At least 8 characters, at most 200.
- **Signing in**: "Already a member?" asks for email and password. Leave the password empty and, with email set up, Stoa emails a sign-in link instead, as before. Someone with the same password in two clubs on a hosted Stoa chooses which to open.
- **Changing or removing** a password asks for the current one, unless you signed in within the last 15 minutes (say, with an emailed link because you forgot it). It applies to every club you're in (every membership of the same account), signs out your other devices in all of them and, with email set up, sends a note to your address.
- **Forgot your password?** With email set up, it emails one link (good for an hour, once) to choose a new password at `/reset-password`. The new password covers every membership with that address and every club of the same account. Using it signs out every other device. That includes a membership someone else made with your address (an organizer adding you by email, say): the email is yours, so the reset covers it, and it can then show up when you choose a club. Without email, sign in another way (a code from another device, or a link from your organizer) and set a new password in Settings within 15 minutes.
- **Storage**: PBKDF2-SHA256 with a random 16-byte salt and 100,000 rounds (the most Cloudflare Workers allows), through WebCrypto, so the same code runs on Workers and Node. The rounds are stored with each hash. Hashes never leave the server, and a wrong email takes as long to check as a wrong password.
- **Invite-only clubs** stay that way: a password only signs in someone who's already a member. Joining still needs the invite link.

A password check takes around 10 to 15 ms of CPU at 100,000 rounds. The Workers paid plan allows far more than that per request. The free plan allows 10 ms, so if password sign-ins there fail with error 1102 ("Worker exceeded resource limits"), either move to the paid plan or set the variable `PASSWORD_ROUNDS` to `50000` (it can go as low as 20,000). Existing passwords keep working either way.

## Sign in with Google or GitHub

Each provider is optional and switches on only when both of its secrets are set: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, or `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. Without them, nothing changes. With them, Stoa shows **Continue with Google** when signing in, **Join with Google** on invite links, a **Sign in with** card on each member's account, and (on a hosted Stoa) **Continue with Google** on the website's "Start a club" form.

How it works (`src/oauth.js`):

- It's the standard OAuth authorization-code flow with PKCE, run by the Worker or Node server itself. There are no extra services or libraries.
- A sign-in's `state` goes to the provider and into a 10-minute `HttpOnly` cookie, so the provider's answer only counts in the browser that started it, once.
- Stoa asks only for the person's name and email (`openid email profile` on Google, `read:user user:email` on GitHub) and trusts only addresses the provider says are **verified**. It keeps the provider's account id, never a token.
- **Signing in** finds every member who linked that account before, or whose email matches a verified address on it, and links the account to them from then on. Someone in two clubs on a hosted Stoa chooses which to open. Nobody matched means no sign-in: people join with an invite link.
- **Joining** with an invite link and Google makes a member with the Google name and email. If that person is already in the club, they're simply signed in.
- **Starting a club** from the website with Google holds the club details for 15 minutes and creates the club only once the organizer is back, with their verified email.
- Members can **connect** an account whose email differs from their Stoa email, or **disconnect** one, under **Sign in with**. A disconnected account still signs in while its verified email is the member's Stoa email, just as an emailed link to that address would.

### Set up Google

You need a free Google Cloud project. One OAuth client can serve several Stoas (each one's address is listed as a redirect URI).

1. Open [console.cloud.google.com](https://console.cloud.google.com), choose the project picker at the top, then **New project**. Name it (for example `StoaReads`) and create it.
2. Open **Google Auth Platform** (search for it, or **APIs & Services → OAuth consent screen**) and choose **Get started**:
   - **App information**: the app name people will see ("Sign in to StoaReads") and a support email.
   - **Audience**: **External**.
   - **Contact information**: your email. Agree to the policy and **Create**.
3. **Branding**: add your home page and privacy policy links if you have them, and under **Authorized domains** add each domain your Stoa runs on (such as `stoareads.app`). Skip the logo: uploading one makes Google review the app first.
4. **Data access**: nothing to add. Stoa uses only the basic `openid`, `email` and `profile` scopes, which need no review.
5. **Clients → Create client**: type **Web application**, name `Stoa`. Under **Authorized redirect URIs** add `https://YOUR-DOMAIN/api/auth/google/callback` for each Stoa (for example `https://stoareads.app/api/auth/google/callback`). Leave **Authorized JavaScript origins** empty. **Create**, then copy the **Client ID** and **Client secret** straight away (download the JSON too): Google shows the secret only once.
6. **Audience → Publish app**, and confirm. Until you do, only the test users listed there can sign in.

### Set up GitHub (optional)

1. On GitHub open **Settings → Developer settings → OAuth Apps → New OAuth App**.
2. Name it, set the **Homepage URL** to your Stoa, and the **Authorization callback URL** to `https://YOUR-DOMAIN/api/auth/github/callback`. GitHub allows one callback per app, so make one app per Stoa.
3. **Register application**, then **Generate a new client secret** and copy both the Client ID and the secret.

### Give Stoa the keys

On Cloudflare: **Workers & Pages →** your Worker **→ Settings → Variables and Secrets → Add**, type **Secret**, and add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (and the GitHub pair if you made one). Choose **Deploy**. From a terminal: `npx wrangler secret put GOOGLE_CLIENT_ID` and so on. On the Node server, set them in the environment.

Then open your Stoa in a private window: **Continue with Google** appears under "Already a member?".

## Abuse protection

Attempts are counted per hashed key in the `rate_limits` table and cleared after a day:

| Action                         | Limit                                                    |
| ------------------------------ | -------------------------------------------------------- |
| Asking for a sign-in email     | 3 per address per 15 minutes, 10 per visitor IP per hour |
| Trying a sign-in link or code  | 30 per IP per 15 minutes                                 |
| Signing in with a password     | 8 per address per 15 minutes, 20 per IP per 15 minutes   |
| Asking for a password reset    | 3 per address per 15 minutes, 10 per IP per hour         |
| Using a reset link             | 20 per IP per hour                                       |
| Typing your current password   | 10 per member per hour                                   |
| Joining with an invite link    | 30 per IP per hour                                       |
| Adding members by email        | 60 per club per day (20 on a hosted Stoa), 3 per address |
| Changing your email            | 5 per member per hour                                    |
| Making sign-in codes           | 10 per member per hour                                   |
| Recovery                       | 5 per IP per hour                                        |
| Starting Google/GitHub sign-in | 30 per IP per 15 minutes                                 |
| Starting a club (hosted)       | 5 per IP per hour (signup.js)                            |

The sign-in email form answers the same whether or not an address belongs to a member, and its limits apply either way. Tokens are stored only as SHA-256 hashes. The cron timer also clears out expired sessions, links and confirmations.

## When email isn't set up

Everything still works:

- members move to a new device with a **sign-in code** from a device where they're signed in
- organizers copy **sign-in links** for members who are locked out
- organizers **add someone by email** and send them the sign-in link it shows
- joining or setting up with an email asks for a password too, because no sign-in link can be sent to that email. Joining with just a name still works
- if an organizer is locked out everywhere, whoever runs the server signs them back in at **`/recover`**, with the `RECOVERY_TOKEN` secret (or `SETUP_TOKEN` when there's no `RECOVERY_TOKEN`) and the organizer's email or name. Without either secret, `/recover` is off.

### Someone with an email but no password is stuck

This happens to accounts made before Stoa asked for a password alongside an email. Such an account has nothing to sign in with once its first sign-in ends. In order of preference:

1. **Another device where they're still signed in.** They make a sign-in code there (Settings) and type it on the new device.
2. **An organizer.** On Members, the organizer copies a sign-in link for them and sends it however the club talks.
3. **Whoever runs the server, when the stuck person is the only organizer.** Open `/recover`, type the `RECOVERY_TOKEN` (or `SETUP_TOKEN`) and the person's **email**. By email, `/recover` finds any member, not only organizers. By name, it finds organizers only. It shows a sign-in link that works once, for an hour. Hand it over in person or over a channel you trust, never in a public chat.

Once they're in, they should set a password in Settings so it doesn't happen again. Nothing here needs a new secret or changes any data except the one-time link.

On the Node server, set `RECOVERY_TOKEN=...` in the environment. On Cloudflare, add it as a secret (below).

## Setting up email with Resend and Cloudflare

Email makes signing in much easier, and turns on reminders. [Resend](https://resend.com)'s free plan covers a club comfortably.

### In Resend

1. Sign up at resend.com.
2. Go to **Domains → Add Domain** and enter your domain, such as `stoareads.app`.
3. Add the DNS records Resend shows. If your domain is on Cloudflare, Resend can add them for you (choose the Cloudflare option and sign in). To add them by hand: in Cloudflare open your domain, then **DNS → Records → Add record**, and copy each one exactly (usually a `TXT` record at `resend._domainkey`, plus an `MX` and a `TXT` record at `send`). Leave the proxy switched off (**DNS only**) for each.
4. Back in Resend, choose **Verify DNS records**. It usually turns green in a few minutes.
5. Go to **API Keys → Create API Key**. Name it `stoa`, choose **Sending access**, limit it to your domain, and copy the key (it starts with `re_` and is shown once).

### In Cloudflare

1. Go to **Workers & Pages**, open your Worker (`stoa`), then **Settings → Variables and Secrets**.
2. Choose **Add**, set the type to **Secret**, and add each of these:
   - `EMAIL_FROM`: the sender, for example `Stoa <hello@stoareads.app>`. The address must be on the domain you verified.
   - `RESEND_API_KEY`: the key from Resend.
   - `EMAIL_REPLY_TO` (optional): where replies go, such as your own address.
   - `RECOVERY_TOKEN` (recommended): a long random phrase only you know, for `/recover`.
3. Choose **Deploy**. Use **Secret**, not **Text**: plain text variables are replaced by `wrangler.toml` on the next deploy.

Or from a terminal: `npx wrangler secret put EMAIL_FROM` and the same for each.

### Check it

Open your Stoa in a private window, choose "Already a member?", and ask for a sign-in link with your email. It should arrive within a minute. If not, check **Emails** and **Logs** in Resend.
