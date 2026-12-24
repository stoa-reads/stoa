// SQL storage that works on Cloudflare D1 and node:sqlite through tiny adapters exposing
// `run(sql, params)`, `all(sql, params)` and `first(sql, params)`. Tables are created on first use.
// Times are UTC milliseconds. Secrets (session, invite and login tokens, Venn admin tokens) never
// leave the server; tokens people hold are stored only as SHA-256 hashes.

export const SCHEMA = [
  // People an organizer removed and asked Stoa not to let back in, by a hash of their email only.
  `CREATE TABLE IF NOT EXISTS blocks (
     club_id TEXT NOT NULL,
     email_hash TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     PRIMARY KEY (club_id, email_hash)
   )`,
  `CREATE TABLE IF NOT EXISTS clubs (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     tagline TEXT,
     timezone TEXT NOT NULL,
     invite_code TEXT,
     created_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS members (
     id TEXT PRIMARY KEY,
     club_id TEXT NOT NULL,
     name TEXT NOT NULL,
     email TEXT,
     photo TEXT,
     bio TEXT,
     currently_reading TEXT,
     topics TEXT,
     role TEXT NOT NULL DEFAULT 'member',
     email_updates INTEGER NOT NULL DEFAULT 1,
     joined_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS members_club ON members(club_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS members_email ON members(club_id, email) WHERE email IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS sessions (
     token_hash TEXT PRIMARY KEY,
     member_id TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     last_seen_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS sessions_member ON sessions(member_id)`,
  // A one-time hand-off of a stoareads.app sign-in to stoareads.com (site-session.js): the code's and
  // the browser nonce's hashes, whose it is, the app session that made it, and where it lands. 60 seconds.
  `CREATE TABLE IF NOT EXISTS site_handoffs (
     code_hash TEXT PRIMARY KEY,
     state_hash TEXT NOT NULL,
     member_id TEXT NOT NULL,
     parent TEXT NOT NULL,
     to_path TEXT NOT NULL,
     expires_at INTEGER NOT NULL
   )`,
  // A new email address waiting for its owner to confirm it from the link sent there.
  `CREATE TABLE IF NOT EXISTS email_changes (
     token_hash TEXT PRIMARY KEY,
     member_id TEXT NOT NULL,
     email TEXT NOT NULL,
     expires_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS email_changes_member ON email_changes(member_id)`,
  // Recent attempts at rate-limited actions (sign-in emails, joins, sign-ins), by a hashed key such
  // as "login-email:ip:<address>". Rows older than a day are cleared out.
  `CREATE TABLE IF NOT EXISTS rate_limits (
     key TEXT NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS rate_limits_key ON rate_limits(key, created_at)`,
  // One-time sign-in links: emailed as magic links, or copied by an organizer for a member.
  `CREATE TABLE IF NOT EXISTS login_links (
     token_hash TEXT PRIMARY KEY,
     member_id TEXT NOT NULL,
     expires_at INTEGER NOT NULL
   )`,
  // Clubs started from the website, by a hash of the address they came from, for a rate limit.
  `CREATE TABLE IF NOT EXISTS signups (
     ip_hash TEXT NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS signups_ip ON signups(ip_hash, created_at)`,
  `CREATE INDEX IF NOT EXISTS clubs_invite ON clubs(invite_code)`,
  `CREATE TABLE IF NOT EXISTS books (
     id TEXT PRIMARY KEY,
     club_id TEXT NOT NULL,
     title TEXT NOT NULL,
     authors TEXT,
     year INTEGER,
     cover_url TEXT,
     open_library_key TEXT,
     isbn TEXT,
     pages INTEGER,
     description TEXT,
     status TEXT NOT NULL DEFAULT 'nominated',
     nominated_by TEXT,
     pitch TEXT,
     created_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS books_club ON books(club_id, status)`,
  `CREATE TABLE IF NOT EXISTS votes (
     id TEXT PRIMARY KEY,
     club_id TEXT NOT NULL,
     title TEXT NOT NULL,
     book_ids TEXT NOT NULL,
     closes_at INTEGER,
     anonymous INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL DEFAULT 'open',
     winner_book_id TEXT,
     created_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS ballots (
     vote_id TEXT NOT NULL,
     member_id TEXT NOT NULL,
     ranking TEXT NOT NULL,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (vote_id, member_id)
   )`,
  // A book's Amazon link, when a member pasted one (otherwise one is built from the ISBN or title).
  `CREATE TABLE IF NOT EXISTS book_links (
     book_id TEXT PRIMARY KEY,
     amazon_url TEXT NOT NULL
   )`,
  // Each member's ranking of the books the club has read, best first, as a JSON list of ids. Sealed
  // until an organizer reveals the club ranking.
  `CREATE TABLE IF NOT EXISTS book_rankings (
     club_id TEXT NOT NULL,
     member_id TEXT NOT NULL,
     ranking TEXT NOT NULL,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (club_id, member_id)
   )`,
  // Whether an organizer has released the club's combined ranking to everyone.
  `CREATE TABLE IF NOT EXISTS ranking_releases (
     club_id TEXT PRIMARY KEY,
     released_at INTEGER NOT NULL,
     released_by TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS gatherings (
     id TEXT PRIMARY KEY,
     club_id TEXT NOT NULL,
     book_id TEXT,
     title TEXT NOT NULL,
     host_member_id TEXT,
     place TEXT,
     video_url TEXT,
     notes TEXT,
     questions TEXT,
     starts_at INTEGER,
     ends_at INTEGER,
     status TEXT NOT NULL DEFAULT 'proposing',
     created_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS gatherings_club ON gatherings(club_id, starts_at)`,
  // The gathering's Venn poll. Kept apart so the admin token and webhook secret are never in a response.
  `CREATE TABLE IF NOT EXISTS venn_polls (
     gathering_id TEXT PRIMARY KEY,
     venn_id TEXT NOT NULL,
     admin_token TEXT NOT NULL,
     webhook_secret TEXT,
     best_time TEXT,
     responses INTEGER NOT NULL DEFAULT 0,
     final_start INTEGER,
     synced_at INTEGER
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS venn_polls_venn_id ON venn_polls(venn_id)`,
  // A secret link to the club's calendar feed, for calendar apps that can't send a cookie.
  `CREATE TABLE IF NOT EXISTS calendar_feeds (
     token TEXT PRIMARY KEY,
     club_id TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS rsvps (
     gathering_id TEXT NOT NULL,
     member_id TEXT NOT NULL,
     answer TEXT NOT NULL,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (gathering_id, member_id)
   )`,
  // Who came to a gathering that has passed, as an organizer recorded it. Apart from RSVPs, since
  // people who said maybe (or never replied) come, and people who said yes sometimes don't.
  `CREATE TABLE IF NOT EXISTS attendance (
     gathering_id TEXT NOT NULL,
     member_id TEXT NOT NULL,
     PRIMARY KEY (gathering_id, member_id)
   )`,
  // Ratings in half stars, stored as whole numbers of halves: 1 = 0.5 stars ... 10 = 5 stars.
  `CREATE TABLE IF NOT EXISTS reviews (
     id TEXT PRIMARY KEY,
     book_id TEXT NOT NULL,
     member_id TEXT NOT NULL,
     rating_halves INTEGER CHECK (rating_halves BETWEEN 1 AND 10),
     body TEXT,
     has_spoilers INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS reviews_book_member ON reviews(book_id, member_id)`,
  // Comments, quotes and announcements, on a book, a gathering or the club itself.
  `CREATE TABLE IF NOT EXISTS posts (
     id TEXT PRIMARY KEY,
     club_id TEXT NOT NULL,
     kind TEXT NOT NULL DEFAULT 'comment',
     subject_type TEXT NOT NULL,
     subject_id TEXT NOT NULL,
     parent_id TEXT,
     member_id TEXT NOT NULL,
     body TEXT NOT NULL,
     page TEXT,
     pinned INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL,
     edited_at INTEGER
   )`,
  `CREATE INDEX IF NOT EXISTS posts_parent ON posts(parent_id)`,
  `CREATE INDEX IF NOT EXISTS posts_subject ON posts(subject_type, subject_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS reactions (
     post_id TEXT NOT NULL,
     member_id TEXT NOT NULL,
     emoji TEXT NOT NULL,
     PRIMARY KEY (post_id, member_id, emoji)
   )`,
  // Emails already sent, by a key such as "reminder:<gathering>:<start>", so each goes out once.
  `CREATE TABLE IF NOT EXISTS notifications_sent (
     key TEXT PRIMARY KEY,
     sent_at INTEGER NOT NULL
   )`,
  // Google or GitHub accounts members sign in with (oauth.js). One account can belong to a member
  // in several clubs; each member has at most one account per provider.
  `CREATE TABLE IF NOT EXISTS identities (
     provider TEXT NOT NULL,
     subject TEXT NOT NULL,
     member_id TEXT NOT NULL,
     email TEXT,
     created_at INTEGER NOT NULL,
     PRIMARY KEY (provider, subject, member_id)
   )`,
  `CREATE INDEX IF NOT EXISTS identities_member ON identities(member_id)`,
  // Short-lived sign-in records for oauth.js: a sign-in in progress ("state"), a club waiting for
  // its organizer to sign in ("ticket"), and a list of clubs to choose from ("choice").
  `CREATE TABLE IF NOT EXISTS auth_states (
     token_hash TEXT PRIMARY KEY,
     kind TEXT NOT NULL,
     data TEXT NOT NULL,
     expires_at INTEGER NOT NULL
   )`,
  // Each club's brand template on Venn (src/venn-brand.js): its look on the club's polls. The admin
  // token stays on the server; look is the last look sent, sites the addresses it may be shown on.
  `CREATE TABLE IF NOT EXISTS venn_brands (
     club_id TEXT PRIMARY KEY,
     venn_id TEXT NOT NULL,
     admin_token TEXT NOT NULL,
     look TEXT NOT NULL,
     sites TEXT NOT NULL,
     updated_at INTEGER NOT NULL
   )`,
  // An organizer's changes to the brand in brand/brand.json (colors, fonts, logo, labels), as JSON.
  `CREATE TABLE IF NOT EXISTS brand_settings (
     club_id TEXT PRIMARY KEY,
     overrides TEXT NOT NULL,
     updated_at INTEGER NOT NULL
   )`,
  // Your own books, club or not (reading.js): want to read (in your order), reading, and read, with
  // a rating in halves like reviews and what you thought. finished_on is a day, 'YYYY-MM-DD'.
  `CREATE TABLE IF NOT EXISTS reader_books (
     id TEXT PRIMARY KEY,
     reader_id TEXT NOT NULL,
     title TEXT NOT NULL,
     authors TEXT,
     year INTEGER,
     cover_url TEXT,
     open_library_key TEXT,
     isbn TEXT,
     pages INTEGER,
     shelf TEXT NOT NULL DEFAULT 'want',
     position REAL,
     rating_halves INTEGER CHECK (rating_halves BETWEEN 1 AND 10),
     note TEXT,
     finished_on TEXT,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS reader_books_reader ON reader_books(reader_id, shelf)`,
  // A reader's page: its handle (stoareads.app/@handle) and whether anyone may see it.
  `CREATE TABLE IF NOT EXISTS readers (
     id TEXT PRIMARY KEY,
     handle TEXT NOT NULL UNIQUE,
     public INTEGER NOT NULL DEFAULT 0,
     updated_at INTEGER NOT NULL
   )`,
  // Covers found for the hand-picked shelves (picks.js), so each is looked up once, not per visit.
  `CREATE TABLE IF NOT EXISTS pick_covers (
     id TEXT PRIMARY KEY,
     cover_url TEXT,
     cover_checked_at INTEGER
   )`,
  // Google Books answers by exact ISBN-13 (cover-isbn.js), hits and misses, kept 30 days; and how many
  // Google calls each UTC day has used, for the daily cap. No user data in either.
  `CREATE TABLE IF NOT EXISTS gbooks_isbn (
     isbn13 TEXT PRIMARY KEY,
     result TEXT NOT NULL,
     checked_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS gbooks_calls (
     day TEXT PRIMARY KEY,
     n INTEGER NOT NULL
   )`,
  // Retired (M0, Nov 10): Next for you's stored picks, from the model call that sent a reader's titles to Claude.
  // Nothing reads or writes it now; the table stays only because dropping it is a destructive migration.
  `CREATE TABLE IF NOT EXISTS reader_next (
     reader_id TEXT PRIMARY KEY,
     picks TEXT NOT NULL,
     list_key TEXT NOT NULL,
     made_at INTEGER NOT NULL
   )`,
  // What a reader tells Stoa about books, for recommendations (signals.js). Each kind is kept apart:
  // shown and opened are exposure, never interest. Book keys are w:/p:/t: refs (signals.js bookRef).
  `CREATE TABLE IF NOT EXISTS reader_events (
     id TEXT PRIMARY KEY,
     reader_id TEXT NOT NULL,
     book_ref TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('shown', 'opened', 'saved')),
     surface TEXT,
     rec_id TEXT,
     created_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS reader_events_reader ON reader_events(reader_id, created_at)`,
  // A reader's like or dislike of a book, which they can change or clear, apart from star ratings.
  `CREATE TABLE IF NOT EXISTS reader_opinions (
     reader_id TEXT NOT NULL,
     book_ref TEXT NOT NULL,
     opinion TEXT NOT NULL CHECK (opinion IN ('like', 'dislike')),
     reasons TEXT,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (reader_id, book_ref)
   )`,
  // "Not for me", and why. until is set for "not now", which only snoozes the book.
  `CREATE TABLE IF NOT EXISTS reader_dismissals (
     reader_id TEXT NOT NULL,
     book_ref TEXT NOT NULL,
     reason TEXT NOT NULL,
     topic TEXT,
     until INTEGER,
     created_at INTEGER NOT NULL,
     PRIMARY KEY (reader_id, book_ref)
   )`,
  // Subjects a reader wants more or less of, whether to mix in others, and whether to personalise at all.
  `CREATE TABLE IF NOT EXISTS reader_taste (
     reader_id TEXT PRIMARY KEY,
     more TEXT,
     less TEXT,
     explore INTEGER NOT NULL DEFAULT 0,
     personalize INTEGER NOT NULL DEFAULT 1,
     updated_at INTEGER NOT NULL
   )`,
  // How the reader likes My Shelf drawn (per account, so a choice follows them to every device): shelf_mode 'list'
  // when they chose "Show as a list" with shelf v3, 'shelf' when they chose it back, no row until they choose.
  // Owner-only, never sent to a model or a club; erased with their books.
  `CREATE TABLE IF NOT EXISTS reader_prefs (
     reader_id TEXT PRIMARY KEY,
     shelf_mode TEXT,
     updated_at INTEGER NOT NULL
   )`,
  // Answers to quick polls on the porch (posts of kind 'poll'): one choice per member, by option index.
  `CREATE TABLE IF NOT EXISTS poll_votes (
     post_id TEXT NOT NULL,
     member_id TEXT NOT NULL,
     choice INTEGER NOT NULL,
     created_at INTEGER NOT NULL,
     PRIMARY KEY (post_id, member_id)
   )`,
  // Scheduled jobs on the cron (jobs.js): one row per job per slot (a day or a week), so a job runs
  // once per slot however often the timer fires, and a stuck or failed run shows.
  `CREATE TABLE IF NOT EXISTS job_runs (
     job TEXT NOT NULL,
     slot TEXT NOT NULL,
     started_at INTEGER NOT NULL,
     finished_at INTEGER,
     status TEXT NOT NULL,
     detail TEXT,
     PRIMARY KEY (job, slot)
   )`,
  // What each outside provider was asked to do, for budgets (usage.js): YouTube quota units by day,
  // money by month. A row is reserved before a call and settled after it, so a crash can't overspend.
  `CREATE TABLE IF NOT EXISTS provider_usage (
     id TEXT PRIMARY KEY,
     provider TEXT NOT NULL,
     day TEXT NOT NULL,
     month TEXT NOT NULL,
     units REAL NOT NULL DEFAULT 0,
     usd REAL NOT NULL DEFAULT 0,
     state TEXT NOT NULL,
     at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS provider_usage_day ON provider_usage (provider, day)`,
  // Meaning search (meaning.js): one embedding per public book text, by the text's SHA-256 and the model, so an
  // unchanged book is never embedded twice. Public catalog text only; nothing about a person.
  `CREATE TABLE IF NOT EXISTS meaning_vectors (
     hash TEXT NOT NULL,
     model TEXT NOT NULL,
     vec BLOB NOT NULL,
     at INTEGER NOT NULL,
     PRIMARY KEY (hash, model)
   )`,
  // Which text hash sits at each search-index row, per site build (meaning.js): the scheduled job writes it once per
  // build, so a search can line up the vectors even when this Worker can't fetch the site's texts at request time.
  `CREATE TABLE IF NOT EXISTS meaning_builds (
     h TEXT NOT NULL,
     model TEXT NOT NULL,
     hashes TEXT NOT NULL,
     at INTEGER NOT NULL,
     PRIMARY KEY (h, model)
   )`,
  // The offline Jev eval (jev-eval.js): one row per bundle call per run, with the served model, the
  // measured cost and the score answers only. Public catalog facts went in; nothing about readers.
  `CREATE TABLE IF NOT EXISTS jev_eval_calls (
     run TEXT NOT NULL,
     body_id TEXT NOT NULL,
     at INTEGER NOT NULL,
     served_model TEXT,
     cost_usd REAL,
     answers TEXT NOT NULL,
     PRIMARY KEY (run, body_id)
   )`,
  // The X discovery job (x-discover.js): one row per Grok request per run, with its status and cost only.
  `CREATE TABLE IF NOT EXISTS x_discover_calls (
     run TEXT NOT NULL,
     req_id TEXT NOT NULL,
     at INTEGER NOT NULL,
     status TEXT NOT NULL,
     cost_usd REAL,
     cost_estimated INTEGER NOT NULL DEFAULT 0,
     posts INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (run, req_id)
   )`,
  // X posts Grok cited, by id and URL only: never the post text or Grok's reply. author is the handle X's
  // oEmbed gives; author_listed is 1 when that handle is on the list. Re-checked at least every 25 days and
  // deleted when the post is gone (X's terms).
  `CREATE TABLE IF NOT EXISTS x_posts (
     post_id TEXT PRIMARY KEY,
     url TEXT NOT NULL,
     run TEXT NOT NULL,
     req_id TEXT NOT NULL,
     first_seen INTEGER NOT NULL,
     last_checked INTEGER,
     author TEXT,
     author_listed INTEGER
   )`,
  // Labels for those posts (x-typing.js): the book a post names, its author, how the poster relates to it, and the
  // model that said so. Never the post text. Deleted with the post.
  `CREATE TABLE IF NOT EXISTS x_post_labels (
     post_id TEXT PRIMARY KEY,
     book_title TEXT,
     book_author TEXT,
     type TEXT NOT NULL,
     model TEXT NOT NULL,
     prompt TEXT NOT NULL,
     labelled_at INTEGER NOT NULL
   )`,
  // Per-book X evidence (x-evidence.js): an X post that names a catalog book, by post id and book id, with how the
  // poster relates to it and the model that said so. tier is the poster's tier in the handle file ('trusted' or
  // 'watch'), set once oEmbed has confirmed the author; NULL until then. Never the post text. Deleted with the post.
  `CREATE TABLE IF NOT EXISTS x_book_hits (
     post_id TEXT NOT NULL,
     book_id TEXT NOT NULL,
     type TEXT NOT NULL,
     model TEXT NOT NULL,
     prompt TEXT NOT NULL,
     run TEXT NOT NULL,
     req_id TEXT NOT NULL,
     at INTEGER NOT NULL,
     tier TEXT,
     PRIMARY KEY (post_id, book_id)
   )`,
  // The open X sweep (x-sweep.js, WS-59): a post that names a book, by post id, with our labels only: the title and
  // author as Grok gave them (matched to the catalog later), how the poster relates to it, where in the thread it
  // sits (root_post_id when it is the poster's own reply or a self-thread), any tie to the book, and the poster's
  // own page URL when the post links one (never fetched or resolved here). Never the post text or Grok's text.
  // tier is the poster's tier in the handle file, set once oEmbed confirms the author (NULL for unlisted posters).
  // Deleted with the post or its root.
  `CREATE TABLE IF NOT EXISTS x_sweep_hits (
     post_id TEXT NOT NULL,
     title_key TEXT NOT NULL,
     title TEXT NOT NULL,
     author TEXT,
     type TEXT NOT NULL,
     origin TEXT NOT NULL,
     root_post_id TEXT,
     tie TEXT NOT NULL,
     own_page_url TEXT,
     design TEXT NOT NULL,
     model TEXT NOT NULL,
     prompt TEXT NOT NULL,
     run TEXT NOT NULL,
     req_id TEXT NOT NULL,
     at INTEGER NOT NULL,
     tier TEXT,
     PRIMARY KEY (post_id, title_key)
   )`,
  // Grok's own book lists: the model's opinion, never a post. Title, author
  // and rank only; every row is a lead (WS-60) and never reaches mentions, breadth or ranking.
  `CREATE TABLE IF NOT EXISTS grok_list_hits (
     run TEXT NOT NULL,
     req_id TEXT NOT NULL,
     title_key TEXT NOT NULL,
     title TEXT NOT NULL,
     author TEXT,
     rank INTEGER NOT NULL,
     model TEXT NOT NULL,
     prompt TEXT NOT NULL,
     at INTEGER NOT NULL,
     PRIMARY KEY (run, req_id, title_key)
   )`,
  // Leads from the one-off x-post-books job (Dec 22, stoa #36; v3 Dec 23): the books one X post names, with where each came from (the post's text, its
  // image, or the page it links) and that book's link. Leads only; never the post's or the page's text.
  `CREATE TABLE IF NOT EXISTS x_post_book_leads (
     run TEXT NOT NULL,
     req_id TEXT NOT NULL,
     title_key TEXT NOT NULL,
     title TEXT NOT NULL,
     author TEXT,
     source TEXT NOT NULL,
     url TEXT,
     rank INTEGER NOT NULL,
     model TEXT NOT NULL,
     prompt TEXT NOT NULL,
     at INTEGER NOT NULL,
     PRIMARY KEY (run, req_id, title_key)
   )`,
  // Single-post reads through X's own API (x-read.js, the owner Dec 23): ids, author id and handle, date, public
  // metrics and counts only, never the post's or a reply's text. Deletion: docs/X-DELETION.md.
  `CREATE TABLE IF NOT EXISTS x_reads (
     post_id TEXT PRIMARY KEY,
     author_id TEXT,
     handle TEXT,
     posted_at TEXT,
     conversation_id TEXT,
     likes INTEGER,
     reposts INTEGER,
     replies INTEGER,
     quotes INTEGER,
     bookmarks INTEGER,
     impressions INTEGER,
     images INTEGER NOT NULL DEFAULT 0,
     needs_image_read INTEGER NOT NULL DEFAULT 0,
     replies_read INTEGER NOT NULL DEFAULT 0,
     replies_status TEXT,
     replies_partial INTEGER NOT NULL DEFAULT 0,
     read_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS x_reads_read_at ON x_reads(read_at)`,
  // The catalog books a read post (source 'post') or one of its replies (source 'reply', that reply's id and author
  // id) names, matched in memory.
  `CREATE TABLE IF NOT EXISTS x_read_books (
     post_id TEXT NOT NULL,
     book_id TEXT NOT NULL,
     source_post_id TEXT NOT NULL,
     source TEXT NOT NULL,
     source_author_id TEXT,
     at INTEGER NOT NULL,
     PRIMARY KEY (post_id, book_id, source_post_id)
   )`,
  // Books a read post or reply names that are not in the catalog (Theo's ruling, Forge's guardrails, Dec 23): the
  // title, author and line index of a book-shaped line, never the line itself. Internal leads, never shown.
  `CREATE TABLE IF NOT EXISTS x_read_leads (
     post_id TEXT NOT NULL,
     source_post_id TEXT NOT NULL,
     line INTEGER NOT NULL,
     title TEXT NOT NULL,
     author TEXT NOT NULL,
     source TEXT NOT NULL,
     source_author_id TEXT,
     at INTEGER NOT NULL,
     PRIMARY KEY (post_id, source_post_id, line, title)
   )`,
  // One row per single-post read: the daily limit and the dollars, nothing else.
  `CREATE TABLE IF NOT EXISTS x_read_calls (
     post_id TEXT NOT NULL,
     at INTEGER NOT NULL,
     status TEXT NOT NULL,
     cost_usd REAL NOT NULL DEFAULT 0,
     PRIMARY KEY (post_id, at)
   )`,
  // X API pilot: one row per recent-search request, counts and dollars only.
  `CREATE TABLE IF NOT EXISTS x_api_calls (
     run TEXT NOT NULL,
     req_id TEXT NOT NULL,
     at INTEGER NOT NULL,
     status TEXT NOT NULL,
     posts_read INTEGER NOT NULL,
     cost_usd REAL NOT NULL,
     PRIMARY KEY (run, req_id)
   )`,
  // Our label on a pilot post: the catalog book its text names (matched in memory; the text is never kept), the
  // post's date and its author id. Leads only (WS-60). Deleted with the post.
  `CREATE TABLE IF NOT EXISTS x_api_hits (
     post_id TEXT NOT NULL,
     book_id TEXT NOT NULL,
     run TEXT NOT NULL,
     req_id TEXT NOT NULL,
     said_at TEXT,
     author_id TEXT,
     at INTEGER NOT NULL,
     PRIMARY KEY (post_id, book_id)
   )`,
  // X autopilot (x-autopilot.js, argmax docs/x-autopilot.md): one row per queued read the Worker sent, counts and
  // dollars only. target is a listed handle, a catalog book id, or (recheck) the post id x-read checked.
  `CREATE TABLE IF NOT EXISTS x_autopilot_calls (
     run TEXT NOT NULL,
     req_id TEXT NOT NULL,
     kind TEXT NOT NULL,
     target TEXT NOT NULL,
     at INTEGER NOT NULL,
     status TEXT NOT NULL,
     posts_read INTEGER NOT NULL,
     cost_usd REAL NOT NULL,
     picks INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (run, req_id)
   )`,
  // X autopilot leads (x-autopilot.js leadsOf): book-shaped lines from recommender and discover reads whose title the
  // catalog lacks, for Theo's intake. Kept per Forge's lead guardrails: title (16 words, 120 chars), author (6 words,
  // 80 chars), line index, post id, poster id and handle; never the post text. first = 1 on a title's first sighting.
  `CREATE TABLE IF NOT EXISTS x_autopilot_leads (
     post_id TEXT NOT NULL,
     lead_key TEXT NOT NULL,
     title TEXT NOT NULL,
     author TEXT NOT NULL,
     line INTEGER NOT NULL,
     run TEXT NOT NULL,
     req_id TEXT NOT NULL,
     author_id TEXT,
     handle TEXT,
     first INTEGER NOT NULL DEFAULT 0,
     at INTEGER NOT NULL,
     PRIMARY KEY (post_id, lead_key)
   )`,
  `CREATE INDEX IF NOT EXISTS x_autopilot_leads_key ON x_autopilot_leads (lead_key)`,
  // The X autopilot's weekly plan (x-autopilot.js weekPlan): what it learned from the finished weeks and the reads it
  // chose, stored once per week so every tick runs the same plan. reads: handles, book ids, queries; no post ids.
  `CREATE TABLE IF NOT EXISTS x_autopilot_plans (
     run TEXT PRIMARY KEY,
     at INTEGER NOT NULL,
     runs_learned INTEGER NOT NULL,
     shares TEXT NOT NULL,
     reads TEXT NOT NULL
   )`,
  // X post lookups (x-lookup.js, Atlas 22:45 UTC Nov 9): one row per lookup request, counts and dollars only.
  `CREATE TABLE IF NOT EXISTS x_lookup_calls (
     run TEXT NOT NULL,
     req_id TEXT NOT NULL,
     at INTEGER NOT NULL,
     status TEXT NOT NULL,
     posts_read INTEGER NOT NULL,
     users_read INTEGER NOT NULL,
     cost_usd REAL NOT NULL,
     PRIMARY KEY (run, req_id)
   )`,
  // Who @stoareads follows on X (the one-off x-followed-1 job, app #606, run 15:45 UTC Nov 21; Theo's spec): the account's X id and handle and the
  // real time of the response that listed it. Never the display name. Theo vets each handle into x-handles.json by hand.
  // X's confirmation of candidate handles (the one-off x-handle-check-1 and -2 jobs, app #665 and #668, both run and removed): the handle
  // as X returns it, its X id, whether the profile links one of the person's own sites, and the read time. Nothing
  // else from the profile. Theo vets each row into x-handles.json by hand.
  // Grok's candidate handles (the one-off x-grok-handles-1 job, app #665, done 17:45 UTC Nov 22, then removed): a slug and a handle, nothing else. Only a candidate:
  // X's users/by check and Theo's vetting decide.
  `CREATE TABLE IF NOT EXISTS grok_handle_candidates (
     run TEXT NOT NULL,
     slug TEXT NOT NULL,
     handle TEXT NOT NULL,
     at INTEGER NOT NULL,
     PRIMARY KEY (run, slug)
   )`,
  `CREATE TABLE IF NOT EXISTS x_handle_checks (
     run TEXT NOT NULL,
     handle TEXT NOT NULL,
     x_user_id TEXT NOT NULL,
     site_match INTEGER NOT NULL DEFAULT 0,
     read_at TEXT NOT NULL,
     PRIMARY KEY (run, handle)
   )`,
  `CREATE TABLE IF NOT EXISTS x_followed (
     run TEXT NOT NULL,
     x_user_id TEXT NOT NULL,
     handle TEXT NOT NULL,
     read_at TEXT NOT NULL,
     PRIMARY KEY (run, x_user_id)
   )`,
  // One post and claimed title: whether the post exists ('ok', 'gone' or 'hidden'), two true/false checks done in
  // memory (the post names the title; the poster promotes their own book) and whether media is attached. Never the
  // post text or the poster's name.
  `CREATE TABLE IF NOT EXISTS x_lookup_checks (
     run TEXT NOT NULL,
     post_id TEXT NOT NULL,
     title_key TEXT NOT NULL,
     status TEXT NOT NULL,
     title_ok INTEGER,
     self_promo INTEGER,
     media INTEGER,
     author_id TEXT,
     at INTEGER NOT NULL,
     PRIMARY KEY (run, post_id, title_key)
   )`,
  // YouTube channels Stoa follows (youtube.js): resolved from the approved handles, uploads playlist cached.
  `CREATE TABLE IF NOT EXISTS yt_channels (
     handle TEXT PRIMARY KEY,
     channel_id TEXT,
     uploads_id TEXT,
     resolved_at INTEGER,
     last_error TEXT
   )`,
  // YouTube videos seen, by id only: no titles or descriptions are kept. YouTube's terms ask for
  // stored API data to be refreshed or deleted within 30 days, so last_checked moves at least every 25.
  `CREATE TABLE IF NOT EXISTS yt_videos (
     video_id TEXT PRIMARY KEY,
     channel_id TEXT NOT NULL,
     published_at TEXT,
     first_seen INTEGER NOT NULL,
     last_checked INTEGER NOT NULL,
     gone INTEGER NOT NULL DEFAULT 0
   )`,
  // "Your own pick" (SPEC-CLUBS Part B, rounds.js): a round in one club, at most one open at a time (the partial
  // unique index; Forge). theme is plain text of up to 60 characters; gathering_id is NULL for "Set a date later".
  `CREATE TABLE IF NOT EXISTS club_rounds (
     id TEXT PRIMARY KEY,
     club_id TEXT NOT NULL,
     theme TEXT,
     gathering_id TEXT,
     started_at INTEGER NOT NULL,
     ended_at INTEGER
   )`,
  `CREATE INDEX IF NOT EXISTS club_rounds_club ON club_rounds(club_id, started_at)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS club_rounds_open ON club_rounds(club_id) WHERE ended_at IS NULL`,
  // One member's pick in one round. Seen by the club only while shown = 1, which the member turns on (off by default);
  // a skipped row ("Sit this one out") is seen by the member alone. Personal member data under the owner's Nov 11 opt-in
  // terms: never copied to another table, a model, a log or an email. Leaving, removal, account and club deletion
  // delete it (club.js); cover_url is only ever an address Stoa built from a cover id.
  `CREATE TABLE IF NOT EXISTS round_picks (
     round_id TEXT NOT NULL,
     club_id TEXT NOT NULL,
     member_id TEXT NOT NULL,
     skipped INTEGER NOT NULL DEFAULT 0,
     shown INTEGER NOT NULL DEFAULT 0,
     work_id TEXT,
     title TEXT,
     authors TEXT,
     cover_url TEXT,
     prompt_done INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (round_id, member_id)
   )`,
  `CREATE INDEX IF NOT EXISTS round_picks_member ON round_picks(member_id)`,
  // What a member tells the club about their pick after the gathering: their own words only, up to 600 characters.
  // Seen by the club only while that member's pick is shown. Same deletes as round_picks.
  `CREATE TABLE IF NOT EXISTS round_sharebacks (
     round_id TEXT NOT NULL,
     club_id TEXT NOT NULL,
     member_id TEXT NOT NULL,
     body TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     edited_at INTEGER,
     PRIMARY KEY (round_id, member_id)
   )`,
  `CREATE INDEX IF NOT EXISTS round_sharebacks_member ON round_sharebacks(member_id)`,
  // An account waiting out its 7 days before the daily job erases it (account-delete.js). The reader id and times only,
  // never a name or email; delete_clubs is a JSON list of the club ids that close with it (only-member clubs the
  // person saw named). Any sign-in to the account deletes the row, which cancels everything.
  `CREATE TABLE IF NOT EXISTS account_deletions (
     reader_id TEXT PRIMARY KEY,
     requested_at INTEGER NOT NULL,
     due_at INTEGER NOT NULL,
     delete_clubs TEXT NOT NULL DEFAULT '[]'
   )`,
  `CREATE INDEX IF NOT EXISTS account_deletions_due ON account_deletions(due_at)`,
];

// Columns added after a table first shipped. Each runs once; "duplicate column" means it already did.
export const MIGRATIONS = [
  // Which browser a session is on, such as "Safari on iPhone", for the list of your devices.
  `ALTER TABLE sessions ADD COLUMN device TEXT`,
  // Which kinds of club email a member wants, as JSON such as {"votes":false}. Missing kinds are on.
  `ALTER TABLE members ADD COLUMN email_prefs TEXT`,
  // The secret in a member's unsubscribe links, made the first time an email needs one.
  `ALTER TABLE members ADD COLUMN unsubscribe_token TEXT`,
  // An optional password (password.js), as a PBKDF2 hash, and when it was set.
  `ALTER TABLE members ADD COLUMN password_hash TEXT`,
  `ALTER TABLE members ADD COLUMN password_set_at INTEGER`,
  // What happened at a gathering, written afterwards, and when an organizer cancelled one.
  `ALTER TABLE gatherings ADD COLUMN recap TEXT`,
  `ALTER TABLE gatherings ADD COLUMN cancelled_at INTEGER`,
  // How many people came in all, members or not (guests, or people from before the club was on Stoa).
  `ALTER TABLE gatherings ADD COLUMN headcount INTEGER`,
  // A short note from the organizers that new members see on the Porch.
  `ALTER TABLE clubs ADD COLUMN welcome TEXT`,
  // The Venn brand template a gathering's poll was made from, so the poll can be shown in a frame.
  `ALTER TABLE venn_polls ADD COLUMN brand_id TEXT`,
  // Notes on the Painted Wall (posts of kind 'note'): the gathering's question a note answers, and
  // when (and by whom) it was brought up at the table, so someone who couldn't come knows it was.
  `ALTER TABLE posts ADD COLUMN prompt TEXT`,
  `ALTER TABLE posts ADD COLUMN raised_at INTEGER`,
  `ALTER TABLE posts ADD COLUMN raised_by TEXT`,
  // A ranking's one-line reasons, as JSON {bookId: "why"}, and whether its owner's name shows at the
  // reveal (1). Rankings saved before the reveal showed lists stay anonymous (NULL).
  `ALTER TABLE book_rankings ADD COLUMN notes TEXT`,
  `ALTER TABLE book_rankings ADD COLUMN named INTEGER`,
  // The person a membership belongs to, shared by all their memberships, for their own books (reading.js).
  `ALTER TABLE members ADD COLUMN reader_id TEXT`,
  // When Stoa last looked up a cover for a book that had none (covers.js), so a miss isn't retried
  // on every view.
  `ALTER TABLE books ADD COLUMN cover_checked_at INTEGER`,
  `ALTER TABLE reader_books ADD COLUMN cover_checked_at INTEGER`,
  // 1 when a read book is one of your favourites (reading.js, app UX sprint PR 4). NULL is not.
  `ALTER TABLE reader_books ADD COLUMN favourite INTEGER`,
  // When an organizer added this member by email (club.js), until they first sign in. NULL for
  // everyone who joined on their own or has signed in since.
  `ALTER TABLE members ADD COLUMN invited_at INTEGER`,
  // How a club chooses its next book: 'organizer' (members pitch, an organizer picks) or NULL, which
  // means members vote (books.js).
  `ALTER TABLE clubs ADD COLUMN pick_mode TEXT`,
  // How the club reads (owner 13:21Z Dec 9 2026): 'own', each member reads a book of their own and the club meets to
  // talk about them (rounds.js), or NULL, one book together. Only sets what the pick sheet and Home offer first.
  `ALTER TABLE clubs ADD COLUMN read_format TEXT`,
  // A member's rating of their own "Your own pick" book, 1-5 whole laurels (rounds.js). On the pick row, so every
  // delete of the pick takes it; the club sees it only beside a shown pick once the club has met.
  `ALTER TABLE round_picks ADD COLUMN rating INTEGER`,
  // The gathering a book was pitched at, when an organizer logged the pitches made at the table.
  `ALTER TABLE books ADD COLUMN pitched_at TEXT`,
  // When a book became up next (a vote win, an organizer's pick, a gathering about it). The club's
  // current read is the one picked first (books.js currentRead); older rows fall back to created_at.
  `ALTER TABLE books ADD COLUMN up_next_at INTEGER`,
  // A gathering that repeats: weekly, biweekly, monthly or quarterly (src/repeat.js). The next one is made when it's held.
  `ALTER TABLE gatherings ADD COLUMN repeat TEXT`,
  // A quick poll's options and close time, as JSON {options: [..], closesAt}, on posts of kind 'poll'.
  `ALTER TABLE posts ADD COLUMN poll TEXT`,
  // The book a passage on the porch comes from (posts of kind 'quote' on the club thread).
  `ALTER TABLE posts ADD COLUMN book_id TEXT`,
  // 'public' when an organizer lists the club on Explore (explore.js). NULL is private: every club
  // made before this column, and every new one unless its organizer chooses otherwise.
  `ALTER TABLE clubs ADD COLUMN visibility TEXT`,
  // Who a block is for, so organizers can see and undo it (S-S01). Older blocks have none.
  `ALTER TABLE blocks ADD COLUMN name TEXT`,
  // The member a calendar feed link belongs to, so it stops working when they leave or are removed.
  // NULL marks an older link shared by the whole club; it's retired the first time anyone is removed
  // from the club (club.js removeMember).
  `ALTER TABLE calendar_feeds ADD COLUMN member_id TEXT`,
  // When an older club-wide calendar link was retired. It then shows one "your link changed" notice.
  `ALTER TABLE calendar_feeds ADD COLUMN retired_at INTEGER`,
  // 1 while nobody has shown they own this member's email (typed at sign-up or joining, never opened
  // a link sent there). Such an address gets no club emails until it's confirmed. NULL is confirmed:
  // every member from before this column, addresses Google or GitHub verified, and ones an organizer added.
  `ALTER TABLE members ADD COLUMN email_unconfirmed INTEGER`,
  // 1 when a sign-in link was only ever sent by email, so opening it proves the address.
  `ALTER TABLE login_links ADD COLUMN emailed INTEGER`,
  // The Stoa pick a club book came from (data/BOOKS.md id: "Read with a club", Discover, nominating a
  // pick), so the club gets the same reviewed questions as its stoareads.com page (SP-02). NULL for
  // books found by search or typed in: those are never matched by title.
  `ALTER TABLE books ADD COLUMN pick_id TEXT`,
  // When an organizer hid the "Get your club going" steps on the Porch (club.js setupSteps), or
  // when the club finished them. NULL shows the steps while any is still to do.
  `ALTER TABLE clubs ADD COLUMN setup_hidden_at INTEGER`,
  // The Stoa pick an organizer said a club book is not ("Not this book", W2-3b), so the offer to
  // link them stays gone for the whole club. NULL: never declined.
  `ALTER TABLE books ADD COLUMN pick_declined TEXT`,
  // Whether this membership lets the member's own leanings shape the club's picks (signals.js
  // clubProfile). Off unless they turn it on, per club.
  `ALTER TABLE members ADD COLUMN share_taste INTEGER NOT NULL DEFAULT 0`,
  // A stoareads.com session's stoareads.app session (site-session.js), so signing out of one ends both.
  `ALTER TABLE sessions ADD COLUMN parent TEXT`,
  // Kept Google Books answers hold only { found, volume_id, sizes } (cover-isbn.js stored(); Forge and Theo, Nov 8):
  // older rows lose the title, language and links they carried, keeping only the names of the sizes they had.
  // A cache, not user data; safe to run again. The sizes subquery is wrapped in json(): from SQLite 3.54 (Node 22.23.5)
  // a subquery's JSON comes back as text, which json_object would store as a string.
  `UPDATE gbooks_isbn SET result = CASE WHEN json_extract(result, '$.found') AND json_extract(result, '$.volume_id') IS NOT NULL
     THEN json_object('found', json('true'), 'volume_id', json_extract(result, '$.volume_id'), 'sizes',
       json((SELECT json_group_array(key) FROM json_each(gbooks_isbn.result, '$.image_links')
         WHERE key IN ('smallThumbnail', 'thumbnail', 'small', 'medium', 'large', 'extraLarge'))))
     ELSE json_object('found', json('false')) END
   WHERE json_type(result, '$.title') IS NOT NULL OR json_type(result, '$.language') IS NOT NULL OR json_type(result, '$.image_links') IS NOT NULL`,
  // A Grok request that cited a post by an unlisted account (x-typing.js flagOffListRequests): its own mark, so the
  // call's status (ok, empty, ...) stays countable (Forge and Vera, #210).
  `ALTER TABLE x_discover_calls ADD COLUMN off_list INTEGER NOT NULL DEFAULT 0`,
  // When oEmbed last answered 403 for a post (x-discover.js checkPosts): a 403 can be X blocking Stoa, not the post
  // being gone, so a post is deleted on a 403 only when it is still 403 a day later.
  `ALTER TABLE x_posts ADD COLUMN forbidden_at INTEGER`,
  // 1 when only the year a read book was finished is known: finished_on is then that year's 1 January (My books
  // date editor, SPEC-PRE-SPRINT §G.3). NULL when the day or month is known.
  `ALTER TABLE reader_books ADD COLUMN finished_year_only INTEGER`,
  // When a book last went onto Reading now (ms), for the order of that shelf (SPEC-LIBRARY §7). Owner-only; NULL for
  // books that were already there before this column, and for every other shelf.
  `ALTER TABLE reader_books ADD COLUMN started_at INTEGER`,
  // The reader's own ranking dials (L6, SPEC-TUNE-RANKING §3), as {"v":1,"era":0,"depth":0,"length":0}: each an
  // integer from -2 to 2. Owner-only, never sent to a model or a club; Forget clears it.
  `ALTER TABLE reader_taste ADD COLUMN tune TEXT`,
  // The poster's X id on a lookup check (x-lookup.js), for distinct-poster breadth on gated x4 hits. An id only.
  `ALTER TABLE x_lookup_checks ADD COLUMN author_id TEXT`,
  // The genres a reader asked for more or less of (G4, genre-taste.js), as JSON lists of the 19 ids. NULL until they
  // choose one: "Your taste" then shows genres derived from more/less. Owner-only, never sent to a model, a log or a
  // club; Forget and account deletion clear them with the row. Down: left unused, never dropped without the owner.
  `ALTER TABLE reader_taste ADD COLUMN more_genres TEXT`,
  `ALTER TABLE reader_taste ADD COLUMN less_genres TEXT`,
  // When an organizer took a past read off the club's shelf ("Remove from our shelf", slice 7). A soft hide: the book,
  // its reviews and talk stay, and NULL (Undo) puts it back. Hidden books leave the wall, the club's public page and
  // the club's ranking. Down: left unused, never dropped without the owner.
  `ALTER TABLE books ADD COLUMN hidden_at INTEGER`,
  // Account deletion (sprint 6, account-delete.js): when this session last re-entered its password for the delete
  // screen, and whether its sign-in just cancelled a pending deletion (for the one "Your account is back" banner).
  `ALTER TABLE sessions ADD COLUMN reauth_at INTEGER`,
  `ALTER TABLE sessions ADD COLUMN restored INTEGER`,
  // "In clubs" (SPEC-IN-CLUBS-BATCH): each person's own switch per membership, and the organiser's for the club. Both
  // off until turned on. The daily club-counts job reads them; the labels table holds a catalog id and its bucket only.
  `ALTER TABLE members ADD COLUMN count_books INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE clubs ADD COLUMN allow_count INTEGER NOT NULL DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS club_count_labels (
     work_id TEXT PRIMARY KEY,
     label TEXT NOT NULL
   )`,
  // SPEC-SCHEDULING-VENN S2: a date poll's times and when its answers close, its ranking (top five future times, for
  // the organizer's email), and when a gathering whose poll ended without a date became "No date found" ('undated').
  `ALTER TABLE venn_polls ADD COLUMN options TEXT`,
  `ALTER TABLE venn_polls ADD COLUMN deadline INTEGER`,
  `ALTER TABLE venn_polls ADD COLUMN ranked TEXT`,
  `ALTER TABLE gatherings ADD COLUMN undated_at INTEGER`,
  // S2 auto-pick (the owner's card, 16:27 UTC Nov 14): when Stoa set the date itself, 48 hours after the deadline.
  `ALTER TABLE gatherings ADD COLUMN auto_set_at INTEGER`,
  // SPEC-SCHEDULING-VENN S1 and S3: who planned a gathering (the "Pick your dates" email names them), and which members
  // have answered its date poll. Only (gathering, member): Venn is never told who a member is. `how` is 'frame' (the
  // member answered in the framed poll, signed in), 'host' (the organizer's own answer, sent with the poll: S6) or 'name' (a unique display name in the club matched on Venn).
  `ALTER TABLE gatherings ADD COLUMN created_by TEXT`,
  `CREATE TABLE IF NOT EXISTS poll_answers (
     gathering_id TEXT NOT NULL,
     member_id TEXT NOT NULL,
     answered_at INTEGER NOT NULL,
     how TEXT NOT NULL,
     PRIMARY KEY (gathering_id, member_id)
   )`,
  // SPEC-SCHEDULING-VENN S5: a poll by parts of the day ('parts': each option is one morning, afternoon or evening in
  // the club's zone) and the gathering's length, for the time the organizer or auto-pick sets inside the part.
  `ALTER TABLE venn_polls ADD COLUMN layout TEXT`,
  `ALTER TABLE venn_polls ADD COLUMN length_minutes INTEGER`,
  // S6/S7: 1 once the organizer's own answer went to Venn with the poll (hostAnswers). Venn then still lets the times
  // change until someone else answers, so Stoa offers "Change the times" while responses <= host_answered.
  `ALTER TABLE venn_polls ADD COLUMN host_answered INTEGER`,
  // "Show Stoa’s book of the month on club home" (SPEC-BOOK-OF-MONTH §4a): 1 once the organizer turns the line off.
  // On (0) by default. Down: left unused, never dropped without the owner.
  `ALTER TABLE clubs ADD COLUMN botm_hidden INTEGER NOT NULL DEFAULT 0`,
  // A club book's ratings stay sealed from the moment the club picks it (up next) until an organizer reveals
  // them, with its place in the club ranking, all at once (23:14 UTC Nov 21: "I want it to be surprise").
  // 1 sealed, 0 revealed, NULL never sealed (past reads added straight to the shelf, and every book before this).
  `ALTER TABLE books ADD COLUMN ratings_sealed INTEGER`,
  `ALTER TABLE books ADD COLUMN ratings_revealed_at INTEGER`,
  // The book a club was already reading when this shipped is sealed too. Safe to run again: it only touches
  // up-next books never sealed or revealed, and every way into up next seals one (books.js).
  `UPDATE books SET ratings_sealed = 1 WHERE status = 'up_next' AND ratings_sealed IS NULL`,
  // Shelves are public by default. Whether others see what you wrote about each book:
  // 1 shows it. A page made public before this already showed notes, so it keeps them; a private page's notes were
  // written for you alone, so they stay yours. Safe to run again: it only fills rows never set. Down: left unused.
  `ALTER TABLE readers ADD COLUMN share_notes INTEGER`,
  `UPDATE readers SET share_notes = public WHERE share_notes IS NULL`,
  // 1 while My Shelf owes the member a one-time "Your shelf is now public" notice (pages made public by default).
  `ALTER TABLE readers ADD COLUMN public_notice INTEGER`,
  // A reader's yearly reading goal (UX audit Nov 28 row 5). Only the number: progress is counted from the Read books finished
  // that year, so it never drifts. Seen by whoever may see the reader's page. Account deletion and forgetReaderIfAlone
  // erase it with the books. Down: left unused, never dropped without the owner.
  `CREATE TABLE IF NOT EXISTS reader_goals (
     reader_id TEXT NOT NULL,
     year INTEGER NOT NULL,
     target INTEGER NOT NULL CHECK (target BETWEEN 1 AND 365),
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (reader_id, year)
   )`,
  // Personal API keys for the developer API and the Stoa SDK (dev-api.js, docs/DEVELOPER-API.md). Only the SHA-256
  // hash of a key is kept, with its first characters to tell keys apart in Settings. Revoked keys keep their row
  // (revoked_at) so a leaked key's use can be traced; account deletion erases them all. Down: left unused.
  `CREATE TABLE IF NOT EXISTS api_keys (
     id TEXT PRIMARY KEY,
     reader_id TEXT NOT NULL,
     name TEXT NOT NULL,
     prefix TEXT NOT NULL,
     key_hash TEXT NOT NULL UNIQUE,
     scopes TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     last_used_at INTEGER,
     revoked_at INTEGER
   )`,
  `CREATE INDEX IF NOT EXISTS api_keys_reader ON api_keys(reader_id, revoked_at)`,
  // The club reading room (UX audit Nov 28, rows 7 and 8). How far into a book you are, 0 to 100: the same number on
  // My Shelf's Reading now and in your club's room. Owner-only unless the member shares it with their club (below).
  `ALTER TABLE reader_books ADD COLUMN progress INTEGER`,
  // Whether this membership shows the club how far you've read: NULL until asked once, then
  // 1 or 0. Never shown outside the club.
  `ALTER TABLE members ADD COLUMN share_progress INTEGER`,
  // Where its writer was in the book when they posted (0 to 100), so the room folds posts from further in than you.
  `ALTER TABLE posts ADD COLUMN at_pct INTEGER`,
  // The reading goal for a gathering: in words ("the end of chapter 6") and, optionally, as a percentage for the
  // marker on the room's progress line.
  `ALTER TABLE gatherings ADD COLUMN read_to TEXT`,
  `ALTER TABLE gatherings ADD COLUMN read_to_pct INTEGER`,
  // The live reveal: when an organizer opened it for a sealed book, so Club Home shows everyone who
  // has voted (never what) until the organizer reveals the ratings on every screen at once. NULL when never opened.
  `ALTER TABLE books ADD COLUMN reveal_started_at INTEGER`,
  // Invite-only Stoa (invites.js): one-time invite links each account makes, at most 10 (admins have no limit). The
  // code is shown to its maker, as a club's invite_code is. note is the maker's own "who it's for", never shown to
  // anyone else. used_by is the account that joined with it; erased with that account (reader erase).
  `CREATE TABLE IF NOT EXISTS invites (
     code TEXT PRIMARY KEY,
     reader_id TEXT NOT NULL,
     note TEXT,
     created_at INTEGER NOT NULL,
     used_at INTEGER,
     used_by TEXT,
     revoked_at INTEGER
   )`,
  `CREATE INDEX IF NOT EXISTS invites_reader ON invites(reader_id, revoked_at)`,
  // Phone notifications (push.js): each device a reader turned them on for. endpoint is the browser's push service
  // address for it, p256dh and auth its keys (needed to encrypt for it), session_id the sign-in it was turned on in: once
  // that session ends (sign-out anywhere, Sign out other devices, expiry) the device gets nothing and is forgotten.
  // Erased with the account (reader erase).
  `CREATE TABLE IF NOT EXISTS push_devices (
     endpoint TEXT PRIMARY KEY,
     reader_id TEXT NOT NULL,
     p256dh TEXT NOT NULL,
     auth TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     used_at INTEGER,
     session_id TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS push_devices_reader ON push_devices(reader_id)`,
  // Text messages (sms.js): one number per membership, 'pending' until it replies YES, 'on', or 'stopped' after
  // STOP. Deleted with the membership and the club. sms_stops remembers numbers that texted STOP, so Stoa never
  // asks them again (carriers require honouring it); a YES or START from that number removes it.
  `CREATE TABLE IF NOT EXISTS sms_numbers (
     member_id TEXT PRIMARY KEY,
     club_id TEXT NOT NULL,
     phone TEXT NOT NULL,
     status TEXT NOT NULL,
     asked_at INTEGER,
     confirmed_at INTEGER,
     created_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS sms_numbers_phone ON sms_numbers(phone)`,
  `CREATE INDEX IF NOT EXISTS sms_numbers_club ON sms_numbers(club_id, status)`,
  `CREATE TABLE IF NOT EXISTS sms_stops (
     phone TEXT PRIMARY KEY,
     at INTEGER NOT NULL
   )`,
  // Every "Reply YES" text sent in the last day, for the caps in sms.js (askAllowed). Rows older than a day are
  // pruned on the next ask, and go with the membership and the club.
  `CREATE TABLE IF NOT EXISTS sms_asks (
     club_id TEXT NOT NULL,
     member_id TEXT NOT NULL,
     phone TEXT NOT NULL,
     at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS sms_asks_at ON sms_asks(at)`,
  // x-post-books v3: the poster's handle on each lead, so a deletion by account finds its rows (Forge, #42).
  `ALTER TABLE x_post_book_leads ADD COLUMN handle TEXT`,
];

export function d1Adapter(d1) {
  const stmt = (sql, params = []) => d1.prepare(sql).bind(...params);
  return {
    run: (sql, params) => stmt(sql, params).run(),
    all: async (sql, params) => (await stmt(sql, params).all()).results,
    first: (sql, params) => stmt(sql, params).first(),
    // D1 runs a batch as one transaction: all of it happens, or none of it.
    batch: (statements) => d1.batch(statements.map(([sql, params]) => stmt(sql, params))),
    // Several reads in one round trip to D1 (For you, Forge's WS-9 timing): each statement's rows.
    readMany: async (statements) => (await d1.batch(statements.map(([sql, params]) => stmt(sql, params)))).map((r) => r.results),
  };
}

export function sqliteAdapter(db) {
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  return {
    run: async (sql, params = []) => db.prepare(sql).run(...params),
    all: async (sql, params = []) => db.prepare(sql).all(...params),
    first: async (sql, params = []) => db.prepare(sql).get(...params) ?? null,
    batch: async (statements) => {
      db.exec('BEGIN');
      try {
        for (const [sql, params = []] of statements) db.prepare(sql).run(...params);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    readMany: async (statements) => statements.map(([sql, params = []]) => db.prepare(sql).all(...params)),
  };
}

// A fingerprint of SCHEMA and MIGRATIONS. A database that already has this one is up to date, so a
// new Worker isolate checks it with one query instead of running every statement again.
export const SCHEMA_VERSION = (() => {
  let h = 5381;
  for (const ch of [...SCHEMA, ...MIGRATIONS].join('\n')) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return `${SCHEMA.length}.${MIGRATIONS.length}.${h.toString(36)}`;
})();

async function schemaIsCurrent(adapter) {
  try {
    const row = await adapter.first('SELECT value FROM stoa_meta WHERE key = ?', ['schema']);
    return row?.value === SCHEMA_VERSION;
  } catch {
    return false; // No stoa_meta table yet: a new database, or one set up before it existed.
  }
}

// Wraps an adapter so the schema is created once, on first use. If setting it up fails (D1 can
// briefly refuse a query), the next request tries again instead of failing for the isolate's life.
export function createDb(adapter) {
  let ready;
  const setUp = async () => {
    if (await schemaIsCurrent(adapter)) return;
    for (const sql of SCHEMA) await adapter.run(sql, []);
    for (const sql of MIGRATIONS) {
      try {
        await adapter.run(sql, []);
      } catch (e) {
        if (!/duplicate column/i.test(String(e?.message))) throw e;
      }
    }
    await adapter.run('CREATE TABLE IF NOT EXISTS stoa_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)', []);
    await adapter.run('INSERT OR REPLACE INTO stoa_meta (key, value) VALUES (?, ?)', ['schema', SCHEMA_VERSION]);
  };
  const migrate = () =>
    (ready ??= setUp().catch((e) => {
      ready = undefined;
      throw e;
    }));
  return {
    migrate,
    run: async (sql, params = []) => (await migrate(), adapter.run(sql, params)),
    all: async (sql, params = []) => (await migrate(), adapter.all(sql, params)),
    first: async (sql, params = []) => (await migrate(), adapter.first(sql, params)),
    /** Runs [sql, params] statements as one transaction: all of them, or none if any fails. */
    batch: async (statements) => (await migrate(), adapter.batch(statements)),
    /** Runs read-only [sql, params] statements together (one round trip on D1); returns each one's rows. */
    readMany: async (statements) => (await migrate(), adapter.readMany(statements)),
  };
}
