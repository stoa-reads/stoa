// Browse's People view (/browse/people; scripts/browse-people.mjs draws its first screen). Reads /lists/people.json,
// the file search already reads for people (F1), and filters it in place: the name field, Role (Theo's register
// group) and Sort. The state lives in the address (?q=…&role=founder,investor&sort=picks), so a link or Back keeps it.
// Tiles are /people's own (.pp-tile), drawn as the build draws them (test/browse-people.test.mjs compares the two).

export const ROLE_LABELS = { founder: 'Founders', operator: 'Operators', engineer: 'Engineers', product: 'Product', investor: 'Investors', writer: 'Writers', academic: 'Academics', other: 'Others' };
export const PEOPLE_SORTS = { stoa: 'Builders first', picks: 'Most picks', az: 'A to Z' };
const STEP = 48;

const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** "Patrick Collison" → "PC", as people.mjs initials(). */
export function initials(name) {
  const words = String(name || '')
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((w) => w && !/^(jr|sr|ii|iii|iv|phd|md)$/i.test(w));
  if (!words.length) return '';
  return `${words[0][0]}${words.length > 1 ? words[words.length - 1][0] : ''}`.toUpperCase();
}

/** The state in an address's params; unknown values are dropped. */
export function readState(params) {
  const roles = (params.get('role') || '').split(',').filter((g) => Object.hasOwn(ROLE_LABELS, g));
  const sort = Object.hasOwn(PEOPLE_SORTS, params.get('sort')) ? params.get('sort') : 'stoa';
  return { q: (params.get('q') || '').trim().slice(0, 100), roles: [...new Set(roles)], sort };
}

/** The address for a state: defaults left out. */
export function writeState({ q, roles, sort }) {
  const p = new URLSearchParams();
  if (q) p.set('q', q);
  if (roles.length) p.set('role', roles.join(','));
  if (sort !== 'stoa') p.set('sort', sort);
  const s = p.toString().replace(/%2C/g, ',');
  return s ? `?${s}` : '';
}

/**
 * The people a state keeps, in its order. Every word typed must start a word of the name or the role ("ken n",
 * "founder stripe"); a role filter keeps any of the roles picked. `people` comes in /people's order.
 */
export function filterPeople(people, { q, roles, sort }) {
  const words = norm(q).split(' ').filter(Boolean);
  const keep = people.filter((p) => {
    if (roles.length && !roles.includes(p.group)) return false;
    if (!words.length) return true;
    const have = `${norm(p.name)} ${norm(p.role)}`.split(' ');
    return words.every((w) => have.some((h) => h.startsWith(w)));
  });
  if (sort === 'picks') return keep.map((p, i) => [p, i]).sort((a, b) => b[0].n - a[0].n || a[1] - b[1]).map(([p]) => p);
  if (sort === 'az') return [...keep].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  return keep;
}

/** One tile, exactly as the build's personTile. */
export function tile(doc, p) {
  const li = doc.createElement('li');
  const a = Object.assign(doc.createElement('a'), { className: 'pp-tile', href: p.href });
  const mono = Object.assign(doc.createElement('span'), { className: 'mono mono-64' });
  mono.setAttribute('aria-hidden', 'true');
  mono.append(Object.assign(doc.createElement('b'), { textContent: initials(p.name) }));
  a.append(mono, Object.assign(doc.createElement('span'), { className: 'pp-tn', textContent: p.name }));
  if (p.role) a.append(Object.assign(doc.createElement('span'), { className: 'pp-tr', textContent: p.role }));
  a.append(Object.assign(doc.createElement('span'), { className: 'pp-tm', textContent: `${p.n.toLocaleString('en-US')} ${p.n === 1 ? 'book' : 'books'}` }));
  li.append(a);
  return li;
}

const plural = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'person' : 'people'}`;

/** The heading and the status line for a state and what it found. */
export function headFor({ q, roles }, found, total) {
  const who = roles.length === 1 ? ROLE_LABELS[roles[0]].toLowerCase() : 'people';
  if (q) return found ? `${found === total ? 'Everyone' : plural(found)} for “${q}”` : `No people for “${q}”`;
  if (roles.length) return found ? `${found.toLocaleString('en-US')} ${roles.length === 1 ? (found === 1 ? who.replace(/s$/, '') : who) : 'people'}` : 'No people';
  return 'All people';
}

function wire(doc) {
  const main = doc.querySelector('[data-browse-people]');
  if (!main) return;
  const win = doc.defaultView;
  const input = main.querySelector('.bp-q input');
  const grid = main.querySelector('.bp-grid');
  const h1 = main.querySelector('#rs-t');
  const status = main.querySelector('.rs-n');
  const tools = main.querySelector('.bp-tools');
  const none = main.querySelector('.bp-none');
  const foot = main.querySelector('.bp-foot');
  let state = readState(new URLSearchParams(win.location.search));
  let people = null;
  let shown = 0;
  let keep = null; // the menu choice just picked, while change() redraws the menus
  input.value = state.q;

  const el = (tag, cls, text) => Object.assign(doc.createElement(tag), cls ? { className: cls } : {}, text != null ? { textContent: text } : {});

  const menu = (label, name, options, type, isOn, onPick, countOf) => {
    const d = el('details', 'find-tool');
    const sum = el('summary', null, label);
    const box = el('fieldset', 'find-menu');
    box.append(el('legend', 'sr-only', label));
    for (const [value, text] of options) {
      const lab = el('label');
      const inp = Object.assign(doc.createElement('input'), { type, name, value, checked: isOn(value) });
      inp.addEventListener('change', () => {
        keep = { name, value };
        onPick(value, inp.checked);
      });
      lab.append(inp, ' ', text);
      const n = countOf ? countOf(value) : null;
      if (Number.isInteger(n)) {
        lab.append(el('span', 'find-n', n.toLocaleString('en-US')));
        if (!n && !inp.checked) {
          inp.disabled = true;
          lab.setAttribute('aria-disabled', 'true');
          lab.classList.add('find-zero');
        }
      }
      box.append(lab);
    }
    d.append(sum, box);
    // As search.js's menus: placed on the screen under the button, one open at a time, Escape closes.
    d.addEventListener('toggle', () => {
      if (!d.open) return;
      for (const o of tools.querySelectorAll('details[open]')) if (o !== d) o.open = false;
      const r = sum.getBoundingClientRect();
      box.style.top = `${Math.round(r.bottom + 4)}px`;
      box.style.left = '0px';
      box.style.left = `${Math.round(Math.max(8, Math.min(r.left, win.innerWidth - box.offsetWidth - 8)))}px`;
    });
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && d.open) {
        d.open = false;
        sum.focus();
      }
    });
    return d;
  };

  const change = (next, { push = false } = {}) => {
    // A pick inside a menu keeps that menu open with focus on the same choice, so a second role is one tap away and a
    // keyboard or screen reader keeps its place (Vera, #747 P2). The menus are redrawn with fresh counts.
    // (Safari doesn't focus a tapped checkbox, so the pick says which one it was rather than document.activeElement.)
    const inMenu = keep;
    keep = null;
    state = { ...state, ...next };
    const url = `${win.location.pathname}${writeState(state)}`;
    if (push) win.history.pushState(null, '', url);
    else win.history.replaceState(null, '', url);
    paint();
    if (inMenu) {
      const inp = [...tools.querySelectorAll('.find-menu input')].find((i) => i.name === inMenu.name && i.value === inMenu.value);
      const d = inp?.closest('details');
      if (d) {
        d.open = true;
        inp.focus();
      }
    }
  };

  const paintTools = () => {
    const present = Object.keys(ROLE_LABELS).filter((g) => people.some((p) => p.group === g));
    const byRole = (g) => filterPeople(people, { ...state, roles: [g] }).length;
    const row = el('div', 'find-toolbar');
    row.append(
      menu('Role', 'role', present.map((g) => [g, ROLE_LABELS[g]]), 'checkbox', (g) => state.roles.includes(g), (g, on) => change({ roles: on ? [...state.roles, g] : state.roles.filter((x) => x !== g) }), byRole),
      menu('Sort', 'sort', Object.entries(PEOPLE_SORTS), 'radio', (v) => state.sort === v, (v) => change({ sort: v })),
    );
    const active = el('p', 'rs-on');
    for (const g of state.roles) {
      const item = el('span', 'rs-f');
      const x = el('button', 'rs-x', '×');
      x.type = 'button';
      x.setAttribute('aria-label', `Remove Role: ${ROLE_LABELS[g]}`);
      x.addEventListener('click', () => change({ roles: state.roles.filter((r) => r !== g) }));
      item.append(el('span', null, `Role: ${ROLE_LABELS[g]}`), x);
      active.append(item);
    }
    if (state.roles.length >= 2) {
      const clear = el('button', 'rs-clear', 'Clear all');
      clear.type = 'button';
      clear.addEventListener('click', () => change({ roles: [] }));
      active.append(clear);
    }
    active.hidden = !active.childElementCount;
    tools.replaceChildren(row, active);
  };

  const paint = () => {
    const found = filterPeople(people, state);
    shown = Math.min(STEP, found.length);
    grid.replaceChildren(...found.slice(0, shown).map((p) => tile(doc, p)));
    grid.hidden = !found.length;
    h1.textContent = headFor(state, found.length, people.length);
    status.textContent = !state.q && !state.roles.length ? `${plural(people.length)}, ${state.sort === 'stoa' ? 'tech builders first' : state.sort === 'picks' ? 'most picks first' : 'A to Z'}.` : found.length ? plural(found.length) : '';
    doc.title = state.q ? `People: ${state.q}, StoaReads` : 'Browse people, StoaReads';
    paintTools();
    // Nothing found: say so, and offer the same words as a book search (a title or a topic typed here by mistake).
    none.replaceChildren();
    if (!found.length) {
      const p = el('p', 'bp-nl', state.roles.length ? 'Try fewer roles, or another name.' : 'Try another name, or a role such as founder or writer.');
      none.append(p);
      if (state.q) {
        const line = el('p', 'bp-nl');
        line.append(Object.assign(el('a', null, `Search books for “${state.q}”`), { href: `/browse?q=${encodeURIComponent(state.q)}` }));
        none.append(line);
      }
    }
    none.hidden = Boolean(found.length);
    paintMore(found);
  };

  const paintMore = (found) => {
    foot.replaceChildren();
    if (found.length <= shown) return;
    const line = el('p', 'bp-more');
    line.append(el('span', null, `Showing ${shown.toLocaleString('en-US')} of ${found.length.toLocaleString('en-US')}`));
    const b = el('button', 'buy rs-more-b', 'Show more');
    b.type = 'button';
    b.addEventListener('click', () => {
      const from = shown;
      shown = Math.min(shown + STEP, found.length);
      grid.append(...found.slice(from, shown).map((p) => tile(doc, p)));
      // Focus the first new tile, so a keyboard reader carries on where the list grew (as search.js's Show more).
      grid.children[from]?.querySelector('a')?.focus();
      paintMore(found);
    });
    line.append(b);
    foot.append(line);
  };

  let timer = 0;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => people && change({ q: input.value.trim().slice(0, 100) }), 120);
  });
  input.form.addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(timer);
    if (people) change({ q: input.value.trim().slice(0, 100) });
    input.blur();
  });
  win.addEventListener('popstate', () => {
    state = readState(new URLSearchParams(win.location.search));
    input.value = state.q;
    if (people) paint();
  });
  // A tap outside an open menu closes it.
  doc.addEventListener('pointerdown', (e) => {
    for (const o of tools.querySelectorAll('details[open]')) if (!o.contains(e.target)) o.open = false;
  });
  // The tabs carry the typed name across (Books opens /browse?q=…).
  main.addEventListener('click', (e) => {
    const a = e.target instanceof Element ? e.target.closest('a[data-carry-q]') : null;
    if (a && state.q) a.href = `${a.pathname}?q=${encodeURIComponent(state.q)}`;
  });

  fetch('/lists/people.json')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((j) => {
      people = (Array.isArray(j?.people) ? j.people : []).filter((p) => p.kind === 'person' && Number.isInteger(p.n));
      // The built first screen is the default state's; with nothing in the address it stays as drawn.
      const fresh = !state.q && !state.roles.length && state.sort === 'stoa';
      if (fresh) {
        shown = grid.children.length;
        paintTools();
        paintMore(people);
      } else paint();
    })
    .catch(() => {
      // Offline or a bad file: the built first screen stays, with its link to everyone on /people.
    });
}

if (typeof document !== 'undefined') wire(document);
