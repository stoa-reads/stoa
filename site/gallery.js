// Gallery components' behaviour (DESIGN-C.md §2): header menus, the phone menu sheet, rail arrows, the
// footer's subjects disclosure and the Refine sheet. Every page works without it; it only adds the menus.
// Search fields (the header's and the hero's) suggest books, subjects and authors as you type.

const doc = document.documentElement;
doc.classList.add('js');

/** Header menus: one open at a time; Esc or a click outside closes and focus goes back to its button. */
function menus(root = document) {
  const buttons = [...root.querySelectorAll('.hd-menu[aria-controls]')];
  const panelOf = (b) => document.getElementById(b.getAttribute('aria-controls'));
  const close = (b, focus = false) => {
    b.setAttribute('aria-expanded', 'false');
    panelOf(b).hidden = true;
    if (focus) b.focus();
  };
  for (const b of buttons) {
    b.addEventListener('click', () => {
      const open = b.getAttribute('aria-expanded') === 'true';
      for (const other of buttons) if (other !== b) close(other);
      b.setAttribute('aria-expanded', String(!open));
      panelOf(b).hidden = open;
      if (!open) panelOf(b).querySelector('a')?.focus();
    });
    panelOf(b).addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close(b, true);
    });
    b.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close(b);
    });
  }
  document.addEventListener('click', (e) => {
    for (const b of buttons) if (!b.parentElement.contains(e.target)) close(b);
  });
}

/** A button that opens a <dialog> sheet, and the sheet's own close buttons. */
function sheets(root = document) {
  for (const b of root.querySelectorAll('[data-sheet]')) {
    const d = document.getElementById(b.dataset.sheet);
    if (!d?.showModal) continue;
    b.addEventListener('click', () => d.showModal());
    for (const x of d.querySelectorAll('[data-close]')) x.addEventListener('click', () => d.close());
    d.addEventListener('close', () => b.focus());
  }
}

/** Rails show arrows on desktop only when they overflow. */
function rails(root = document) {
  for (const sec of root.querySelectorAll('[data-rail]')) {
    const rail = sec.querySelector('.rail');
    const [prev, next] = sec.querySelectorAll('.rail-arrows button');
    if (!rail || !prev || !next) continue;
    const update = () => {
      const over = rail.scrollWidth > rail.clientWidth + 1;
      sec.classList.toggle('overflows', over);
      prev.disabled = rail.scrollLeft <= 0;
      next.disabled = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 1;
    };
    const step = (dir) => rail.scrollBy({ left: dir * rail.clientWidth * 0.8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    prev.addEventListener('click', () => step(-1));
    next.addEventListener('click', () => step(1));
    rail.addEventListener('scroll', update, { passive: true });
    new ResizeObserver(update).observe(rail);
    update();
  }
}

/** Disclosure buttons (the footer's "All subjects" on a phone). */
function disclosures(root = document) {
  for (const b of root.querySelectorAll('.ft-more')) {
    b.setAttribute('aria-expanded', 'false');
    b.addEventListener('click', () => b.setAttribute('aria-expanded', String(b.getAttribute('aria-expanded') !== 'true')));
  }
}

/** The phone search button opens the header field over the band. */
function phoneSearch(root = document) {
  const hd = root.querySelector('.hd');
  const open = hd?.querySelector('[data-search-open]');
  const input = hd?.querySelector('.hd-field input');
  if (!open || !input) return;
  open.addEventListener('click', () => {
    hd.classList.add('searching');
    input.focus();
  });
  input.addEventListener('blur', () => setTimeout(() => hd.classList.remove('searching'), 150));
  input.addEventListener('keydown', (e) => {
    // An open suggestions list takes Esc first: it closes the list and keeps the search open (Vera, #189).
    // Only the phone's search overlay closes on Esc; on desktop the field just keeps focus.
    if (e.key === 'Escape' && hd.classList.contains('searching') && !e.defaultPrevented && input.getAttribute('aria-expanded') !== 'true') {
      input.blur();
      open.focus();
    }
  });
}

/** A cover that fails (Open Library answers 404 with ?default=false) leaves only its sunk block. */
function covers(root = document) {
  const gone = (img) => img.classList.add('gone');
  for (const img of root.querySelectorAll('img.cov')) if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) gone(img);
  root.addEventListener('error', (e) => e.target.matches?.('img.cov') && gone(e.target), true);
}

/**
 * A genre page ships no hidden tile grid (Juno, page-size fix): its rows, plus each row's measured card text as JSON.
 * The first time Grid shows, the same cards are drawn from the rows: cover, title, byline, proof line and the two
 * actions (copied from the row, so a saved book stays saved), then stoa:rows lets Save and I've read it mark them.
 */
export function fillGrid(lst, doc = document) {
  const grid = lst.querySelector('ul.grid[data-from-rows]');
  const data = lst.querySelector('script.grid-tiles');
  if (!grid || !data || grid.children.length) return 0;
  let tiles = [];
  try {
    tiles = JSON.parse(data.textContent);
  } catch {
    return 0;
  }
  const el = (tag, cls) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    return e;
  };
  const rows = [...lst.querySelectorAll('ul.rows:not(.more-rows) > li.row')];
  rows.forEach((row, i) => {
    const [id, t, tc, by, p, pc, byPlain, proof] = tiles[i] || [];
    const link = row.querySelector('a.row-t');
    if (!id || !link) return;
    const href = link.getAttribute('href');
    const li = el('li', 'card');
    li.dataset.bookId = id;
    li.dataset.proof = proof;
    const cv = el('a', 'cv-a');
    cv.setAttribute('href', href);
    cv.tabIndex = -1;
    cv.setAttribute('aria-hidden', 'true');
    const cover = row.querySelector('.cov')?.cloneNode(true);
    const img = cover?.querySelector('img');
    if (img) {
      img.setAttribute('width', '168');
      img.setAttribute('height', '252');
    }
    if (cover) cv.append(cover);
    const h3 = el('h3', tc);
    h3.title = link.textContent;
    const ta = el('a', 't-a');
    ta.setAttribute('href', href);
    ta.textContent = t;
    h3.append(ta);
    const pb = el('p', 'by');
    pb.title = byPlain;
    pb.innerHTML = by; // the build's own byline pieces (name spans), never text from elsewhere
    const pf = el('div', 'pf');
    // The Stoa grade, when the row has one: the same line, first in the proof slot as on every tile (SPEC-STOA-GRADE).
    const grade = row.querySelector('.stg-l')?.cloneNode(true);
    if (grade) pf.append(grade);
    if (p) {
      const tr = el('p', 'tr');
      const sp = el('span', pc);
      sp.textContent = p;
      tr.append(sp);
      pf.append(tr);
    }
    const acts = row.querySelector('.sv-ri')?.cloneNode(true) || el('div', 'sv-ri');
    li.append(cv, h3, pb, pf, acts);
    grid.append(li);
  });
  doc.dispatchEvent(new CustomEvent('stoa:rows'));
  return grid.children.length;
}

/** Grid or List on a listing; the choice is remembered on this device only. Without JS, the grid shows. */
function views(root = document) {
  for (const lst of root.querySelectorAll('.lst[data-view]')) {
    const group = lst.querySelector('.view');
    if (!group) continue;
    const set = (v) => {
      if (v === 'grid') fillGrid(lst);
      lst.dataset.view = v;
      for (const b of group.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === v));
      try {
        localStorage.setItem('stoa-view', v);
      } catch {}
    };
    let saved = null;
    try {
      saved = localStorage.getItem('stoa-view');
    } catch {}
    if (saved === 'list' || saved === 'grid') set(saved);
    // "auto" (every subject listing): List on a phone, Grid wider, by CSS; the buttons say which shows.
    // A listing that opens in List or Grid says so on its buttons from the first paint (Vera B on #577).
    else if (lst.dataset.view === 'list' || lst.dataset.view === 'grid') {
      for (const b of group.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === lst.dataset.view));
    } else if (lst.dataset.view === 'auto') {
      const v = matchMedia('(min-width: 900px)').matches ? 'grid' : 'list';
      for (const b of group.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === v));
    }
    // The switch holds its room from the first paint (data-pending is visibility: hidden), so showing it moves nothing (R3-76).
    group.removeAttribute('data-pending');
    group.addEventListener('click', (e) => {
      const b = e.target.closest('[data-view]');
      if (b) set(b.dataset.view);
    });
  }
}

/**
 * Suggestions as you type (DESIGN-C §2 Header, "Search focused"), for the header field and the hero field:
 * up to 5 books (4 on a phone), 3 subjects and 3 authors, then "See all results" (DESIGN-C §2, Typing). The search index loads
 * on first focus (search.js), never before. Arrow keys move through the list, Enter opens the one chosen
 * or, with none chosen, searches all books as the form always did; Esc closes the list.
 */
function suggestions(root = document) {
  const subjects = [...root.querySelectorAll('.hd a[href^="/subject/"]')]
    .map((a) => ({ href: a.getAttribute('href'), label: (a.firstChild?.textContent || '').trim() }))
    .filter((x, i, all) => x.label && all.findIndex((y) => y.href === x.href) === i);
  let n = 0;
  for (const input of root.querySelectorAll('.hd-field input[name="q"], form.hs input[name="q"]')) {
    const form = input.form;
    const id = `sg-${++n}`;
    const box = document.createElement('div');
    box.className = 'sg';
    box.hidden = true;
    const list = Object.assign(document.createElement('ul'), { id, className: 'sg-list' });
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Suggestions');
    const none = Object.assign(document.createElement('p'), { className: 'sg-none' });
    const live = Object.assign(document.createElement('p'), { className: 'vh' });
    live.setAttribute('role', 'status');
    box.append(list, none);
    form.classList.add('sg-host');
    form.append(box, live);
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', id);
    let mod = null;
    let latest = 0;
    let timer;
    let active = -1;
    const options = () => [...list.querySelectorAll('[role="option"]')];
    const close = () => {
      box.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      active = -1;
    };
    const mark = (k) => {
      const all = options();
      active = all.length ? (k + all.length) % all.length : -1;
      all.forEach((o, i) => o.setAttribute('aria-selected', String(i === active)));
      if (active >= 0) {
        input.setAttribute('aria-activedescendant', all[active].id);
        all[active].scrollIntoView({ block: 'nearest' });
      } else input.removeAttribute('aria-activedescendant');
    };
    const option = (href, kids, cls = '') => {
      const li = document.createElement('li');
      li.id = `${id}-${list.children.length}`;
      li.className = `sg-o ${cls}`.trim();
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.dataset.href = href;
      li.append(...kids);
      return li;
    };
    const text = (cls, t) => Object.assign(document.createElement('span'), { className: cls, textContent: t });
    // /clubs (DESIGN-C §4.6): books only, and a book opens at its "For your club" block.
    const booksOnly = form.dataset.suggest === 'books';
    const hash = form.dataset.suggestHash ? `#${form.dataset.suggestHash}` : '';
    const draw = (q, got) => {
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const subj = subjects.filter((x) => words.every((w) => x.label.toLowerCase().split(/[\s,]+/).some((p) => p.startsWith(w)))).slice(0, 3);
      const books = got.books.slice(0, matchMedia('(max-width: 600px)').matches ? 4 : 5);
      list.replaceChildren();
      for (const b of books) {
        const src = mod.coverSrc(b.cover);
        const cov = src ? Object.assign(document.createElement('img'), { className: 'sg-c', src, alt: '', width: 40, height: 60, decoding: 'async' }) : text('sg-c sg-c-none', '');
        const body = document.createElement('span');
        body.append(text('sg-t', b.title), text('sg-by', b.authors || ''));
        list.append(option(b.path + hash, [cov, body]));
      }
      if (!booksOnly) for (const x of subj) list.append(option(x.href, [text('sg-t', `Subject: ${x.label}`)], 'sg-plain'));
      if (!booksOnly) for (const a of got.authors) list.append(option(`/browse?q=${encodeURIComponent(a)}`, [text('sg-t', `Books by ${a}`)], 'sg-plain'));
      const count = options().length;
      if (count) list.append(option(`/browse?q=${encodeURIComponent(q)}`, [text('sg-t', `See all results for “${q}”`)], 'sg-plain sg-all'));
      none.textContent = 'Press Enter to search all books';
      list.hidden = !count;
      none.hidden = Boolean(count);
      live.textContent = count ? `${count} suggestion${count === 1 ? '' : 's'}` : none.textContent;
      box.hidden = false;
      input.setAttribute('aria-expanded', String(Boolean(count)));
      active = -1;
    };
    const run = async () => {
      const q = input.value.trim();
      const me = ++latest;
      if (q.length < 2) return close();
      try {
        mod ||= await import('/search.js');
        const got = await mod.suggest(q);
        if (me === latest && document.activeElement === input) draw(q, got);
      } catch {
        if (me === latest) close(); // no index: the form still searches on Enter
      }
    };
    input.addEventListener('focus', () => {
      import('/search.js').then((m) => (mod = m)).catch(() => {});
    }, { once: true });
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(run, 120);
    });
    input.addEventListener('keydown', (e) => {
      if (box.hidden) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        mark(active + (e.key === 'ArrowDown' ? 1 : -1) + (active < 0 && e.key === 'ArrowUp' ? 1 : 0));
      } else if (e.key === 'Enter' && active >= 0) {
        e.preventDefault();
        location.href = options()[active].dataset.href;
      } else if (e.key === 'Escape') {
        // preventDefault keeps what was typed (a search field clears itself on Esc) and tells the
        // header's own Esc handler the list took this key (Vera, #189).
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    });
    list.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the field
    list.addEventListener('click', (e) => {
      const o = e.target.closest('[role="option"]');
      if (o) location.href = o.dataset.href;
    });
    input.addEventListener('blur', () => setTimeout(close, 150));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') close();
    });
  }
}

export function start(root = document) {
  covers(root);
  views(root);
  menus(root);
  sheets(root);
  rails(root);
  disclosures(root);
  phoneSearch(root);
  suggestions(root);
}

start();
