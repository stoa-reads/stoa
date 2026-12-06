// The Worker's module (wrangler.toml main). The default export is the app (worker.js). SiteGateway is a
// named entrypoint that only stoareads.com's Worker reaches, through its service binding (WS-25,
// Forge R2): a public request to stoareads.app, cltbb.com or workers.dev can never come in this way.
// It lives apart from worker.js because cloudflare:workers exists only on Cloudflare, not in the tests.

import { WorkerEntrypoint } from 'cloudflare:workers';
import worker, { siteGateway } from './worker.js';

export default worker;

export class SiteGateway extends WorkerEntrypoint {
  fetch(request) {
    return siteGateway(request, this.env, this.ctx);
  }
}
