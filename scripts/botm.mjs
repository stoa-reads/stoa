// Stoa’s book of the month (SPEC-BOOK-OF-MONTH, Juno, Nov 15). One editorial pick a month, from
// data/book-of-month.json: [{ month: "YYYY-MM", book: "<catalog id>" }], newest first. No person is named anywhere.
// Editorial only: the ranking build never reads this file and the pick carries zero ranking weight (WS-29);
// test/botm.test.mjs fails if a ranking module names it.
// Rollover: the page shows the entry for the build's New York month, and an inline check hides a stale one, so a new
// month's pick appears only after a build on or after the 1st (00:00 America/New_York). Plan a merge then (Dec 1 2026).
// Since the data cutover, site/ pages are build outputs and are not committed: any merge to main on or after the 1st
// redeploys and rolls the month, so no page files go in the PR (Jan 1 2027).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const BOTM_LABEL = 'Stoa’s book of the month';
export const BOTM_PATH = '/book-of-the-month';
export const BOTM_INTRO = 'One book each month.';
// STOA_BOTM_FILE points the build at a fixture (tests only).
export const BOTM_FILE = process.env.STOA_BOTM_FILE || fileURLToPath(new URL('../data/book-of-month.json', import.meta.url));

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The entries, newest first. A malformed entry or a month listed twice fails the build. */
export function readBotm(file = BOTM_FILE) {
  const list = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(list)) throw new Error('book-of-month.json: expected an array');
  const seen = new Set();
  for (const e of list) {
    if (!e || !MONTH.test(e.month) || typeof e.book !== 'string' || !e.book) throw new Error(`book-of-month.json: bad entry ${JSON.stringify(e)}`);
    if (Object.keys(e).some((k) => k !== 'month' && k !== 'book')) throw new Error(`book-of-month.json: only month and book (${e.month})`);
    if (seen.has(e.month)) throw new Error(`book-of-month.json: ${e.month} twice`);
    seen.add(e.month);
  }
  return [...list].sort((a, b) => b.month.localeCompare(a.month));
}

/** The build's "now": STOA_NOW (an ISO time) fakes it for tests, else the clock. */
export const botmNow = () => (process.env.STOA_NOW ? new Date(process.env.STOA_NOW) : new Date());

/** The month in America/New_York, "YYYY-MM": it rolls over at local midnight there, not UTC (Atlas, 14:05). */
export function nyMonth(d = botmNow()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}`;
}

/** "2026-11" -> "November 2026". */
export const monthLabel = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/** This month's entry, or null (then nothing renders, no empty state). */
export const currentBotm = (entries, now = botmNow()) => entries.find((e) => e.month === nyMonth(now)) || null;

/** The archive: every month up to this one, newest first. A future month never shows early. */
export const pastBotm = (entries, now = botmNow()) => entries.filter((e) => e.month <= nyMonth(now));

/** The months a book was the pick, newest first: its page's badge stays for good (§3c). */
export const botmMonthsOf = (entries, id, now = botmNow()) => pastBotm(entries, now).filter((e) => e.book === id).map((e) => e.month);

/** A book page's badge (§3c): "Stoa’s book of the month, November 2026", the latest month it was the pick; '' if never. */
export function botmBadge(id, entries = readBotm(), now = botmNow()) {
  const m = botmMonthsOf(entries, id, now)[0];
  return m ? `${BOTM_LABEL}, ${monthLabel(m)}` : '';
}

/** The picks whose Buy is verified for the edition sold first (data/catalog/botm-buy-verified.tsv); others show no Buy. */
export const BOTM_BUY_FILE = fileURLToPath(new URL('../data/catalog/botm-buy-verified.tsv', import.meta.url));
export function botmBuyVerified(file = BOTM_BUY_FILE) {
  const lines = readFileSync(file, 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#'));
  const [head, ...rows] = lines;
  const cols = head.split('\t');
  const at = (r, k) => r.split('\t')[cols.indexOf(k)]?.trim() || '';
  return new Map(rows.filter((r) => /^97[89]\d{10}$/.test(at(r, 'isbn13')) && /^https:\/\//.test(at(r, 'source_url'))).map((r) => [at(r, 'work_id'), at(r, 'isbn13')]));
}
/** The ISBN-13 each work's Buy pin opens (data/catalog/buy-pins.tsv): the pick shows Buy only when it is the verified one. */
export const BUY_PINS_FILE = fileURLToPath(new URL('../data/catalog/buy-pins.tsv', import.meta.url));
export function buyPinIsbns(file = BUY_PINS_FILE) {
  const lines = readFileSync(file, 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#'));
  const [head, ...rows] = lines;
  const cols = head.split('\t');
  return new Map(rows.map((r) => r.split('\t')).map((c) => [c[cols.indexOf('work_id')]?.trim(), c[cols.indexOf('isbn13')]?.trim()]));
}
/** A pick's Buy is verified when its listed edition is the one its pin opens (Theo's repin may land after his row). */
export function botmBuyReady(id, verified = botmBuyVerified(), pins = buyPinIsbns()) {
  return !!verified.get(id) && pins.get(id) === verified.get(id);
}
