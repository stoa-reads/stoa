// Invite-only Stoa: one switch for the Worker and the build. The Worker reads INVITE_ONLY from its [vars]
// (worker/site.js inviteOnlySite); the build reads the same line here, so the header and the Worker never disagree.
import { readFileSync } from 'node:fs';

/** Whether wrangler.toml's [vars] says INVITE_ONLY = "on". */
export function inviteOnlyBuild(toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8')) {
  const m = /^INVITE_ONLY\s*=\s*"([^"]*)"\s*$/m.exec(toml);
  return Boolean(m) && m[1].trim().toLowerCase() === 'on';
}
