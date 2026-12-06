// The brand in the browser: applies the name and labels from /api/brand to the page, and the club's
// look editor that organizers use from Settings. Colors, fonts and shape arrive as CSS from
// /api/brand.css; this file only previews changes before they are saved.

import { h, api, form, field, resizePhoto } from './ui.js';
import { readableInk } from './contrast.js';

let current = null;
// The club's own look and labels. On stoareads.app the shell is Stoa's (current) and this is the club's;
// everywhere else the two are the same.
let club = null;

/**
 * Every page reads the brand without the uploaded logo's bytes (?lite=1, src/brand.js liteBrand); the Club look
 * editor reads all of it ({ full: true }).
 */
export async function loadBrand({ full = false } = {}) {
  const reads = full ? ['/api/brand', '/api/brand?scope=club'] : ['/api/brand?lite=1', '/api/brand?scope=club&lite=1'];
  [current, club] = await Promise.all(reads.map((p) => api('GET', p).catch(() => null)));
  club ??= current;
  applyBrand();
  window.dispatchEvent(new Event('brandchange'));
  return club;
}

const OLD_LABELS = { home: 'Porch', wall: 'The Painted Wall' };

/** The nav labels (the club's rooms) and app name, with safe fallbacks if the brand could not load. */
export function labels() {
  // A label a club saved while it was the old default ("Porch", "The Painted Wall") reads as unset; what is stored
  // is left as it is (Juno on app #295).
  const own = Object.entries(club?.brand.labels || {}).filter(([k, v]) => OLD_LABELS[k] !== v);
  return { home: 'Home', gatherings: 'Gatherings', shelf: 'Shelf', wall: 'Read together', ...Object.fromEntries(own) };
}

/**
 * stoareads.app: the club's look on the club's pages only (Juno, SPEC-APP-IDENTITY.md). The Worker
 * already chose it for the first paint; this keeps it right as you move between pages.
 */
export function setClubSpace(on) {
  const main = document.querySelector('main');
  main?.classList.toggle('club-space', on);
  document.querySelector('.club-nav')?.classList.toggle('club-space', on);
  let link = document.querySelector('link[data-club-brand]');
  if (on && !link) {
    link = h('link', { rel: 'stylesheet', href: '/api/brand.css?scope=club', 'data-club-brand': true });
    document.querySelector('link[href^="/api/brand.css"]')?.after(link);
  }
}

export const appName = () => current?.brand.name || 'Stoa';
/** True when the open club's organizer uploaded a logo of its own (src/brand.js hasLogoImage); otherwise its initial. */
export const clubLogo = () =>
  /^(data:image\/(png|jpeg|webp);base64,|\/api\/brand\/logo\.png\?(scope=club&)?v=)/.test(club?.brand?.logo?.image ?? '');
/** A club's mark when it has no logo: the first letter of its name (Your clubs, .com's invite card). */
export const clubInitial = (name) => ([...String(name || '').trim()][0] || '?').toUpperCase();
/**
 * The club's tile: its image where it has one, else its first letter. `cls` is the caller's own class, one string or
 * { img, letter } (the header's club-mast-logo and club-mast-initial). `current` marks the open club's tile, which
 * follows a change made on this page.
 */
export function clubTile(name, image, { cls = '', current = false, size = 48 } = {}) {
  const own = typeof cls === 'string' ? { img: cls, letter: cls } : cls;
  const mark = current ? { 'data-club-tile': 'current', 'data-cls': JSON.stringify(own), 'data-name': name || '' } : {};
  if (image)
    return h('img', {
      class: `${own.img || ''} club-tile-img`.trim(),
      src: image,
      alt: '',
      width: size,
      height: size,
      decoding: 'async',
      ...mark,
    });
  return h('span', { class: `${own.letter || ''} club-tile-letter`.trim(), 'aria-hidden': 'true', ...mark }, clubInitial(name));
}

// The old default tagline reads as unset, as in src/share.js; what is stored is left as it is.
const OLD_TAGLINE = 'A porch for your book club';
/** What the app is for, after its name in a page title when it has no tagline of its own (src/share.js SHARE_LINE). */
export const SHARE_LINE = 'pick books, plan gatherings and keep what your club has read';
export const appTagline = () => (current?.brand.tagline === OLD_TAGLINE ? '' : current?.brand.tagline || '');

function applyBrand() {
  if (!current) return;
  const { brand } = current;
  for (const el of document.querySelectorAll('[data-brand-name]')) el.textContent = brand.name;
  document.querySelector('meta[name=apple-mobile-web-app-title]')?.setAttribute('content', brand.name);
  const home = document.querySelector('.brand');
  if (home) home.setAttribute('aria-label', `${brand.name} home`);
  const theme = document.querySelector('meta[name=theme-color]');
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  if (theme) theme.content = dark ? brand.colors.dark.background : brand.colors.light.primary;
}

/** Re-fetches the brand stylesheet and logo after a change, so the page shows it at once. */
function refreshAssets() {
  const v = Date.now();
  // Each keeps its scope (stoareads.app: Stoa's look, and the club's on its pages).
  const fresh = (href) => {
    const u = new URL(href, location.href);
    u.searchParams.set('v', v);
    return u.pathname + u.search;
  };
  for (const css of document.querySelectorAll('link[href^="/api/brand.css"]')) css.href = fresh(css.getAttribute('href'));
  for (const img of document.querySelectorAll('img[src^="/api/brand/"]')) img.src = fresh(img.getAttribute('src'));
  const icon = document.querySelector('link[rel=icon]');
  if (icon) icon.href = `/api/brand/icon.svg?v=${v}`;
}

const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The club's look, for organizers, on the Settings page. */
export async function clubLookSection(navigate) {
  const data = await loadBrand({ full: true });
  if (!data) return null;
  return editor(data, () => navigate('/club/settings#club-look'));
}

// ---- The editor (organizers) ----------------------------------------------------------------

/** Only the values that differ from brand/brand.json are stored, so later default changes still apply. */
function diff(value, base) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const d = diff(v, base?.[k]);
      if (d !== undefined) out[k] = d;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return value === base ? undefined : value;
}

function editor(data, render) {
  const { brand, defaults, fonts, ornaments, roles } = data;
  const draft = structuredClone(brand);
  const root = document.documentElement;
  const dark = () => matchMedia('(prefers-color-scheme: dark)').matches;

  const preview = () => {
    const colors = draft.colors[dark() ? 'dark' : 'light'];
    for (const role of roles) root.style.setProperty(`--color-${kebab(role)}`, colors[role]);
    // Initials avatars, measured the same way /api/brand.css does (W3-6).
    ['primary', 'accent', 'highlight', 'success'].forEach((role, i) => {
      const { color, tint } = readableInk(colors[role], colors.ink, colors.surface);
      root.style.setProperty(`--avatar-ink-${i}`, color);
      root.style.setProperty(`--avatar-tint-${i}`, tint);
    });
    root.style.setProperty('--font-display', fonts[draft.type.display]);
    root.style.setProperty('--font-body', fonts[draft.type.body]);
    root.style.setProperty('--font-ui', fonts[draft.type.ui || 'Inter']);
    root.style.setProperty('--radius', `${draft.shape.radius}px`);
    root.style.setProperty('--radius-small', `${Math.min(Math.round(draft.shape.radius * 0.7), 8)}px`);
    root.style.setProperty('--size-base', `${draft.type.baseSize}px`);
  };
  const clearPreview = () => root.removeAttribute('style');

  const colorInput = (mode, role) => {
    const text = h('input', {
      type: 'text',
      value: draft.colors[mode][role],
      pattern: '#[0-9A-Fa-f]{6}',
      'aria-label': `${defaults.colorNames[role]} hex (${mode})`,
    });
    const picker = h('input', {
      type: 'color',
      value: draft.colors[mode][role],
      'aria-label': `${defaults.colorNames[role]} (${mode})`,
    });
    const set = (v) => {
      if (!/^#[0-9a-fA-F]{6}$/.test(v)) return;
      draft.colors[mode][role] = v.toUpperCase();
      picker.value = v;
      text.value = v.toUpperCase();
      preview();
    };
    picker.addEventListener('input', () => set(picker.value));
    text.addEventListener('change', () => set(text.value.trim()));
    return h('div', { class: 'color-field' }, picker, h('span', {}, h('label', {}, defaults.colorNames[role]), text));
  };

  const select = (options, value, onchange, label) => {
    const el = h(
      'select',
      { 'aria-label': label },
      options.map((o) => h('option', { value: o, selected: o === value }, o)),
    );
    el.addEventListener('change', () => onchange(el.value));
    return el;
  };
  const number = (value, min, max, step, onchange) => {
    const el = h('input', { type: 'number', value, min, max, step });
    el.addEventListener('input', () => {
      const n = Number(el.value);
      if (Number.isFinite(n) && n >= min && n <= max) onchange(n);
    });
    return el;
  };
  const textInput = (value, max, onchange, required = true) => {
    const el = h('input', { value, maxlength: max, required: required || null });
    el.addEventListener('input', () => onchange(el.value));
    return el;
  };

  // UX-046: a button-styled label over a hidden file input, like the profile photo (UX-016).
  const logoInput = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', class: 'sr-only' });
  const logoPickText = h('span', {}, draft.logo.image ? 'Change logo' : 'Upload a logo');
  const logoPick = h('label', { class: 'button secondary photo-pick logo-pick' }, logoInput, logoPickText);
  const logoStatus = h('p', { class: 'hint' }, draft.logo.image ? 'Using an uploaded logo.' : 'Using the Stoa mark.');
  logoInput.addEventListener('change', async () => {
    const file = logoInput.files[0];
    if (!file) return;
    try {
      draft.logo.image = await resizePhoto(file, 256, 'image/png');
      logoStatus.textContent = 'New logo ready. Save to use it.';
      logoPickText.textContent = 'Change logo';
    } catch (err) {
      logoStatus.textContent = err.message;
    }
  });
  const useMark = h(
    'button',
    {
      type: 'button',
      class: 'link-button',
      onclick: () => {
        draft.logo.image = null;
        logoStatus.textContent = 'Back to the Stoa mark. Save to use it.';
        logoPickText.textContent = 'Upload a logo';
      },
    },
    'Use the Stoa mark',
  );

  const save = form(
    { class: 'brand-form' },
    [
      h('p', { class: 'hint' }, 'Changes preview on this page as you make them. Save to apply them for everyone in the club.'),
      h(
        'div',
        { class: 'grid' },
        field(
          'App name',
          textInput(draft.name, 40, (v) => (draft.name = v)),
          'Shown in the header and the installed app.',
        ),
        field(
          'Tagline',
          textInput(draft.tagline, 120, (v) => (draft.tagline = v.trim()), false),
        ),
      ),
      h(
        'fieldset',
        {},
        h('legend', {}, 'Colors, light mode'),
        h(
          'div',
          { class: 'grid' },
          roles.map((r) => colorInput('light', r)),
        ),
      ),
      h(
        'details',
        {},
        h('summary', {}, 'Colors, dark mode'),
        h(
          'fieldset',
          {},
          h('legend', {}, 'Colors, dark mode'),
          h(
            'div',
            { class: 'grid' },
            roles.map((r) => colorInput('dark', r)),
          ),
        ),
      ),
      h(
        'fieldset',
        {},
        h('legend', {}, 'Type and shape'),
        h(
          'div',
          { class: 'grid' },
          field(
            'Display font',
            select(Object.keys(fonts), draft.type.display, (v) => ((draft.type.display = v), preview()), 'Display font'),
          ),
          field(
            'Body font',
            select(Object.keys(fonts), draft.type.body, (v) => ((draft.type.body = v), preview()), 'Body font'),
          ),
          field(
            'Interface font',
            select(Object.keys(fonts), draft.type.ui || 'Inter', (v) => ((draft.type.ui = v), preview()), 'Interface font'),
          ),
          field(
            'Base size (px)',
            number(draft.type.baseSize, 14, 22, 1, (n) => ((draft.type.baseSize = n), preview())),
          ),
          field(
            'Type scale',
            number(draft.type.scale, 1.1, 1.5, 0.05, (n) => (draft.type.scale = n)),
          ),
          field(
            'Corner radius (px)',
            number(draft.shape.radius, 0, 24, 1, (n) => ((draft.shape.radius = n), preview())),
          ),
          field(
            'Ornament',
            select(ornaments, draft.shape.ornament, (v) => (draft.shape.ornament = v), 'Ornament'),
          ),
        ),
      ),
      h(
        'fieldset',
        {},
        h('legend', {}, 'Logo'),
        h(
          'div',
          { class: 'grid' },
          field(
            'Columns in the mark',
            number(draft.logo.columns, 2, 5, 1, (n) => (draft.logo.columns = n)),
          ),
          h('div', { class: 'field logo-field' }, h('span', { class: 'label' }, 'Your own logo'), logoPick, logoStatus, useMark),
        ),
      ),
      h(
        'fieldset',
        {},
        h('legend', {}, 'Names in the app'),
        h(
          'div',
          { class: 'grid' },
          field(
            'Home',
            textInput(draft.labels.home, 30, (v) => (draft.labels.home = v)),
          ),
          field(
            'Gatherings',
            textInput(draft.labels.gatherings, 30, (v) => (draft.labels.gatherings = v)),
          ),
          field(
            'Shelf',
            textInput(draft.labels.shelf, 30, (v) => (draft.labels.shelf = v)),
          ),
          field(
            'Past reads',
            textInput(draft.labels.wall, 30, (v) => (draft.labels.wall = v)),
          ),
        ),
      ),
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'submit' }, 'Save the look'),
        h(
          'button',
          {
            type: 'button',
            class: 'secondary',
            onclick: async () => {
              if (!confirm('Go back to the default Stoa brand? Your changes will be removed.')) return;
              await api('DELETE', '/api/brand');
              clearPreview();
              refreshAssets();
              await loadBrand();
              render();
            },
          },
          'Reset to the defaults',
        ),
      ),
    ],
    async (_, status) => {
      const overrides = diff(
        {
          name: draft.name,
          tagline: draft.tagline,
          colors: draft.colors,
          type: draft.type,
          shape: draft.shape,
          logo: draft.logo,
          labels: draft.labels,
        },
        defaults,
      );
      await api('PUT', '/api/brand', { overrides: overrides || {} });
      clearPreview();
      refreshAssets();
      await loadBrand();
      status.textContent = 'Saved. Everyone in the club sees the new brand now.';
    },
  );

  // Leaving the page without saving drops the preview.
  window.addEventListener('popstate', clearPreview, { once: true });
  const onLeave = (e) => {
    if (!e.target.closest?.('a[data-link]')) return;
    clearPreview();
    document.removeEventListener('click', onLeave);
  };
  document.addEventListener('click', onLeave);

  return h('section', { class: 'settings-section club-look', id: 'club-look' }, h('h2', {}, 'Club look'), save);
}
