// Stoa's brand, as data. The defaults live in brand/brand.json; an organizer can override most of
// them from the Brand page, and those overrides are stored per club. Everything that looks like
// Stoa (colors, fonts, the logo, the app's name and its nav labels) is rendered from the merged
// result, so nothing about the look is fixed in code.
//
//   GET    /api/brand                 the brand (defaults + club overrides), the fonts on offer
//   GET    /api/brand?lite=1          just the brand, with an uploaded logo as its address (each page's first read)
//   GET    /api/brand.css             the brand as CSS custom properties (linked from index.html)
//   GET    /api/brand/logo.svg        the logo mark, drawn in the brand's colors (or the uploaded image)
//   GET    /api/brand/icon.svg        the square app icon
//   GET    /api/manifest.webmanifest  the install manifest, in the brand's name and colors
//   PUT    /api/brand                 organizer: { overrides } replaces the club's overrides
//   PUT    /api/brand/image           organizer: { image } the club's photo or logo alone (club-image.js), on any address
//   GET    /api/brand/club/<id>.png   a club's photo or logo by its hashed address, public (club-image.js)
//   DELETE /api/brand                 organizer: back to the defaults
//
// A deployment can set its own defaults on top of brand/brand.json with a BRAND variable (see
// wrangler.cltbb.toml), so one codebase can run several clubs that each look like themselves.
// The order is: brand/brand.json, then the deployment's BRAND, then the organizer's overrides.
//
// On a hosted Stoa (stoareads.app) the app is Stoa and the club is the club (Juno, SPEC-APP-IDENTITY.md):
// every GET here answers with Stoa's own look unless it asks for ?scope=club. The club's pages add
// /api/brand.css?scope=club, whose values apply only inside .club-space (the page, never the header or
// the tab bar). A club's own address (cltbb.com, HOME_CLUB) always wears its club's look, as before.

import defaults from '../brand/brand.json' with { type: 'json' };
import { SECURITY_HEADERS } from './security-headers.js';
import { readableInk } from '../public/contrast.js';
import { getClub, requireOrganizer } from './club.js';
import { currentMember } from './auth.js';
import { isHosted } from './signup.js';
import { CLUB_LOGOS } from './club-logos.js';
import { clubOverrides, imageHash, imageOf } from './club-image.js';
import { HttpError, ValidationError, readJson } from './validate.js';

/** Typefaces Stoa can use. The first four ship with Stoa (public/fonts); the rest are system fonts. */
/**
 * Stoa's own pages (never a club's own address, held until the owner says yes): Inter is not preloaded, so until it lands
 * the text is set in 'Inter Fallback' (styles.css), Arial or Roboto sized to Inter's widths and baseline, and nothing
 * reflows when it swaps (sprint-6 speed-app).
 */
export const MATCHED_FONTS = {
  Inter: "'Inter', 'Inter Fallback', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
};

export const FONTS = {
  Inter: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  'Tenor Sans': "'Tenor Sans', Optima, Candara, 'Gill Sans', sans-serif",
  Marcellus: "'Marcellus', 'Trajan Pro', Optima, Georgia, serif",
  Literata: "'Literata', Charter, 'Iowan Old Style', Georgia, serif",
  'System sans': "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  'System serif': "Charter, 'Iowan Old Style', 'Palatino Linotype', Georgia, serif",
  Optima: "Optima, Candara, 'Noto Sans', sans-serif",
  Georgia: 'Georgia, serif',
};

export const COLOR_ROLES = [
  'background',
  'surface',
  'ink',
  'inkSoft',
  'line',
  'primary',
  'primaryDeep',
  'onPrimary',
  'accent',
  'highlight',
  'success',
  'danger',
];
export const ORNAMENTS = ['dentils', 'meander', 'none'];
const LABELS = ['home', 'gatherings', 'shelf', 'wall'];
const HEX = /^#[0-9a-fA-F]{6}$/;
const LOGO_IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

// ---- Validation -------------------------------------------------------------------------------

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function shortText(v, field, max) {
  if (typeof v !== 'string' || !v.trim()) throw new ValidationError(`${field} must be some text`);
  if (v.trim().length > max) throw new ValidationError(`${field} must be ${max} characters or fewer`);
  return v.trim();
}

function num(v, field, min, max) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max)
    throw new ValidationError(`${field} must be a number from ${min} to ${max}`);
  return v;
}

/**
 * Checks a partial brand and returns only the fields Stoa understands. Everything that reaches CSS
 * or SVG is a hex color, a number or a name from a fixed list, so overrides can't inject markup.
 */
export function cleanOverrides(input) {
  if (!isObject(input)) throw new ValidationError('Brand overrides must be an object');
  const out = {};
  if ('name' in input) out.name = shortText(input.name, 'App name', 40);
  // A tagline can be empty: the default is (SPEC-CLUBS, #299), and an organizer may clear theirs.
  if ('tagline' in input) out.tagline = input.tagline === '' ? '' : shortText(input.tagline, 'Tagline', 120);
  if ('description' in input) out.description = shortText(input.description, 'Description', 300);
  if ('story' in input) out.story = shortText(input.story, 'Story', 1200);
  if ('colors' in input) {
    if (!isObject(input.colors)) throw new ValidationError('Colors must be an object');
    out.colors = {};
    for (const mode of ['light', 'dark']) {
      if (!(mode in input.colors)) continue;
      if (!isObject(input.colors[mode])) throw new ValidationError(`Colors for ${mode} mode must be an object`);
      out.colors[mode] = {};
      for (const [role, value] of Object.entries(input.colors[mode])) {
        if (!COLOR_ROLES.includes(role)) throw new ValidationError(`Unknown color: ${role}`);
        if (typeof value !== 'string' || !HEX.test(value)) throw new ValidationError(`${role} must be a color like #24429B`);
        out.colors[mode][role] = value.toUpperCase();
      }
    }
  }
  if ('type' in input) {
    if (!isObject(input.type)) throw new ValidationError('Type must be an object');
    out.type = {};
    for (const role of ['display', 'body', 'ui']) {
      if (!(role in input.type)) continue;
      if (!(input.type[role] in FONTS)) throw new ValidationError(`Pick a ${role} font from: ${Object.keys(FONTS).join(', ')}`);
      out.type[role] = input.type[role];
    }
    if ('baseSize' in input.type) out.type.baseSize = num(input.type.baseSize, 'Base size', 14, 22);
    if ('scale' in input.type) out.type.scale = num(input.type.scale, 'Type scale', 1.1, 1.5);
  }
  if ('shape' in input) {
    if (!isObject(input.shape)) throw new ValidationError('Shape must be an object');
    out.shape = {};
    if ('radius' in input.shape) out.shape.radius = num(input.shape.radius, 'Corner radius', 0, 24);
    if ('ornament' in input.shape) {
      if (!ORNAMENTS.includes(input.shape.ornament))
        throw new ValidationError(`Ornament must be one of: ${ORNAMENTS.join(', ')}`);
      out.shape.ornament = input.shape.ornament;
    }
  }
  if ('logo' in input) {
    if (!isObject(input.logo)) throw new ValidationError('Logo must be an object');
    out.logo = {};
    if ('columns' in input.logo) out.logo.columns = Math.round(num(input.logo.columns, 'Columns', 2, 5));
    if ('image' in input.logo) {
      const img = input.logo.image;
      if (img !== null && (typeof img !== 'string' || !LOGO_IMAGE.test(img)))
        throw new ValidationError('The logo must be a PNG, JPEG or WebP image');
      if (img && img.length > 200_000) throw new ValidationError('The logo image is too large');
      out.logo.image = img;
    }
  }
  if ('labels' in input) {
    if (!isObject(input.labels)) throw new ValidationError('Labels must be an object');
    out.labels = {};
    for (const [k, v] of Object.entries(input.labels)) {
      if (!LABELS.includes(k)) throw new ValidationError(`Unknown label: ${k}`);
      out.labels[k] = shortText(v, `The ${k} label`, 30);
    }
  }
  return out;
}

// The defaults are checked the same way, so a typo in brand/brand.json fails loudly in tests.
cleanOverrides(defaults);

function merge(base, over) {
  if (!isObject(base) || !isObject(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = merge(base[k], v);
  return out;
}

export function mergeBrand(overrides = {}, base = defaults) {
  return merge(structuredClone(base), overrides);
}

const deployCache = new WeakMap();

/**
 * This deployment's defaults: brand/brand.json with the BRAND variable on top. BRAND is a table in
 * wrangler.toml (an object at runtime) or a JSON string in Node. It is checked like an organizer's
 * overrides, and a bad one stops requests with an error rather than quietly looking wrong.
 */
export function baseBrand(env = {}) {
  const raw = env.BRAND;
  if (raw === undefined || raw === null || raw === '') return defaults;
  if (typeof raw === 'object' && deployCache.has(raw)) return deployCache.get(raw);
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('The BRAND variable is not valid JSON');
    }
  }
  let base;
  try {
    base = mergeBrand(cleanOverrides(parsed));
  } catch (e) {
    throw new Error(`The BRAND variable is not right: ${e.message}`, { cause: e });
  }
  if (typeof raw === 'object') deployCache.set(raw, base);
  return base;
}

// ---- Rendering --------------------------------------------------------------------------------

const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

// Initials avatars come in four pigments (public/ui.js pigment()). Their text color is measured
// here for each club's colors, so a light custom color still reads at 4.5:1 (W3-6).
const PIGMENTS = ['primary', 'accent', 'highlight', 'success'];
const avatarVars = (colors) =>
  PIGMENTS.map((role, i) => {
    const { color, tint } = readableInk(colors[role], colors.ink, colors.surface);
    return `  --avatar-ink-${i}: ${color};\n  --avatar-tint-${i}: ${tint};`;
  }).join('\n');

/** The brand as CSS custom properties. styles.css uses only these, never raw values. */
/**
 * Stoa's own primary, where a look still has it, names a one-site value first (U3, Juno's token ruling, Nov 14): on
 * stoareads.com (<html data-one>, styles.css) the fill is .com's #2F44B5, and #A8BBF0 with #0F1A3A text in the dark.
 * Anywhere else (a club's own address, a self-hosted Stoa) the --one-* names are unset and the value is as it was. A
 * club that chose its own primary keeps it everywhere.
 */
const ONE_FILL = {
  light: { primary: '--one-fill' },
  dark: { primary: '--one-fill-dark', primaryDeep: '--one-fill-deep-dark', onPrimary: '--one-on-fill-dark' },
};
const stoaPrimary = (brand) =>
  brand.colors.light.primary.toUpperCase() === defaults.colors.light.primary.toUpperCase() &&
  brand.colors.dark.primary.toUpperCase() === defaults.colors.dark.primary.toUpperCase();

export function brandCss(brand, { scope = ':root', matched = false } = {}) {
  const font = (name) => (matched && MATCHED_FONTS[name]) || FONTS[name];
  const one = stoaPrimary(brand);
  const value = (mode, role, v) => (one && ONE_FILL[mode][role] ? `var(${ONE_FILL[mode][role]}, ${v})` : v);
  const vars = (colors, mode) =>
    `${COLOR_ROLES.map((role) => `  --color-${kebab(role)}: ${value(mode, role, colors[role])};`).join('\n')}\n${avatarVars(colors)}`;
  const { baseSize, scale } = brand.type;
  const step = (n) => `${(scale ** n).toFixed(3)}rem`;
  const css = `/* Generated from brand/brand.json and this club's Brand settings. Edit those, not this. */
:root {
${vars(brand.colors.light, 'light')}
  --font-display: ${font(brand.type.display)};
  --font-body: ${font(brand.type.body)};
  --font-ui: ${font(brand.type.ui) || font('Inter')};
  --size-base: ${baseSize}px;
  --step--1: ${step(-1)};
  --step-1: ${step(1)};
  --step-2: ${step(2)};
  --step-3: ${step(3)};
  --step-4: ${step(4)};
  --step-5: ${step(5)};
  --radius: ${brand.shape.radius}px;
  --radius-small: ${Math.min(Math.round(brand.shape.radius * 0.7), 8)}px;
  --color-beam: var(--color-primary);
  --color-on-beam: var(--color-on-primary);
  /* The light-mode primary, kept in dark mode for solid fills (buttons, the date tile). */
  --color-brand: ${value('light', 'primary', brand.colors.light.primary)};
  --color-brand-deep: ${brand.colors.light.primaryDeep};
  --color-on-brand: ${brand.colors.light.onPrimary};
  /* Cloth book covers keep the light-mode pigments in the dark too, so they stay deep. */
  --cloth-accent: ${brand.colors.light.accent};
  --cloth-success: ${brand.colors.light.success};
}
@media (prefers-color-scheme: dark) {
  :root {
${vars(brand.colors.dark, 'dark').replace(/^/gm, '  ')}
    /* In the dark the painted beam is a deep wash of the primary, not a bright slab. */${
      one
        ? `
    /* One site: solid fills are .com's light blue with dark text in the dark (U3); elsewhere, as in the light. */
    --color-brand: var(--one-fill-dark, ${brand.colors.light.primary});
    --color-brand-deep: var(--one-fill-deep-dark, ${brand.colors.light.primaryDeep});
    --color-on-brand: var(--one-on-fill-dark, ${brand.colors.light.onPrimary});`
        : ''
    }
    --color-beam: color-mix(in oklab, ${brand.colors.light.primary} 82%, black);
    --color-on-beam: #f2f1ec;
  }
}
${brand.shape.ornament === 'none' ? '.ornament { display: none; }\n' : ''}${
    brand.shape.ornament === 'meander'
      ? '.ornament { height: 12px; background: currentColor; -webkit-mask: var(--ornament-meander) 0 0 / auto 100% repeat-x; mask: var(--ornament-meander) 0 0 / auto 100% repeat-x; }\n'
      : ''
  }${hasLogoImage(brand) ? LOGO_CSS : ''}`;
  if (scope === ':root') return css;
  // The club's values for its own space only: the same properties on .club-space, and nothing for the
  // shell (no ornament, no header logo).
  const end = css.indexOf('\n  }\n}\n', css.indexOf('@media')) + 6;
  return `${css.slice(0, end).replaceAll(':root {', `${scope} {`)}\n`;
}

/**
 * The brand for a page's first read: the same, with an uploaded logo named by its address, not its bytes. On a hosted
 * Stoa a club's look is read with ?scope=club, so its logo's address says so too (Forge, #484): without it the address
 * would serve Stoa's own brand, which has no uploaded logo.
 */
export const liteBrand = (brand, { scoped = false } = {}) => {
  // A shipped logo's tile (club-logos.js) is for previews and the home screen only, never a page read.
  const { tile, ...logo } = brand.logo || {};
  if (!logo.image) return tile ? { ...brand, logo } : brand;
  const at = logoImagePath(brand);
  return { ...brand, logo: { ...logo, image: at && scoped ? at.replace('?v=', '?scope=club&v=') : at } };
};

export const hasLogoImage = (brand) => /^data:image\/(png|jpeg|webp);base64,/.test(brand.logo?.image ?? '');

// An uploaded logo is often a detailed crest with small text. At the sign-in door it gets room to
// be read (144px, 120px on the narrowest phones), with no tile, edge or shadow around it, so a
// cut-out emblem stands on the card by itself. In the header it stays a small recognition cue
// (32px), the same in light and dark. (D-7)
const LOGO_CSS = `:root .auth-mark { width: 9rem; height: 9rem; border-radius: var(--r-card); box-shadow: none; }
@media (max-width: 359px) { :root .auth-mark { width: 7.5rem; height: 7.5rem; } }
:root .brand img { width: 2rem; height: 2rem; object-fit: contain; background: var(--color-surface); border-radius: var(--r-control); outline: 1px solid var(--edge); outline-offset: -1px; }
`;

/**
 * The mark: a lintel over three book spines, the last one leaning on the next, so the porch is
 * also a shelf. Drawn on a 64px grid in one color with nothing thinner than 8 units, so it holds at
 * 16px. On the icon it sits in white on an Egyptian-blue tile. (logo.columns is no longer used.)
 */
const MARK =
  '<rect x="6" y="7" width="52" height="8" rx="1.5"/>' +
  '<rect x="8" y="19" width="11" height="38" rx="1.5"/>' +
  '<rect x="23" y="19" width="11" height="38" rx="1.5"/>' +
  '<rect x="44" y="20" width="11" height="37" rx="1.5" transform="rotate(-16 55 57)"/>';

export function logoSvg(brand, { icon = false } = {}) {
  const c = brand.colors.light;
  const label = `role="img" aria-label="${escapeXml(brand.name)}"`;
  if (icon) {
    const r = Math.min(Math.max(brand.shape.radius, 10), 16);
    // A club that uploaded its own logo gets it on the icon too (the members-only door, the tab,
    // the home screen), cropped to the same rounded tile, instead of the Stoa mark.
    const img = brand.logo?.image;
    if (img && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(img)) {
      return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64" ${label}><clipPath id="t"><rect width="64" height="64" rx="${r}"/></clipPath><image width="64" height="64" preserveAspectRatio="xMidYMid slice" clip-path="url(#t)" href="${img}" xlink:href="${img}"/></svg>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" ${label}><rect width="64" height="64" rx="${r}" fill="${c.primary}"/><g fill="#fff" transform="translate(10.24 10.24) scale(.68)">${MARK}</g></svg>`;
  }
  // The plain mark follows the viewer's light or dark mode, even inside an <img>.
  const style = `<style>.m{fill:${c.primary}}@media (prefers-color-scheme:dark){.m{fill:${brand.colors.dark.primary}}}</style>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" ${label}>${style}<g class="m">${MARK}</g></svg>`;
}

const escapeXml = (s) => String(s).replace(/[<>&"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/**
 * The uploaded logo as { type, data } (base64), or null when the brand uses the Stoa mark. With
 * tile, the opaque version a shipped cut-out carries (club-logos.js) when there is one, for a link
 * preview or a home screen, where a transparent image shows black or another app's colour through it.
 */
export function logoImage(brand, { tile = false } = {}) {
  if (tile && logoTile(brand)) return logoTile(brand);
  const m = hasLogoImage(brand) && brand.logo.image.match(/^data:(image\/[a-z]+);base64,([A-Za-z0-9+/]+=*)$/);
  return m ? { type: m[1], data: m[2] } : null;
}

/**
 * The address of the uploaded logo as a plain image (the header, emails). With tile, the address
 * of its opaque tile when a shipped logo carries one (tile.png: link previews, the home screen),
 * else the logo's own. The number changes with the image, so chat apps fetch a new one.
 */
export function logoImagePath(brand, { tile = false } = {}) {
  const asTile = tile && Boolean(logoTile(brand));
  const img = asTile ? logoTile(brand) : logoImage(brand);
  if (!img) return null;
  let hash = 2166136261;
  for (let i = 0; i < img.data.length; i++) hash = Math.imul(hash ^ img.data.charCodeAt(i), 16777619);
  return `/api/brand/${asTile ? 'tile' : 'logo'}.png?v=${(hash >>> 0).toString(36)}`;
}

/** A shipped logo's opaque tile as { type, data }, or null when it has none (club-logos.js). */
const logoTile = (brand) =>
  /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(brand.logo?.tile ?? '')
    ? { type: 'image/png', data: brand.logo.tile.split(',')[1] }
    : null;

function manifest(brand, club, { ownLogo = null } = {}) {
  const labels = brand.labels || {};
  return {
    name: club?.name ? `${club.name} on ${brand.name}` : brand.name,
    short_name: brand.name,
    description: brand.description,
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    categories: ['books', 'social', 'lifestyle'],
    background_color: brand.colors.light.background,
    theme_color: brand.colors.light.primary,
    // A club's own address installs under the club's logo; everywhere else under the Stoa mark.
    icons: ownLogo
      ? [
          { src: ownLogo.src, sizes: '256x256', type: ownLogo.type },
          { src: '/api/brand/icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ]
      : [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/api/brand/icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
    // Long-press the home-screen icon (Android) to jump straight into making something.
    shortcuts: [
      {
        name: 'Nominate a book',
        short_name: 'Nominate',
        url: '/shelf/nominate',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
      },
      {
        name: 'Plan a gathering',
        short_name: 'Plan',
        url: '/gatherings/new',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
      },
      {
        name: `The ${labels.shelf || 'Shelf'}`,
        short_name: labels.shelf || 'Shelf',
        url: '/shelf',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
      },
    ],
  };
}

// ---- Storage and routes -----------------------------------------------------------------------

/**
 * The brand for a club: the signed-in member's club, or for signed-out visitors the only club on a
 * self-hosted Stoa. Signed-out visitors to a hosted Stoa (many clubs) see the deployment's brand.
 */
export async function loadBrand(db, env = {}, clubId = null) {
  const base = baseBrand(env);
  // A club's own address (club-sites.js) always wears that club's look.
  if (env.HOME_CLUB) clubId = env.HOME_CLUB;
  const club = clubId ? await getClub(db, clubId) : isHosted(env) ? null : await getClub(db);
  if (!club) return { brand: mergeBrand({}, base), overrides: {}, club: null, base };
  const row = await db.first('SELECT overrides FROM brand_settings WHERE club_id = ?', [club.id]);
  const overrides = row ? JSON.parse(row.overrides) : {};
  // On a club's own address the club is the name on the door and in the tab, not "Stoa", unless
  // its organizer named the look something else.
  const own = env.HOME_CLUB ? { ...base, name: club.name, tagline: club.tagline || base.tagline } : base;
  const brand = mergeBrand(overrides, own);
  // A logo shipped for this address (CLUB_SITES logo) wins over the uploaded one, here only.
  const shipped = env.HOME_CLUB && env.HOME_LOGO ? CLUB_LOGOS[env.HOME_LOGO] : null;
  if (shipped) brand.logo = { ...brand.logo, ...shipped };
  return { brand, overrides, club, base };
}

/** The paths that are the club's own space on a hosted Stoa (public/mobile.js isClubPage, hosted). */
export const CLUB_PAGE = /^\/(club(\/|$)|gatherings|shelf|books\/|votes|rankings|members)/;

/** True when this request should get Stoa's own look rather than the member's club's. */
export const stoaShell = (env, scope) => isHosted(env) && !env.HOME_CLUB && scope !== 'club';

/** True when the club's look is asked for on a hosted Stoa: it then applies to the club's space only. */
const clubScoped = (env, scope) => isHosted(env) && !env.HOME_CLUB && scope === 'club';

/** The elements a club's look applies to on a hosted Stoa: its pages, and its row under the header. */
export const CLUB_SPACE = '.club-space';

/** The club's stylesheet, added after Stoa's on the club's pages (public/index.html, the Worker, app.js). */
export const CLUB_BRAND_LINK = '<link rel="stylesheet" href="/api/brand.css?scope=club" data-club-brand />';

/** Stoa's own stylesheet: public, kept an hour (a brand.json change shows within that). */
export const STOA_CSS_CACHE = 'public, max-age=3600';

function asset(body, type) {
  return new Response(body, {
    // Each member's club has its own look, so a response is for this browser only.
    headers: { 'content-type': type, 'cache-control': 'private, no-cache', vary: 'cookie', ...SECURITY_HEADERS },
  });
}

export async function handleBrand(request, db, { json, env = {}, now: clock = Date.now }) {
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  const method = request.method;
  if (!path.startsWith('/api/brand') && path !== '/api/manifest.webmanifest') return null;

  // A club's photo or logo by id (club-image.js): public, and only at the address that names its very bytes.
  const byClub = method === 'GET' || method === 'HEAD' ? path.match(/^\/api\/brand\/club\/([A-Za-z0-9_-]{1,40})\.png$/) : null;
  if (byClub) {
    const img = imageOf(await clubOverrides(db, byClub[1]));
    const v = new URL(request.url).searchParams.get('v');
    if (!img || !v || imageHash(img.data) !== v) throw new HttpError(404, 'No image here');
    const res = asset(
      Uint8Array.from(atob(img.data), (ch) => ch.charCodeAt(0)),
      img.type,
    );
    // The same v, the same bytes, for any reader: no session is read, so any cache may keep it.
    res.headers.set('cache-control', 'public, max-age=31536000, immutable');
    res.headers.delete('vary');
    return res;
  }

  if (method === 'GET') {
    const scope = new URL(request.url).searchParams.get('scope');
    // Stoa's own stylesheet on a hosted Stoa is the same for everyone: no session to read, and the browser may keep it.
    // It blocks the first paint of every app page on stoareads.com (sprint-4/ONE-SITE-LAG.md fix C). A club's look
    // (?scope=club) and a club's own address (HOME_CLUB, cltbb.com) stay private, as before.
    if (path === '/api/brand.css' && stoaShell(env, scope)) {
      const { brand } = await loadBrand(db, env, null);
      const res = asset(brandCss(brand, { matched: true }), 'text/css; charset=utf-8');
      res.headers.set('cache-control', STOA_CSS_CACHE);
      res.headers.delete('vary');
      return res;
    }
    const me = await currentMember(db, request, clock());
    const { brand, overrides, club, base } = await loadBrand(db, env, stoaShell(env, scope) ? null : me?.club_id);
    if (path === '/api/brand') {
      // ?lite=1 is what every page reads at start: the brand without the uploaded logo's bytes (up to 200 KB of
      // base64, twice), which held a club's door until they arrived (cltbb.com 5.5 s, goal 6). The logo comes as its
      // versioned address instead. Only the Club look editor reads the whole thing.
      if (new URL(request.url).searchParams.get('lite') === '1')
        return json({ brand: liteBrand(brand, { scoped: clubScoped(env, scope) }) });
      return json({ brand, overrides, defaults: base, fonts: FONTS, ornaments: ORNAMENTS, roles: COLOR_ROLES });
    }
    if (path === '/api/brand.css')
      return asset(
        brandCss(brand, { ...(clubScoped(env, scope) ? { scope: CLUB_SPACE } : {}), matched: !env.HOME_CLUB }),
        'text/css; charset=utf-8',
      );
    if (path === '/api/brand/icon.svg') return asset(logoSvg(brand, { icon: true }), 'image/svg+xml');
    // logo.png is the uploaded logo only (the header, emails); logo.svg is the same, or the mark.
    // tile.png is a shipped logo's opaque tile (link previews, the home screen), only when it has one.
    if (['/api/brand/logo.svg', '/api/brand/logo.png', '/api/brand/tile.png'].includes(path)) {
      const asTile = path === '/api/brand/tile.png';
      const img = asTile ? logoTile(brand) : logoImage(brand);
      if (img) {
        const res = asset(
          Uint8Array.from(atob(img.data), (ch) => ch.charCodeAt(0)),
          img.type,
        );
        // The versioned address (logoImagePath: ?v= is a hash of these very bytes) never changes what it serves, so a
        // mail app's image proxy may keep it (Juno, the logo in a club's own-address emails). Same v, same bytes.
        const v = new URL(request.url).searchParams.get('v');
        // Only on a club's own address (HOME_CLUB), where the host alone names the brand: elsewhere ?scope=club reads
        // the session, and two clubs whose 32-bit hashes collided must never share an edge-cached copy (Forge).
        if (env.HOME_CLUB && v && path.endsWith('.png') && logoImagePath(brand, { tile: asTile }) === `${path}?v=${v}`) {
          res.headers.set('cache-control', 'public, max-age=31536000, immutable');
          res.headers.delete('vary');
        }
        return res;
      }
      return path.endsWith('.svg') ? asset(logoSvg(brand), 'image/svg+xml') : null;
    }
    if (path === '/api/manifest.webmanifest') {
      const img = env.HOME_CLUB ? logoImage(brand, { tile: true }) : null;
      const ownLogo = img ? { src: logoImagePath(brand, { tile: true }), type: img.type } : null;
      return asset(JSON.stringify(manifest(brand, club, { ownLogo })), 'application/manifest+json');
    }
    return null;
  }

  // The club's photo or logo alone. Every other part of the look stays as it is, so
  // stoareads.com's Club settings can offer it while colours and fonts stay on the club's own address.
  if (path === '/api/brand/image' && method === 'PUT') {
    const me = await requireOrganizer(db, request, clock());
    const body = await readJson(request);
    if (!('image' in body)) throw new ValidationError('Choose an image');
    const overrides = await clubOverrides(db, me.club_id);
    const logo = { ...(isObject(overrides.logo) ? overrides.logo : {}) };
    if (body.image) logo.image = body.image;
    else delete logo.image;
    const next = { ...overrides, logo };
    if (!Object.keys(logo).length) delete next.logo;
    const clean = cleanOverrides(next);
    await db.run(
      `INSERT INTO brand_settings (club_id, overrides, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(club_id) DO UPDATE SET overrides = excluded.overrides, updated_at = excluded.updated_at`,
      [me.club_id, JSON.stringify(clean), clock()],
    );
    const img = imageOf(clean);
    return json({ image: img ? `/api/brand/club/${encodeURIComponent(me.club_id)}.png?v=${imageHash(img.data)}` : null });
  }

  if (path === '/api/brand' && (method === 'PUT' || method === 'DELETE')) {
    const me = await requireOrganizer(db, request, clock());
    if (method === 'DELETE') {
      await db.run('DELETE FROM brand_settings WHERE club_id = ?', [me.club_id]);
      return json({ brand: mergeBrand({}, baseBrand(env)), overrides: {} });
    }
    const body = await readJson(request);
    const overrides = cleanOverrides(body.overrides ?? {});
    const text = JSON.stringify(overrides);
    if (text.length > 250_000) throw new HttpError(413, 'Those brand settings are too large');
    await db.run(
      `INSERT INTO brand_settings (club_id, overrides, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(club_id) DO UPDATE SET overrides = excluded.overrides, updated_at = excluded.updated_at`,
      [me.club_id, text, clock()],
    );
    return json({ brand: mergeBrand(overrides, baseBrand(env)), overrides });
  }
  return null;
}
