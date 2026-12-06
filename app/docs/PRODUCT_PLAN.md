# Stoa product plan

**Stoa** is a small, free, open source home for a book club: one place to schedule the next gathering, pick the next book, keep everyone's reviews, and stay in touch between meetings. It is built first for one real club (a quarterly non-fiction club of friends) and kept simple enough that any club can run its own copy.

Brand: **StoaReads** · App: **stoareads.app** · Site: **stoareads.com** · License: MIT

> Status: draft for review, November 2026. The research behind it is in [research/bookclubs-research.md](research/bookclubs-research.md).

---

## 1. The story

A _stoa_ was a long, columned porch on the edge of a Greek agora. It was open to the street, roofed against the sun, and free to everyone: merchants traded there, painters hung their work there, and friends met there to talk. Around 300 BCE, Zeno of Citium began teaching under the **Stoa Poikile**, the _Painted Porch_ of Athens, whose walls were covered in murals. His students were simply called "the people of the porch," the Stoics.

That is the whole idea of the app. A book club is a few friends who keep meeting in the same place to talk about ideas. Stoa gives them that place: open, quiet, theirs, and free.

### How the story shows up in the product

| Idea from the stoa                    | Where it lives in Stoa                                                                                                                               |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| The porch where people meet           | **The Porch**: the club's home page, with the next gathering, the current book and recent talk.                                                      |
| The painted walls of the Stoa Poikile | **The Painted Wall**: every book the club has read, shown as covers in order, with the club's average rating. Your club's history becomes its mural. |
| Gathering in the agora                | **Gatherings**: what we call meetings.                                                                                                               |
| Students of the porch                 | **Members**: profiles with what each person is reading and what they want to read next.                                                              |
| Stoic plainness                       | A calm, uncluttered design. No ads, no streaks, no badges, no growth tricks.                                                                         |

Tone of voice: warm, plain and a little classical. Short sentences. Invitations, not notifications ("The porch is open: Sapiens gathering on Feb 12"). A light touch of Stoic quotes in empty states is fine, but the app should never feel like a museum.

Visual direction (to be finalised in the design pass): marble and parchment backgrounds, terracotta and olive accents, a serif display face for headings, a simple column motif as the logo mark. Light and dark themes.

---

## 2. What we learned from bookclubs.com

Full report: [research/bookclubs-research.md](research/bookclubs-research.md). The short version:

1. **The core loop is good and simple:** a shared shelf of nominated books, a poll to choose one, a meeting with RSVPs and reminders, then ratings and reviews. Users rate the app highly (about 4.8 stars on the App Store) mainly for these logistics.
2. **The basics are paywalled, per club.** Since March 2023, ranked-choice polls, co-admins, direct messages, calendar invites with RSVP sync and recurring meetings are Premium ($60/yr). Removing ads for members needs Pro Plus ($228/yr). In-app prices are higher than the website's.
3. **The loudest complaints** are price ("$65 a year for the most basic package is a no go"), unanswered support, books missing from the catalog with no manual entry, notification gaps, and ads.
4. **Most clubs only use logistics.** Long discussion tends to stay in the club's group chat; clubs need scheduling, picking the next book, RSVPs, reminders and a shared history.
5. **Alternatives each miss something.** StoryGraph has the best club features but requires everyone to adopt its tracker. Fable is now part of a paid Everand bundle. Goodreads removed member messages in January 2026. BookWyrm is a heavy, federated Goodreads replacement without clubs. The open source "bookclub" repos are small personal projects. There is room for a simple, self-hostable club app.

**So Stoa's promise:** everything a small club actually uses, free forever, with no ads, and nothing it doesn't use.

---

## 3. Who it's for

- **Primary:** one private club of roughly 5 to 30 friends that meets every month to every quarter, in person or online. The first is the owner's quarterly non-fiction club.
- **The organizer** wants to pick a date without a 40-message group chat, keep track of what the club has read, and make it easy for people to show up.
- **Members** want to know when and where the next gathering is, what to read, and what everyone thought. They do not want another account with another password.
- **Self-hosters** (later): another club can deploy their own Stoa in minutes.

---

## 4. MVP scope

### In the MVP

**A. Club and members**

- One club per Stoa deployment (multi-club can come later; the data model keeps a `club_id` so this is not a dead end).
- Join by **invite link**. Passwords are optional (see docs/ACCOUNTS.md). Sign in again on a new device with an emailed **magic link** (when email is configured) or a sign-in link the organizer can copy for you.
- Roles: **organizer** (one or more co-organizers, free) and **member**.
- Profiles: name, photo, short bio, "currently reading," and favourite topics. A member directory on the Porch.

**B. Books and choosing the next one**

- Book search through **Open Library** (no API key, covers included), with **manual entry** for anything missing.
- The **Shelf**: _Nominated_ → _Up next_ → _Past reads_ (the Painted Wall). Books move along automatically when a gathering is set and held.
- **Nominations** with a one-line pitch from the member who suggested it.
- **Book vote**: ranked choice, scored by points per rank (the same Borda-style count Bookclubs uses), with a due date and optional anonymity. Organizer breaks ties.

**C. Gatherings, scheduled with venn.day** (see section 5)

- A gathering has a book, a host, a place (address or video link), notes and discussion questions.
- The organizer proposes dates; Stoa creates a **Venn poll** and links members to it. Stoa shows the best date so far, and when the organizer picks the date (in Stoa or Venn), the gathering is set.
- RSVPs (Going / Maybe / Can't) in Stoa once the date is set, plus "add to calendar" (.ics) and a **subscribable calendar feed** for the club.
- "Plan the next one" copies the last gathering forward, which suits a quarterly rhythm.

**D. Reviews and ratings**

- **Half-star ratings** (0.5 to 5) and a short review per member per book.
- Reviews are **private to the club** by default. A **spoiler toggle** hides a review until tapped.
- Each book page shows the club's average, every member's take, and the gathering it was discussed at. The Painted Wall shows averages, so the club can see its favourites at a glance.

**E. Connection**

- **One discussion thread per book and per gathering** (comments, replies, emoji reactions). This covers the "what should I bring?" thread Bookclubs members ask for.
- Highlights: members can post a favourite **quote** from the current book to the Porch.
- An **announcement** post from the organizer that is pinned to the Porch.

**F. Notifications**

- Email (optional, via any SMTP or Resend-style API): invite, new gathering, date set, reminders at 1 week and 1 day before with the host's name and RSVP counts, and a "vote closes tomorrow" nudge.
- Everything in the app works without email; email only makes it nicer.

### Not in the MVP (on purpose)

- Native iOS/Android apps. Stoa is a fast, mobile-first web app that can be installed to the home screen (PWA).
- Video calls, ticketing, paid memberships, custom branding, text messages.
- Direct messages and real-time chat (the club's group chat already does this well).
- Social graph features (follows, feeds, likes). (Public clubs and Explore were added in November 2026, below.)
- Reading progress tracking, page counts, yearly goals and streaks.
- AI features.

### Public clubs and Explore (added November 2026)

On a hosted Stoa, a club is **private** (invite link only, never listed) or **public**. Every club is
private unless an organizer chooses public, when starting it or in Club settings, Who can join.
Public clubs are listed at `/explore` (src/explore.js, public/explore.js), which anyone can look at:
name, tagline, member count, what it's reading, what it has read and when it next meets (and whether
online). Never members' names, the welcome note, places, talk or reviews. Anyone with a Stoa account
can join a public club as themself; blocks still apply. A club's own address (club-sites.js, such as
cltbb.com) has no Explore and can't change the setting there. A self-hosted Stoa has neither.

### Your books (added November 2026)

Stoa is useful without a club. Every account has its own books (src/reading.js, public/reading.js):
a want-to-read list in the reader's own order (the first is what they read next), what they're
reading now, and a log of what they've read, dated, with an optional half-star rating and as much as
they want to write. It follows them into every club they join, and survives leaving their last club
on a hosted Stoa. It is private unless they choose Public, which gives it a page at `/@handle` with
their name, photo, bio and those books (never their email or clubs). A club book can be added to
your own books from its page. Still left out on purpose: progress, goals, streaks and follows.

### Finding a book, and the no-club home (added November 2026)

Someone signed in with no club gets a home that answers "what should I read?" (public/lobby.js):
what they're reading and the next book on their list (or, on day one, "What are you reading?" with
search), a few rows of hand-picked books, and one small card to start or join a club.

The picks are ten short topic lists of 5 to 8 books each, mostly non-fiction: the Stoics,
philosophy for living, history, science, lives, character, craft, thinking clearly, nature, and a few
novels. They come from `data/BOOKS.md` (built into src/books-data.js by `npm run books`), the same
list stoareads.com shows at /books, with the same ids. Each book has one line on why it's worth
reading. `/discover` shows them all, with a button per topic (`/discover?topic=history`, so the
site can link straight to one) and "Pick one for me" from that topic. There's no recommendation
engine and no tracking: everyone sees the same lists, and home shows a different three each day once
you have books. Research behind this: short, explained shelves beat endless feeds for people who
don't yet know what they want.

`/me/import` brings a Goodreads or StoryGraph library in from their CSV export. The file is read in
the browser and only the books are sent (title, authors, ISBN, shelf, rating, review, date read).

### Later ideas

Multi-club per deployment, a question bank for discussions, Slack/Discord/WhatsApp posting, a year-in-review page, and optional public "club page" for clubs that want one.

---

## 5. Scheduling with venn.day

Scheduling is not rebuilt in Stoa. It uses **[Venn](https://github.com/sephmard/venn)** (venn.day), an open source, no-account scheduling poll app, through its JSON API. Stoa works with the hosted venn.day by default, and a self-hoster can point it at their own Venn with one setting (`VENN_URL`).

**Flow**

1. The organizer opens a new gathering in Stoa and taps the dates and times that could work (or whole days).
2. Stoa's server calls `POST {VENN_URL}/api/events` with the gathering's title, time zone and options, and stores the returned poll `id` and `adminToken` **server-side only** (members never see the admin token).
3. Stoa sets the poll's webhook (`PUT /api/events/:id/notifications` with `webhookUrl` pointing to Stoa's `/api/venn/webhook`) and stores the returned `whsec_…` signing secret.
4. Members get a "Pick your dates" button that opens the Venn poll (`/e/:id`). Venn needs no account, so it's one tap. (Update, November 2026: Venn now has white label and embedding, so polls made from the club's Venn template are framed on the gathering page instead; see docs/DEPLOY.md. Before that, Venn forbade being embedded in a frame, so Stoa linked out rather than embedding.)
5. Each answer posts a signed webhook to Stoa (`X-Venn-Signature`, HMAC-SHA256 of `"<timestamp>.<body>"`). Stoa verifies it and updates "best date so far" and the response count on the Porch. If webhooks can't reach Stoa (for example in local development), Stoa falls back to fetching `GET /api/events/:id`.
6. The organizer picks the date in Stoa, which calls `POST /api/events/:id/finalize`, or in Venn using the organizer link Stoa provides. Either way Stoa sees `finalStart`, sets the gathering, moves the book to _Up next_, opens RSVPs and sends the "date is set" email.
7. "Plan the next one" creates the next Venn poll with Venn's `seriesOf`, so the series stays linked.

**Small Venn improvements that would help (optional, in the Venn repo)**

- A webhook event when the organizer finalises (`poll.finalized`), so Stoa doesn't have to poll for `finalStart`.
- Allowing Stoa's origin in `frame-ancestors` if we ever want the poll embedded inside Stoa.
- Prefilling the respondent's name via a URL parameter so members don't retype it.

---

## 6. Proposed stack

The stack mirrors Venn, so the two projects feel like siblings, share habits, and stay easy for one person to maintain.

- **No framework, no build step.** Plain HTML, CSS and ES modules served as-is from `public/`.
- **One web-standard API** (`Request` → `Response`) in `src/`, run two ways:
  - **Cloudflare Worker + D1** for the hosted stoareads.app (free tier is plenty for a club).
  - **Node 22+ with built-in SQLite** (`node:sqlite`) for anyone who wants to self-host with `node server.js` or Docker.
- **Auth:** invite links and magic links. Session secrets are random tokens stored hashed (SHA-256) on the server and in an HttpOnly cookie in the browser.
- **Books:** Open Library search and covers, with a polite `User-Agent` and caching of results.
- **Email:** optional, through a provider API (Resend, Postmark) or SMTP on Node.
- **Tests and quality:** `node --test` for unit and API tests, Playwright for browser and accessibility (axe) tests, ESLint and Prettier, GitHub Actions CI. A page-weight budget like Venn's.
- **Hosting:** stoareads.app for the app (Cloudflare), stoareads.com for the marketing and docs site (the `stoareads-website` repo).

**Alternative considered:** Next.js or SvelteKit with Postgres. Rejected for the MVP because it adds a build step, a heavier self-hosting story, and a different stack from Venn, for features Stoa doesn't need.

---

## 7. Data model (first cut)

- `clubs` (id, name, tagline, timezone, invite_code_hash, created_at)
- `members` (id, club_id, name, email?, photo, bio, currently_reading, topics, role, joined_at)
- `sessions` (id, member_id, token_hash, created_at, last_seen_at) and `login_links` (token_hash, member_id, expires_at)
- `books` (id, club_id, title, authors, year, cover_url, open_library_key?, isbn?, pages?, description, status: nominated | up_next | read, nominated_by, pitch)
- `votes` (id, club_id, title, closes_at, anonymous, status) and `ballots` (vote_id, member_id, ranking json)
- `gatherings` (id, club_id, book_id?, title, host_member_id, place, video_url, notes, questions, starts_at?, ends_at?, venn_id, venn_admin_token, venn_webhook_secret, best_time json, status: proposing | set | held | cancelled)
- `rsvps` (gathering_id, member_id, answer, updated_at)
- `reviews` (id, book_id, member_id, rating (half steps), body, has_spoilers, created_at, updated_at)
- `posts` (id, club_id, kind: comment | quote | announcement, subject_type: book | gathering | club, subject_id, parent_id?, member_id, body, pinned, created_at) and `reactions` (post_id, member_id, emoji)

---

## 8. Milestones

| #   | Milestone            | What it delivers                                                                                                 |
| --- | -------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 0   | Foundations          | Repo scaffold, API on Node and Worker, SQLite/D1 schema and migrations, CI, design tokens and the Stoa look.     |
| 1   | Club and members     | Create the club, invite link, magic/sign-in links, profiles, member directory, co-organizers.                    |
| 2   | Books                | Open Library search, manual entry, nominations with pitches, the Shelf, ranked-choice vote.                      |
| 3   | Gatherings with Venn | Venn poll creation, webhook + fallback sync, finalising, RSVPs, .ics and calendar feed, "plan the next one."     |
| 4   | Reviews and talk     | Half-star ratings, spoiler-safe reviews, book pages, the Painted Wall, threads, quotes, announcements.           |
| 5   | Email and launch     | Email notifications and reminders, PWA install, accessibility pass, deploy to stoareads.app, self-hosting guide. |

The first real test: the owner's club runs its next quarterly gathering end to end in Stoa.

---

## 9. Success for the MVP

- The club schedules a gathering, picks a book, meets, and leaves reviews without needing the group chat to coordinate.
- A new member joins from one link in under a minute, with no password.
- Every page loads fast on a phone, and the app is fully usable by keyboard and screen reader.
- Another club can deploy its own copy from the README in under 15 minutes.

## 10. Open questions for the owner

1. ~~**Stack:**~~ Decided: the Venn-style stack (plain JS, Cloudflare Worker + D1, Node + SQLite).
2. **Hosting:** run the owner's club on the hosted stoareads.app, and also offer stoareads.app to other clubs, or keep stoareads.app for the owner's club only and let others self-host?
3. **Email:** built on Resend, and optional (see docs/DEPLOY.md). Switching provider later means changing only `src/email.js`.
4. **Venn changes:** OK to open small PRs on Venn for a `poll.finalized` webhook and name prefill?
