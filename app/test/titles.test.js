import { test } from 'node:test';
import assert from 'node:assert/strict';
import { titleFor } from '../public/ui.js';

// UX-014: every page has its own tab title (WCAG 2.4.2), page name first.
test('tab titles put the page first, then the club', () => {
  assert.equal(titleFor('Shelf', 'Porch Readers'), 'Shelf, Porch Readers');
  assert.equal(titleFor('  Piranesi\n ', 'Porch Readers'), 'Piranesi, Porch Readers');
  assert.equal(titleFor('Porch Readers', 'Porch Readers'), 'Porch Readers', 'no "X, X"');
  assert.equal(titleFor('', 'Stoa'), 'Stoa');
  assert.equal(titleFor(undefined, 'Stoa'), 'Stoa');
});

// UX-11 (Juno): on stoareads.com every tab title follows one pattern, "<Page>, StoaReads", with a plain comma.
test('one-site titles: one pattern, the club only on its rooms', async () => {
  const { oneTitle } = await import('../public/ui.js');
  const titles = {
    '/': oneTitle(''),
    '/settings': oneTitle('Settings'),
    '/taste': oneTitle('Your taste'),
    '/me/books': oneTitle('My books'),
    '/me/import': oneTitle('Import your books'),
    '/clubs (no club)': oneTitle('Clubs'),
    'club home': oneTitle('', 'Harbour Readers'),
    'club gatherings': oneTitle('Gatherings', 'Harbour Readers'),
    'club about': oneTitle('About', 'Harbour Readers'),
    'club settings': oneTitle('Club settings', 'Harbour Readers'),
    'public club': oneTitle('Harbour Readers'),
    'reader page': oneTitle('Tess reads'),
  };
  assert.deepEqual(titles, {
    '/': 'StoaReads: nonfiction worth your time',
    '/settings': 'Settings, StoaReads',
    '/taste': 'Your taste, StoaReads',
    '/me/books': 'My books, StoaReads',
    '/me/import': 'Import your books, StoaReads',
    '/clubs (no club)': 'Clubs, StoaReads',
    'club home': 'Harbour Readers, StoaReads',
    'club gatherings': 'Gatherings, Harbour Readers, StoaReads',
    'club about': 'About, Harbour Readers, StoaReads',
    'club settings': 'Club settings, Harbour Readers, StoaReads',
    'public club': 'Harbour Readers, StoaReads',
    'reader page': 'Tess reads, StoaReads',
  });
  assert.equal(oneTitle('  Harbour   Readers\n', 'Harbour Readers'), 'Harbour Readers, StoaReads', 'no "X, X"');
  for (const [k, t] of Object.entries(titles)) if (k !== '/') assert.doesNotMatch(t, /[|:]|\bStoa\b(?!Reads)/, t);
});

test('one-site titles are used only in the mode: stoareads.app keeps its own', async () => {
  const { readFileSync } = await import('node:fs');
  const src = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
  assert.match(src('app.js'), /if \(BASE\) \{[\s\S]{0,800}document\.title = oneTitle\(home \? '' : page, club \|\| ''\);/);
  assert.match(src('app.js'), /if \(BASE\) return void \(document\.title = oneTitle\(heading \|\| ''\)\);/);
  assert.match(src('explore.js'), /document\.title = BASE \? oneTitle\(club\.name\) : `\$\{club\.name\} on Stoa`;/);
  assert.match(
    src('reading.js'),
    /document\.title = BASE \? oneTitle\(`\$\{reader\.name\} reads`\) : `\$\{reader\.name\} reads, on Stoa`;/,
  );
});
