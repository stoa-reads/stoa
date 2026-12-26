# The newsletter route

The owner's newsletter collects its stories in a GitHub Actions job. `src/newsletter.js` lets that one job use the xAI, OpenRouter and YouTube keys this Worker already has, so no key is copied anywhere.

| Call                           | Sends                                                                  | Gets back                                                         | Limit                               |
| ------------------------------ | ---------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------- |
| `POST /api/newsletter/x`       | `{ handles, from, to }`: up to 20 public X accounts and at most 8 days | `{ status, links, costUsd }`: links to posts, none of Grok's text | 1 a UTC day                         |
| `POST /api/newsletter/jev`     | `{ state, questions }`: up to 5 strings and 6 questions, 12,000 bytes  | `{ model, answers, usage: { cost } }`                             | 600 a UTC day                       |
| `POST /api/newsletter/youtube` | `{ ask, ... }`: one of the four reads below                            | `{ items, next }`: public facts about channels or videos          | 400 reads and 20 searches a UTC day |

The YouTube reads, through the official API only, never captions:

- `{ ask: 'channel', handle }`: a channel's id, title and uploads list
- `{ ask: 'uploads', playlist, page? }`: up to 50 video ids with their dates
- `{ ask: 'videos', ids }`: up to 50 videos' titles, channels, dates, lengths and descriptions
- `{ ask: 'search', q, after, before }`: up to 25 video ids from at most 8 days

The first two share $5 a month, and YouTube is free. The Jev model is in the code too, because the amount reserved for each call comes from its price. The limits are in the code, so a setting can't raise them. The X search also counts against Grok's own monthly cap.

## Who can call it

The job sends a GitHub Actions identity token (OpenID Connect) as `Authorization: Bearer`, asked for with the audience `stoa-newsletter`. The route checks GitHub's signature, the issuer, audience and expiry, and that the token names the one repository, workflow file and branch in the settings, on a scheduled or manual run. Everything else gets 404. It answers on stoareads.app only.

## Settings

Set as Worker vars where production is deployed. None is a secret, but they name a private repository.

- `NEWSLETTER`: `on`, or anything else for off
- `NEWSLETTER_REPO_ID`: the repository's numeric id
- `NEWSLETTER_WORKFLOW_REF`: `owner/repo/.github/workflows/file.yml@refs/heads/branch`

To switch the route off, take out `NEWSLETTER` and deploy.

## What is kept

Counts and dollars in `provider_usage`, one row a day for each kind of call, under `newsletter`. No request, answer, post, video or token is stored or logged. The route reads nothing about readers or clubs.

Statuses after a good token: 400 for a request it can't use, 402 at the monthly cap, 429 at the daily limit, 502 when Jev or YouTube didn't answer (with a short `reason`, such as `status 402`; never the provider's own text), 503 when that key is missing.
