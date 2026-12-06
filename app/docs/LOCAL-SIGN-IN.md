# Testing the one sign-in locally

`npm run dev:auth` runs stoareads.app and stoareads.com together on your machine, joined by the same
service binding production uses, with a fresh local database and one fake account. Nothing in it reaches
Cloudflare, production data, real members or any secret. It needs a stoareads-website checkout next to
this repo, or `npm run dev:auth -- --site <path>`.

|               |                                                                                              |
| ------------- | -------------------------------------------------------------------------------------------- |
| stoareads.app | http://127.0.0.1:8787                                                                        |
| stoareads.com | http://localhost:8788 (built with the sign-in on, in a copy under `.wrangler/dev-auth/site`) |
| Fake account  | Local Test Reader, reader@example.invalid                                                    |

The script prints a one-time sign-in link for the app and a ready app session cookie. The two sites use
different host names because cookies ignore the port.

A round trip: open the sign-in link, then on http://localhost:8788 choose Sign in. You land back on the
page you started from, signed in, and Save adds books to the fake account's list. Sign out on either site
ends both sessions.

It stops if either repo has a `.dev.vars` or `.env`, because wrangler would load it. Each run starts over
with a new database.
