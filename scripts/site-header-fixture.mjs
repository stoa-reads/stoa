// Writes shared/discover/site-header.fixture.html: one render of the shared header with fixed arguments, which this
// repo's test and the app's synced-copy test both compare against (SPEC-ONE-HEADER §1).
import { writeFileSync } from 'node:fs';
import { siteHeader } from '../shared/discover/site-header.mjs';

export const FIXTURE_ARGS = { current: '', app: '', page: '', signin: true };
export const fixture = () =>
  `<!-- siteHeader({ current: '', app: '', page: '', signin: true }): one render both sites compare (SPEC-ONE-HEADER §1). Regenerate with node scripts/site-header-fixture.mjs. -->\n${siteHeader(FIXTURE_ARGS)}`;

if (import.meta.url === `file://${process.argv[1]}`) writeFileSync(new URL('../shared/discover/site-header.fixture.html', import.meta.url), fixture());
