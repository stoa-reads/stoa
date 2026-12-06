// The browser shell's source as the source-reading tests see it: app.js with the modules split out of it for the first
// visit (signed-out.js: the signed-out pages and the ways in; pending.js: what's kept for after sign-in). A test that
// checks a page's code finds it wherever it now lives.
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
export const appSource = () => ['app.js', 'pending.js', 'signed-out.js'].map(read).join('\n');
