// Whether this checkout's private inputs are the public stand-ins from open/ (scripts/fetch-private.mjs stamps them).
// In open mode the build leaves the files that record the live site alone (data/published-urls.txt and the Worker's
// redirect rules): a 60-book sample must not rewrite them.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const stamp = fileURLToPath(new URL('../.private-inputs.json', import.meta.url));
export const isOpen = () => existsSync(stamp) && JSON.parse(readFileSync(stamp, 'utf8')).open === true;
