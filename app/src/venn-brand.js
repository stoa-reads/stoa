// A club's look on its Venn polls. Venn (https://github.com/sephmard/venn) has brand templates: an
// organization's colours, fonts, corners and logo on every poll made from one, with Venn's own name
// and logo hidden ("white label"), and a list of websites allowed to show those polls in a frame.
// Stoa keeps one template per club, made from the club's brand (src/brand.js), so a gathering's
// poll sits on its page looking like the rest of Stoa, in light and dark mode.
//
// Where Venn has sign-in set up (venn.day does), only a signed-in browser or an app with a key
// (Venn's APP_KEYS, given to Stoa as the VENN_APP_KEY secret) can make a template. Without one,
// polls are made as before and members answer on Venn's own page.

import { VennError } from './venn.js';

const MAX_SITES = 10; // Venn's limit

/** Stoa's typefaces as the nearest of Venn's (system fonts only, so a poll downloads nothing more). */
const VENN_FONTS = {
  Inter: 'sans',
  'System sans': 'sans',
  'Tenor Sans': 'humanist',
  Optima: 'humanist',
  Marcellus: 'elegant',
  Literata: 'serif',
  'System serif': 'serif',
  Georgia: 'serif',
};

/** Stoa's corner radius as Venn's corners: square (4px), soft (14px) or round (22px). */
const corners = (radius) => (radius <= 6 ? 'square' : radius <= 16 ? 'soft' : 'round');

const lower = (hex) => String(hex).toLowerCase();

/**
 * The Venn template for a club's brand: its page, cards, text and buttons in light and dark mode,
 * answers in the brand's malachite, ochre and red, its fonts and corners, and no Venn on it.
 */
export function vennLook(brand, club, sites = []) {
  const { light, dark } = brand.colors;
  return {
    name: (club?.name || brand.name).slice(0, 60),
    accent: lower(light.primary),
    bg: lower(light.background),
    surface: lower(light.surface),
    text: lower(light.ink),
    darkBg: lower(dark.background),
    darkSurface: lower(dark.surface),
    darkText: lower(dark.ink),
    darkAccent: lower(dark.primary),
    yes: lower(light.success),
    maybe: lower(light.highlight),
    no: lower(light.danger),
    font: VENN_FONTS[brand.type.display] || 'serif',
    bodyFont: VENN_FONTS[brand.type.ui] || VENN_FONTS[brand.type.body] || 'sans',
    corners: corners(brand.shape.radius),
    buttons: 'corners',
    emoji: '📚',
    hideVenn: true,
    embedSites: sites,
  };
}

/** The origin a frame is shown on, as Venn lists it: https anywhere, plain http only on this computer. */
export function siteOf(url) {
  const u = new URL(url);
  if (u.protocol === 'https:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) return u.origin;
  return null;
}

/** The sites a template lists, with `site` added first if it's new, keeping at most Venn's ten. */
export function withSite(sites, site) {
  if (!site || sites.includes(site)) return sites;
  return [site, ...sites.filter((s) => s !== site)].slice(0, MAX_SITES);
}

const logoOf = (brand) => (brand.logo?.image && brand.logo.image.length <= 136_000 ? brand.logo.image : null);

/**
 * The club's template on Venn, made or brought up to date with its look and this site, or null when
 * Venn won't make one (no app key on a Venn with sign-in) or isn't answering. Returns
 * `{ id, sites }`. Cheap when nothing changed: it only calls Venn when the look or the site is new.
 */
export async function ensureVennBrand(db, venn, { env = {}, brand, club, origin, now = Date.now() }) {
  const site = siteOf(origin);
  const row = await db.first('SELECT * FROM venn_brands WHERE club_id = ?', [club.id]);
  try {
    if (!row) {
      const sites = withSite([], site);
      const look = vennLook(brand, club, sites);
      const made = await venn.createBrand(look, env.VENN_APP_KEY);
      const logo = logoOf(brand);
      if (logo)
        await venn.setBrandLogo(made.id, made.adminToken, logo).catch((e) => console.error('Venn logo not set', e.message));
      await db.run(
        'INSERT INTO venn_brands (club_id, venn_id, admin_token, look, sites, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(club_id) DO NOTHING',
        [club.id, made.id, made.adminToken, JSON.stringify({ ...look, logo }), JSON.stringify(sites), now],
      );
      return { id: made.id, sites };
    }
    const before = JSON.parse(row.sites);
    const sites = withSite(before, site);
    const look = vennLook(brand, club, sites);
    const logo = logoOf(brand);
    const sent = JSON.parse(row.look);
    const { logo: sentLogo = null, ...sentLook } = sent;
    if (JSON.stringify(sentLook) !== JSON.stringify(look)) await venn.updateBrand(row.venn_id, row.admin_token, look);
    if (sentLogo !== logo)
      await venn.setBrandLogo(row.venn_id, row.admin_token, logo).catch((e) => console.error('Venn logo not set', e.message));
    if (JSON.stringify(sent) !== JSON.stringify({ ...look, logo }))
      await db.run('UPDATE venn_brands SET look = ?, sites = ?, updated_at = ? WHERE club_id = ?', [
        JSON.stringify({ ...look, logo }),
        JSON.stringify(sites),
        now,
        club.id,
      ]);
    return { id: row.venn_id, sites };
  } catch (e) {
    if (!(e instanceof VennError) && !(e instanceof TypeError)) throw e;
    // 401: this Venn needs an app key to make templates. 404: the template was deleted on Venn, so
    // forget it and make a new one next time.
    if (e.status === 404 && row) await db.run('DELETE FROM venn_brands WHERE club_id = ?', [club.id]);
    if (e.status !== 401) console.error('Venn brand template not ready', e.message);
    return row && e.status !== 404 ? { id: row.venn_id, sites: JSON.parse(row.sites) } : null;
  }
}
