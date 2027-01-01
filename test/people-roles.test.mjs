// Role and group on People (Theo, Nov 23, for Iris's People PR 2a): every role is sourced, every group is one the site knows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rows = readFileSync(new URL('../data/evidence/published/people.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean).map(JSON.parse);
const GROUPS = new Set(['founder', 'operator', 'engineer', 'product', 'investor', 'writer', 'academic', 'other']);

test('a role or group always carries its source (a Wikidata item, a podcast episode or the person’s own page), the fetch time and the basis', () => {
  for (const p of rows.filter((r) => r.role || r.group)) {
    assert.match(p.role_source || '', /^https:\/\/(www\.wikidata\.org\/wiki\/Q\d+$|\S+$)/, p.slug);
    if (!p.role_source.includes('wikidata.org')) assert.match(p.role_basis, /^(podcast feed guest line|podcast episode description|own about page)/, p.slug);
    assert.ok(!Number.isNaN(Date.parse(p.role_fetched_at)), p.slug);
    assert.ok(p.role_basis, p.slug);
  }
});

test('groups come from the site’s list, and a role is a short line with no life dates', () => {
  for (const p of rows) {
    if (p.group != null) assert.ok(GROUPS.has(p.group), `${p.slug}: ${p.group}`);
    if (p.role != null) {
      assert.ok(p.role.length > 2 && p.role.length <= 160, p.slug);
      assert.doesNotMatch(p.role, /\((born |b\. )?\d{4}/, p.slug);
    }
  }
});

// Iris, #714: the engineers and product list is for practitioners. "Computer scientist" alone is an academic's
// description, so only a hand override in overrides.tsv (Bruce Schneier) puts one in engineer; "Head of engineering"
// is an engineer, not an operator.
test('academics stay out of the engineer group unless overrides.tsv says otherwise', () => {
  const ovr = new Set(readFileSync(new URL('../ingest/tools/people-roles/overrides.tsv', import.meta.url), 'utf8').split('\n').filter((l) => /^\S+\tgroup\tengineer\t/.test(l)).map((l) => l.split('\t')[0]));
  for (const p of rows.filter((r) => r.group === 'engineer')) {
    if (ovr.has(p.slug)) continue;
    assert.doesNotMatch(p.role || '', /computer scientist|professor|lecturer/i, `${p.slug}: ${p.role}`);
  }
  const by = new Map(rows.map((r) => [r.slug, r]));
  for (const s of ['ursula-martin', 'cal-newport']) assert.equal(by.get(s)?.group, 'academic', s);
  assert.equal(by.get('farhan-thawar')?.group, 'engineer');
});

// Juno, 06:05 UTC Nov 24 (#716): an optional editorial `lead` flag picks who names a card ("Recommended by X and N
// more"). It never changes a grade or a ranking and is never shown. Only "yes" or "no", always with its basis.
test('the lead flag is yes or no and says why', () => {
  for (const p of rows.filter((r) => 'lead' in r)) {
    assert.ok(p.lead === 'yes' || p.lead === 'no', `${p.slug}: ${p.lead}`);
    assert.match(p.lead_basis || '', /^Juno ruling/, p.slug);
  }
  assert.ok(rows.filter((r) => r.lead === 'yes').length >= 40);
  assert.equal(rows.find((r) => r.slug === 'daniel-erickson')?.lead, 'no');
});
