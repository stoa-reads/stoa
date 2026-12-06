# Stoa's brand

Stoa's look is data plus one small system. The data (name, colors, fonts, logo, labels and voice)
lives in [`brand/brand.json`](../brand/brand.json), and an organizer can override most of it for
their club from **Club settings, Club look** (`/club/settings`). The system (type scale, spacing, shapes and the rules
below) lives in [`public/styles.css`](../public/styles.css), and
[`test/styles.test.js`](../test/styles.test.js) keeps it from drifting. This file is the brand guide. It is for developing Stoa and is not
published in the app or on the website.

## The direction: the Painted Porch

Zeno taught under the Stoa Poikile, the Painted Porch of Athens, a colonnade hung with murals.
Stoa is that porch for a book club: open, calm, a little classical, never loud.

- **Color** is ink on cool white paper. Egyptian blue is the one color that acts (buttons, links,
  the panel) and marks where you are (the tab or page you are on). Cinnabar is kept for
  destructive actions. Yellow ochre is for rating stars only. Malachite confirms. The website,
  stoareads.com, uses the same colors.
- **Type** has two faces with two jobs: Literata for names (headings, book titles, the wordmark,
  set at weight 600 with tight tracking), Inter for everything you read and tap (posts, reviews,
  buttons, labels, dates). No capitals anywhere, the wordmark included.
- **Shape** is calm and current: 10px corners on controls, 16px on cards, the panel and sheets,
  2px on covers. Cards are white surfaces with a hairline edge and a soft shadow (`--lift`); lists
  inside them are separated by hairlines. The header and the phone tab bar are frosted glass. The
  panel is one deep brand gradient with its facts in small glass chips: no stripes, no rules.
- **The mark** is a lintel over three book spines, the last one leaning on the next, so the porch is
  also a shelf. It is one color, and nothing in it is thinner than an eighth of its height, so it
  reads at 16px. The app icon puts it in white on an Egyptian-blue tile. The website keeps outlined
  copies of the mark and the "Stoa" wordmark in its `brand/` folder.

## The porch, used sparingly

The building itself appears in three places, and only there:

- **Light through the colonnade.** Soft bands across the club's panel, as if the sun came in between
  columns. They lean with the time of day on the reader's clock (from the left in the morning, the
  right in the evening) and are gone after dark. `.panel::before` in styles.css, `setSun()` in app.js.
- **The colonnade.** `public/img/colonnade.svg`, a front elevation (cornice, triglyphs, six Doric
  columns, three steps), used as a CSS mask so it takes any club's color. It sits under the sign-in.
- **Link previews.** `public/img/og.png` and `og-invite.png` (1200x630). `src/share.js` fills the
  preview tags per link: invites say "Join <club> on Stoa", a single-club Stoa names its club.

No meanders, laurels or marble textures: one building, drawn plainly.

## The system

| Token                                                 | Values                                                                        |
| ----------------------------------------------------- | ----------------------------------------------------------------------------- |
| `--t-display`, `--t-title`, `--t-section`, `--t-item` | Literata headings, fluid between a phone and a laptop                         |
| `--t-read`, `--t-ui`, `--t-label`, `--t-meta`         | Reading text 17 to 18px; Inter 15, 14 semibold, 13                            |
| `--s1` to `--s9`                                      | Spacing: 4, 8, 12, 16, 24, 32, 48, 64, 96px                                   |
| `--r-control`, `--r-card`, `--r-cover`, `--r-pill`    | 0.625 of the brand radius, the brand radius, 2px, fully round                 |
| `--lift`, `--lift-hover`, `--press`, `--float`        | Card shadow and its hover; the pressed edge on buttons; menus, sheets, toasts |
| `--glass`, `--edge`                                   | Frosted header and tab bar; the hairline edge on cards                        |
| `--quick`, `--move`                                   | 120ms color changes; 240ms for things that rise and fade                      |
| `--rule`, `--wash`, `--raised`, `--panel`, `--frieze` | Hairlines, quiet fills, the raised surface, the panel, the you-are-here rule  |

The rules the test enforces: no raw font sizes, spacing, radii or shadows outside `:root`; no
capitals except the wordmark; no middle-dot meta strings ("David Grann, 2023", not "David Grann ·
2023"). The rules it can't: sentence case everywhere; labels differ by weight, not color or case;
no pill buttons, no cream, no terracotta; motion is color only on hover, a short rise for things
that appear, and nothing for people who ask for less motion.

## Changing the brand

**For one club**, sign in as an organizer and open **Club settings** (from the account menu). **Club look** previews changes as
you make them; **Save the look** applies them for everyone. Only values that differ from
`brand/brand.json` are stored, so later changes to the defaults still reach the club. **Reset to
the defaults** removes the club's changes.

**For every club on a deployment**, edit `brand/brand.json` and restart the Node server or redeploy
the Worker.

## Fields

| Field                                  | What it does                                                                            | Editable in the app |
| -------------------------------------- | --------------------------------------------------------------------------------------- | ------------------- |
| `name`                                 | The app's name in the header wordmark, the installed app and the page title.            | Yes                 |
| `tagline`, `description`               | Used in the install manifest.                                                           | Tagline             |
| `story`                                | The origin story, kept with the brand for reference.                                    | No                  |
| `colors.light`, `colors.dark`          | Twelve color roles per mode, as `#RRGGBB`. See below.                                   | Yes                 |
| `colorNames`                           | The pigment names shown in the club look editor.                                        | No                  |
| `type.display`, `type.body`, `type.ui` | One of the bundled fonts (Literata, Inter, Tenor Sans, Marcellus) or a system font.     | Yes                 |
| `type.baseSize`, `type.scale`          | Body size in px (14 to 22) and the ratio between heading sizes (1.1 to 1.5).            | Yes                 |
| `shape.radius`                         | Corner radius in px (0 to 24).                                                          | Yes                 |
| `shape.ornament`                       | `dentils`, `meander` or `none`.                                                         | Yes                 |
| `logo.columns`                         | No longer used: the mark always has three spines.                                       | Yes                 |
| `logo.image`                           | An uploaded PNG, JPEG or WebP logo that replaces the mark.                              | Yes (upload)        |
| `labels`                               | What the app calls home, gatherings, the shelf and past reads.                          | Yes                 |
| `voice`                                | The writing guide shown on the brand page: summary, principles, words to use and avoid. | No                  |

### Color roles

| Role                                  | Used for                                          |
| ------------------------------------- | ------------------------------------------------- |
| `background`                          | The page                                          |
| `surface`                             | Inputs and the few raised things                  |
| `ink`, `inkSoft`                      | Text and secondary text                           |
| `line`                                | Borders and rules                                 |
| `primary`, `primaryDeep`, `onPrimary` | Buttons, links, the panel; hover; text on primary |
| `accent`                              | Cinnabar: destructive actions                     |
| `highlight`                           | Star ratings                                      |
| `success`, `danger`                   | Confirmations; remove and errors                  |

Keep text roles at a 4.5:1 contrast ratio or better against `background` and `surface`, and
`onPrimary` against `primary`.

## How it works

- `GET /api/brand.css` turns the merged brand into CSS custom properties (`--color-primary`,
  `--font-display`, `--radius` and so on). `public/styles.css` uses only those properties.
- `GET /api/brand/logo.svg` and `/api/brand/icon.svg` draw the mark in the brand's colors (or
  serve the uploaded logo); `/api/manifest.webmanifest` names the installed app.
- `GET /api/brand` returns the brand as JSON for the club look editor and the nav labels.
  `PUT /api/brand` and `DELETE /api/brand` are for organizers.
- Overrides are validated strictly: colors must be hex, fonts must come from the list, numbers have
  ranges, and logos must be raster images, so nothing an organizer types can inject CSS or markup.

The bundled fonts are in `public/fonts` under the SIL Open Font License (see the `OFL-*.txt` files
there). The PNG app icons in `public/icons` are drawn from the default brand; regenerate them if
you change the default logo or primary color.
