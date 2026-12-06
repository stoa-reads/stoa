# Outside sources and their terms

Notes on what Stoa may do with data from outside services. These are working judgments, not legal advice.

## X (posts found by the discovery job)

What Stoa does (src/x-discover.js, src/x-typing.js):

- Grok's X search (xAI) names post ids. Stoa stores the post id, its URL and its author handle, and checks each id
  on X's public oEmbed endpoint (publish.twitter.com/oembed) when first seen and again every 25 days or less.
  A post is deleted, with any label, on a 404; on a 403 only when it is still 403 a day later, and never in a
  check run that meets 3 403s in a row or 403s on more than 20% of its checks (then the run stops as blocked).
- The typing job (off by default, `X_TYPING`) reads the oEmbed html of a post in memory, has Workers AI label it
  with {book title, book author, type}, and stores only that label and the model's name. The post text is never
  stored, logged, returned, shown or used to train anything. The labels are internal leads for a human check,
  never shown on a page.

What the terms say (read 8 Nov 2026):

- Developer Agreement, docs.x.com/developer-terms/agreement. "X Content" is "Posts, the unique identification
  number generated for each Post, X end user profile information, and any other data and information made
  available to you through the X API or by any other means authorized by X, and any copies and derivative works
  thereof." oEmbed html is very likely X Content under "any other means authorized by X".
- Section II.A.1 licenses you to "Use the X API to integrate X Content into your Services or conduct analysis of
  the X Content, as explicitly approved by X". This is the only clause that grants analysis, and it is
  conditioned on X's explicit approval.
- Section III.A(k) forbids using X Content "to fine-tune or train a foundation or frontier model". Stoa does not.
- Section III.A(d) forbids distributing or creating "derivative works" of X Content. The labels are kept
  internal and never distributed, but a label is arguably derived from the post.
- Developer Policy, docs.x.com/developer-terms/policy. It has no rule naming automated classification. Stored X
  Content must be kept current with X, which the 25-day re-check and deletion do.
- Neither document mentions oEmbed by name. X for Websites (embeds) is described as a display product.

Reading: nothing bans in-memory classification outright, but the only clause that grants analysis requires X's
explicit approval, and oEmbed is offered for display. So the typing job ships switched off until that question is
decided. The alternative needing no model reading is a person opening the posts on X and typing them by hand.

## xAI (Grok) labels for those posts

Atlas, 16:10 UTC Nov 8: no Stoa model reads oEmbed text. Instead Grok's x_search, xAI's own authorised access to
X, reads each kept post on xAI's side and answers one label per post, {post_id, book_title, book_author, type}
(src/x-label.js). Stoa stores only those labels, with the model and prompt. Grok's reply is parsed in memory and
dropped, never stored, logged or returned.

xAI Enterprise Terms of Service (x.ai/legal/enterprise/terms-of-service, page last updated 23 Dec 2024, read
8 Nov 2026):

- 3.4 and 4.1: the customer owns the Output.
- 3.4: the customer may not represent Output as human-generated, or use it to train machine learning models.
  It must "evaluate the accuracy of any Output as appropriate for Customer's use case". Stoa does this with the
  human check (algo-v2/a7/HUMAN-CHECK.md) and Vera's sanity check, and labels never reach a page by themselves.
- 3.5: parts of the service may carry third-party terms, which win in a conflict. X's terms above still apply to
  the post ids Stoa keeps.
- Nothing in it restricts storing a short label derived from a search result.
