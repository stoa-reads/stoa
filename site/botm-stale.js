// Stoa’s book of the month (SPEC-BOOK-OF-MONTH §1): a page built in an earlier month than today's in America/New_York
// hides its section (site.js runs this first), so a stale pick never shows before the next build.
export const nyMonthNow = (d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}`;
};
export function hideStaleBotm(doc = document, now = nyMonthNow()) {
  let stale = false;
  for (const s of doc.querySelectorAll('[data-botm-month]')) if (s.getAttribute('data-botm-month') < now) (s.hidden = true), (stale = true);
  return stale;
}
// Home (R3-96): with the pick stale, the hero's hidden Today's book card takes its slot and the line and disclosure go,
// all by CSS under html[data-botm-stale]. session-state.js sets it in <head> before paint (Vera B, #633); this is the
// fallback for a page built without that script.
export function markStale(doc = document) {
  doc.documentElement.setAttribute('data-botm-stale', '');
}
