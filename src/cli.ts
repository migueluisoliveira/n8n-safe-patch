#!/usr/bin/env node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deploy, type Outcome } from './deploy.ts';
import { lineDiff, show } from './diff.ts';
import { n8nApi } from './n8n.ts';
import { patch, type Op } from './patch.ts';
import { restore } from './restore.ts';
import { syncHelpers } from './sync.ts';
import { Stop, type Transform, type Workflow } from './types.ts';

const USAGE = `n8n-safe-patch <command> [--apply]

  patch <workflow-id> <patch.json>       apply exact-once edits to node fields
  sync-helpers <workflow-id> <master.js> copy shared helper units into the Code nodes that carry them
  undo <backup-dir>                      put a backup's before copy back (refused if edited since)

Dry run by default: shows the diff, changes nothing, exits 1 if there is something to change.
--apply backs up, refuses if the workflow changed live, PUTs and verifies the read-back.
Needs N8N_URL and N8N_API_KEY in the environment.`;

function report(out: Outcome): number {
  const wf = out.live;
  console.log(`${wf.name} (${wf.id}) live at ${wf.updatedAt}`);
  if (out.kind === 'in-sync') return console.log('nothing to change'), 0;
  for (const c of out.changes) {
    console.log(`\n--- "${c.node}" ${c.field}`);
    if (typeof c.before === 'string' && typeof c.after === 'string') console.log(lineDiff(c.before, c.after).join('\n'));
    else console.log(`- ${show(c.before)}\n+ ${show(c.after)}`);
  }
  const nodes = new Set(out.changes.map((c) => c.node)).size;
  if (out.kind === 'dry-run') return console.log(`\nwould change ${out.changes.length} field(s) in ${nodes} node(s). Dry run: nothing sent. --apply to deploy.`), 1;
  console.log(`\napplied and verified by read-back. now at ${out.after.updatedAt}, active=${out.after.active}`);
  console.log(`backup: ${out.backupDir}\nundo:   n8n-safe-patch undo ${out.backupDir} --apply`);
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const apply = argv.includes('--apply');
  const [cmd, a, b] = argv.filter((x) => x !== '--apply');
  const { N8N_URL, N8N_API_KEY } = process.env;
  if (!cmd || cmd === '--help' || !a) return console.log(USAGE), cmd ? 0 : 2;
  if (!N8N_URL || !N8N_API_KEY) return console.error('set N8N_URL and N8N_API_KEY'), 2;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let id: string;
  let transform: Transform;
  let expectUpdatedAt: string | undefined;
  if (cmd === 'patch' && b) {
    [id, transform] = [a, patch(JSON.parse(readFileSync(b, 'utf8')) as Op[])];
  } else if (cmd === 'sync-helpers' && b) {
    [id, transform] = [a, syncHelpers(readFileSync(b, 'utf8'))];
  } else if (cmd === 'undo') {
    const file = (suffix: string) => {
      const name = readdirSync(a).find((f) => f.endsWith(suffix));
      if (!name) throw new Stop(`no *${suffix} in ${a}`);
      return JSON.parse(readFileSync(join(a, name), 'utf8')) as Workflow;
    };
    const [before, after] = [file('.before.json'), file('.after.json')];
    [id, transform, expectUpdatedAt] = [before.id, restore(before), after.updatedAt];
  } else {
    return console.error(USAGE), 2;
  }
  const backupDir = join('backups', `${cmd}_${id}_${stamp}`);
  return report(await deploy(n8nApi(N8N_URL, N8N_API_KEY), id, transform, { apply, backupDir, expectUpdatedAt }));
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Stop ? `STOP: ${err.message}` : err);
    process.exit(err instanceof Stop ? 3 : 4);
  },
);
