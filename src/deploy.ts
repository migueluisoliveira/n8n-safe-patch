// The migration-style deploy every live change goes through:
// read → transform → (dry run stops here) → backup → refuse if changed live → PUT → read back → verify.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { putBody, type N8n } from './n8n.ts';
import { Stop, type Change, type Transform, type Workflow } from './types.ts';

export type Outcome =
  | { kind: 'in-sync'; live: Workflow }
  | { kind: 'dry-run'; live: Workflow; changes: Change[] }
  | { kind: 'applied'; live: Workflow; changes: Change[]; after: Workflow; backupDir: string };

export interface DeployOptions {
  apply: boolean;
  backupDir: string;
  // Refuse unless the live workflow is still at this updatedAt (undo uses it: restoring over someone
  // else's later edit would erase it).
  expectUpdatedAt?: string;
}

const run = (transform: Transform, wf: Workflow, when: string) => {
  try {
    return transform(wf);
  } catch (err) {
    throw err instanceof Stop ? new Stop(`${when}: ${err.message}`) : err;
  }
};

export async function deploy(n8n: N8n, id: string, transform: Transform, opts: DeployOptions): Promise<Outcome> {
  const live = await n8n.get(id);
  if (opts.expectUpdatedAt && live.updatedAt !== opts.expectUpdatedAt) {
    throw new Stop(`workflow ${id} was changed at ${live.updatedAt}, after the backup (${opts.expectUpdatedAt}). Nothing sent.`);
  }
  const { workflow: next, changes } = run(transform, live, 'before sending');
  if (changes.length === 0) return { kind: 'in-sync', live };
  if (!opts.apply) return { kind: 'dry-run', live, changes };

  mkdirSync(opts.backupDir, { recursive: true });
  writeFileSync(join(opts.backupDir, `${id}.before.json`), JSON.stringify(live, null, 1));

  // n8n has no If-Match, so this check and the PUT are two requests: it narrows the race to
  // milliseconds rather than closing it (docs/adr/001).
  const fresh = await n8n.get(id);
  if (fresh.updatedAt !== live.updatedAt) {
    throw new Stop(`workflow ${id} changed live while this ran (${live.updatedAt} → ${fresh.updatedAt}). Nothing sent; run again to re-plan.`);
  }
  await n8n.put(id, putBody(next));

  const after = await n8n.get(id);
  writeFileSync(join(opts.backupDir, `${id}.after.json`), JSON.stringify(after, null, 1));
  const undo = `Undo: n8n-safe-patch undo ${opts.backupDir} --apply`;
  const fail = (why: string) => new Stop(`sent, but the read-back is wrong: ${why}. ${undo}`);

  let left: Change[];
  try {
    left = transform(after).changes;
  } catch (err) {
    throw fail((err as Error).message);
  }
  if (left.length) throw fail(`still differs in ${left.map((c) => `"${c.node}" ${c.field}`).join(', ')}`);
  const touched = new Set(changes.map((c) => c.node));
  for (const node of live.nodes) {
    if (touched.has(node.name)) continue;
    const now = after.nodes.find((n) => n.name === node.name);
    if (!now || !isDeepStrictEqual(now.parameters, node.parameters)) throw fail(`untouched node "${node.name}" changed`);
  }
  if (!isDeepStrictEqual(after.connections, next.connections)) throw fail('connections changed');
  if (after.active !== live.active) throw fail(`active was ${live.active}, now ${after.active}`);
  return { kind: 'applied', live, changes, after, backupDir: opts.backupDir };
}
