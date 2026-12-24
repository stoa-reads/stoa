# Deleting X data within 24 hours

The X pilot's terms say that when X or a person asks, we delete what we hold about a post or an account within 24 hours. This page lists every D1 table that holds data from X or about X accounts, and the key to delete by. Post text is never stored, so there is none to delete.

Deleting real data needs the request itself as the go-ahead: a request from X, or from the person whose account it is, passed on by the owner. Run the statements against the `stoa` D1 database, then check that the counts are 0.

## By post (X asks us to remove a post)

| Table               | Key                           |
| ------------------- | ----------------------------- |
| `x_posts`           | `post_id`                     |
| `x_post_labels`     | `post_id`                     |
| `x_book_hits`       | `post_id`                     |
| `x_sweep_hits`      | `post_id`, and `root_post_id` |
| `x_api_hits`        | `post_id`                     |
| `x_lookup_checks`   | `post_id`                     |
| `grok_list_hits`    | `req_id` = `post:<post id>`   |
| `x_post_book_leads` | `req_id` = `post:<post id>`   |
| `x_discover_calls`  | `req_id` = `post:<post id>`   |
| `x_reads`           | `post_id`                     |
| `x_read_books`      | `post_id`, `source_post_id`   |
| `x_read_calls`      | `post_id`                     |
| `x_read_leads`      | `post_id`, `source_post_id`   |
| `x_autopilot_calls` | `target` on recheck rows      |
| `x_autopilot_leads` | `post_id`                     |

```sql
DELETE FROM x_posts WHERE post_id = ?1;
DELETE FROM x_post_labels WHERE post_id = ?1;
DELETE FROM x_book_hits WHERE post_id = ?1;
DELETE FROM x_sweep_hits WHERE post_id = ?1 OR root_post_id = ?1;
DELETE FROM x_api_hits WHERE post_id = ?1;
DELETE FROM x_lookup_checks WHERE post_id = ?1;
DELETE FROM grok_list_hits WHERE req_id = 'post:' || ?1;
DELETE FROM x_post_book_leads WHERE req_id = 'post:' || ?1;
DELETE FROM x_discover_calls WHERE req_id IN ('post:' || ?1, 'ask:' || ?1);
DELETE FROM x_post_book_leads WHERE url = ?1;
DELETE FROM x_read_books WHERE post_id = ?1 OR source_post_id = ?1;
DELETE FROM x_read_leads WHERE post_id = ?1 OR source_post_id = ?1;
DELETE FROM x_reads WHERE post_id = ?1;
DELETE FROM x_read_calls WHERE post_id = ?1;
DELETE FROM x_autopilot_calls WHERE kind = 'recheck' AND target = ?1;
DELETE FROM x_autopilot_leads WHERE post_id = ?1;
```

## By account (a person, or X, asks us to remove an account)

You need both the handle and the X user id. `x_handle_checks` and `x_followed` map one to the other.

| Table                    | Key                                                         |
| ------------------------ | ----------------------------------------------------------- |
| `x_followed`             | `x_user_id`, `handle`                                       |
| `x_handle_checks`        | `x_user_id`, `handle`                                       |
| `grok_handle_candidates` | `handle` (Grok's suggestion for a person; it holds no X id) |
| `x_post_book_leads`      | `handle` (lowercase)                                        |
| `x_reads`                | `author_id`, `handle` (lowercase)                           |
| `x_read_books`           | `source_author_id`, and the rows of that account's reads    |
| `x_read_leads`           | `source_author_id`, and the rows of that account's reads    |
| `x_posts`                | `author` (the handle)                                       |
| `x_api_hits`             | `author_id`                                                 |
| `x_lookup_checks`        | `author_id`                                                 |
| `x_autopilot_calls`      | `target` on recommender rows (the handle, lowercase)        |
| `x_autopilot_plans`      | the handle inside `reads` (whole weekly plans go)           |
| `x_autopilot_leads`      | `author_id`, `handle`                                       |

```sql
-- ?1 = X user id, ?2 = handle (compared case-insensitively)
DELETE FROM x_book_hits WHERE post_id IN (SELECT post_id FROM x_posts WHERE lower(author) = lower(?2));
DELETE FROM x_post_labels WHERE post_id IN (SELECT post_id FROM x_posts WHERE lower(author) = lower(?2));
DELETE FROM x_sweep_hits WHERE post_id IN (SELECT post_id FROM x_posts WHERE lower(author) = lower(?2));
DELETE FROM x_posts WHERE lower(author) = lower(?2);
DELETE FROM x_autopilot_calls WHERE kind = 'recheck' AND target IN (SELECT post_id FROM x_api_hits WHERE author_id = ?1);
DELETE FROM x_api_hits WHERE author_id = ?1;
DELETE FROM x_lookup_checks WHERE author_id = ?1;
DELETE FROM x_followed WHERE x_user_id = ?1 OR lower(handle) = lower(?2);
DELETE FROM x_handle_checks WHERE x_user_id = ?1 OR lower(handle) = lower(?2);
DELETE FROM grok_handle_candidates WHERE lower(handle) = lower(?2);
DELETE FROM x_post_book_leads WHERE handle = lower(?2);
DELETE FROM x_read_books WHERE source_author_id = ?1;
DELETE FROM x_read_leads WHERE source_author_id = ?1;
DELETE FROM x_read_leads WHERE post_id IN (SELECT post_id FROM x_reads WHERE author_id = ?1 OR handle = lower(?2));
DELETE FROM x_read_books WHERE post_id IN (SELECT post_id FROM x_reads WHERE author_id = ?1 OR handle = lower(?2));
DELETE FROM x_read_calls WHERE post_id IN (SELECT post_id FROM x_reads WHERE author_id = ?1 OR handle = lower(?2));
DELETE FROM x_reads WHERE author_id = ?1 OR handle = lower(?2);
DELETE FROM x_autopilot_calls WHERE kind = 'recommender' AND target = lower(?2);
DELETE FROM x_autopilot_leads WHERE author_id = ?1 OR handle = lower(?2);
DELETE FROM x_autopilot_plans WHERE instr(reads, '"target":"' || lower(?2) || '"') > 0;
```

Deleting a plan is safe: the autopilot re-plans the week on its next tick, from the calls that are left, so what it
learned about the account goes with them.

The account also has to come out of `src/eval/x-handles.json` (and Theo's sheets in the project folder) through a PR merged the same day, and out of the autopilot's pool: argmax `node scripts/x-plan.mjs --write` after the bundle change, in the same PR.

## The ranking's copy (argmax-books)

Counted picks are also copied to the private argmax-books repo for the ranking each week (`stoa/evidence/x/picks.jsonl` and the `doc:x:` rows of `stoa/data/evidence/published/`): post id, book id, poster's X user id and dates, never text. The weekly copy is a snapshot, so a pick deleted from D1 leaves with the next run, but that can take up to a week. To meet 24 hours, after the D1 statements above also open an argmax PR that removes the post's rows (by post: every line with that `post_id` and every `doc:x:<post_id>` row; by account: every line with that `author_id` and its `doc:x:` rows), and merge it. The next ranking rebuild then drops the pick.

## When adding a table

Any new table that stores an X post id, X user id or handle gets a row here in the same PR.
