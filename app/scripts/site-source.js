// Where an app sync reads .com's files. Since the move to the stoa monorepo the built pages (site/best/, site/prize/,
// rows.json, ...) are no longer committed: `npm run books` writes them at deploy and in CI. So a sync reads either
//   - a commit (`--ref`, the old way: an older checkout whose site/ is in git), or
//   - with `--built`, the working tree of a checkout at a clean HEAD after `npm run books`: committed files must match
//     HEAD (the build only adds ignored ones), and the manifests record HEAD as the source commit.
// It answers the three git calls the syncs make (rev-parse, show <commit>:<path>, ls-tree) the same way either way.

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function siteSource(site, { ref = 'HEAD', built = false } = {}) {
  const real = (...a) => execFileSync('git', ['-C', site, ...a], { maxBuffer: 1 << 26 });
  if (!built) return real;
  if (ref !== 'HEAD') throw new Error('--built reads the working tree, so it takes no --ref');
  const dirty = real('status', '--porcelain', '--untracked-files=no').toString().trim();
  if (dirty) throw new Error(`--built needs ${site} at a clean HEAD; changed:\n${dirty}`);
  const head = real('rev-parse', 'HEAD^{commit}');
  const files = (dir) =>
    readdirSync(join(site, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(`${dir}${e.name}/`) : [`${dir}${e.name}`],
    );
  return (cmd, ...a) => {
    if (cmd === 'rev-parse') return head;
    if (cmd === 'show') return readFileSync(join(site, a[0].slice(a[0].indexOf(':') + 1)));
    if (cmd === 'ls-tree' && a[0] === '-d') {
      const dir = a.at(-1).slice(a.at(-1).indexOf(':') + 1);
      return Buffer.from(
        readdirSync(join(site, dir))
          .filter((n) => statSync(join(site, dir, n)).isDirectory())
          .join('\n'),
      );
    }
    if (cmd === 'ls-tree' && a[0] === '-r') return Buffer.from(files(a.at(-1)).join('\n'));
    throw new Error(`siteSource: no --built answer for git ${cmd} ${a.join(' ')}`);
  };
}
