// The books the "Rate books you've read" strip offers (SPEC-PRE-SPRINT §E, §I.3): Stoa's ranked books, most
// independent mentions first. stoareads.com builds the file now (its scripts/rate-books.mjs, .com #355) and the app
// copies it with the shared onboarding module (scripts/discover-sync.js, public/onboarding/MANIFEST.json).
// This file keeps only the shape check the tests run over the copy:
//
//   node scripts/rate-books.js --check                              exits 1 if the file is malformed

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(app, 'public', 'onboarding', 'rate-books.json');
const SUBJECTS = [
  'business',
  'technology',
  'economics',
  'mind',
  'history',
  'politics',
  'science',
  'philosophy',
  'lives',
  'society',
  'health',
  'nature',
  'arts',
];
const COVER = /^https:\/\/(covers\.openlibrary\.org\/b\/id\/\d+-M\.jpg|books\.google\.com\/books\/content\?[^"<>\s]+)$/;

export function check(data) {
  if (data?.v !== 1 || !Array.isArray(data.books)) throw new Error('rate-books.json: expected { v: 1, books: [...] }');
  const ids = new Set();
  for (const b of data.books) {
    if (!/^[a-z0-9-]{1,90}$/.test(b.id) || ids.has(b.id)) throw new Error(`rate-books.json: bad or repeated id ${b.id}`);
    ids.add(b.id);
    if (typeof b.title !== 'string' || !b.title.trim()) throw new Error(`${b.id}: no title`);
    if (!Array.isArray(b.authors) || !b.authors.every((a) => typeof a === 'string')) throw new Error(`${b.id}: bad authors`);
    if (!SUBJECTS.includes(b.subject)) throw new Error(`${b.id}: unknown subject ${b.subject}`);
    if (b.cover !== null && !COVER.test(b.cover)) throw new Error(`${b.id}: cover must be Open Library or Google Books`);
    if (!Number.isInteger(b.people) || b.people < 0) throw new Error(`${b.id}: bad breadth`);
  }
  return data;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  check(JSON.parse(readFileSync(OUT, 'utf8')));
  console.log('rate-books.json is fine');
}
