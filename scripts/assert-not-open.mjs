// Deploy tripwire (Forge, stoa #2): exits 1 when the built site is the open-mode sample, so it can never be deployed,
// whatever the environment says. `npm run deploy` (the Workers Builds deploy command) runs it before wrangler deploy.
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isOpen } from './open-mode.mjs';

export const MIN_BOOKS = 1000; // the live site has thousands of book pages; the sample has 60
const books = fileURLToPath(new URL('../site/book', import.meta.url));
const count = existsSync(books) ? readdirSync(books).length : 0;
if (isOpen() || count < MIN_BOOKS) {
  console.error(`assert-not-open: refusing to deploy: ${isOpen() ? 'this build is open mode (the public sample)' : `only ${count} book pages (fewer than ${MIN_BOOKS})`}. Production builds need ARGMAX_READ_TOKEN.`);
  process.exit(1);
}
console.log(`assert-not-open: ${count} book pages from the private inputs; ok to deploy.`);
