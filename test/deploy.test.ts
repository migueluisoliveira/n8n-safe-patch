// Each test name says what goes wrong if the rule breaks.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { deploy } from '../src/deploy.ts';
import { patch } from '../src/patch.ts';
import { restore } from '../src/restore.ts';
import { Stop, type Workflow } from '../src/types.ts';
import { FakeN8n } from './fake.ts';
import { fixture } from './fixture.ts';

const ID = 'wf-demo-1';
const retry = patch([{ op: 'set', node: { type: 'n8n-nodes-base.telegram' }, field: 'retryOnFail', value: true }]);
const dir = () => join(mkdtempSync(join(tmpdir(), 'nsp-')), 'backup');
const stop = (re: RegExp) => (e: unknown) => e instanceof Stop && re.test(e.message);

test('a dry run sends nothing and writes no backup', async () => {
  const n8n = new FakeN8n(fixture());
  const d = dir();
  const out = await deploy(n8n, ID, retry, { apply: false, backupDir: d });
  assert.equal(out.kind, 'dry-run');
  assert.equal(n8n.puts, 0);
  assert.equal(existsSync(d), false);
});

test('nothing to change means no PUT, so n8n does not record a new version for a no-op', async () => {
  const wf = fixture();
  wf.nodes[3]!.retryOnFail = true;
  const n8n = new FakeN8n(wf);
  assert.equal((await deploy(n8n, ID, retry, { apply: true, backupDir: dir() })).kind, 'in-sync');
  assert.equal(n8n.puts, 0);
});

test('apply writes the before and after copies, which are what undo and post-mortems rely on', async () => {
  const n8n = new FakeN8n(fixture());
  const d = dir();
  const out = await deploy(n8n, ID, retry, { apply: true, backupDir: d });
  assert.equal(out.kind, 'applied');
  assert.equal(n8n.peek(ID).nodes[3]!.retryOnFail, true);
  const before = JSON.parse(readFileSync(join(d, `${ID}.before.json`), 'utf8')) as Workflow;
  const after = JSON.parse(readFileSync(join(d, `${ID}.after.json`), 'utf8')) as Workflow;
  assert.equal(before.nodes[3]!.retryOnFail, undefined);
  assert.equal(after.nodes[3]!.retryOnFail, true);
});

test('an edit saved in the UI while the patch runs is not overwritten: the PUT is refused', async () => {
  const n8n = new FakeN8n(fixture());
  n8n.onGet = (n) => n === 2 && n8n.edit(ID, (wf) => (wf.nodes[0]!.parameters.path = 'renamed'));
  await assert.rejects(deploy(n8n, ID, retry, { apply: true, backupDir: dir() }), stop(/changed live while this ran/));
  assert.equal(n8n.puts, 0);
  assert.equal(n8n.peek(ID).nodes[0]!.parameters.path, 'renamed');
});

test('a 200 that did not store the change is reported as a failure with the undo command', async () => {
  const n8n = new FakeN8n(fixture());
  n8n.storeFilter = (body) => ({ ...body, nodes: fixture().nodes });
  await assert.rejects(deploy(n8n, ID, retry, { apply: true, backupDir: dir() }), stop(/read-back is wrong: still differs in "Notify" retryOnFail\. Undo: /));
});

test('a node the patch did not touch coming back different is caught, not just the intended field', async () => {
  const n8n = new FakeN8n(fixture());
  n8n.storeFilter = (body) => {
    const b = structuredClone(body);
    b.nodes[1]!.parameters.jsCode = 'return [];';
    return b;
  };
  await assert.rejects(deploy(n8n, ID, retry, { apply: true, backupDir: dir() }), stop(/untouched node "Score" changed/));
});

test('a workflow left inactive after the PUT is a failure: its triggers would silently stop', async () => {
  const n8n = new FakeN8n(fixture());
  n8n.storeFilter = (body) => {
    n8n.edit(ID, (wf) => (wf.active = false));
    return body;
  };
  await assert.rejects(deploy(n8n, ID, retry, { apply: true, backupDir: dir() }), stop(/active was true, now false/));
});

test('undo puts the before copy back and verifies it by read-back', async () => {
  const n8n = new FakeN8n(fixture());
  const out = await deploy(n8n, ID, retry, { apply: true, backupDir: dir() });
  assert.equal(out.kind, 'applied');
  if (out.kind !== 'applied') return;
  const back = await deploy(n8n, ID, restore(out.live), { apply: true, backupDir: dir(), expectUpdatedAt: out.after.updatedAt });
  assert.equal(back.kind, 'applied');
  assert.equal(n8n.peek(ID).nodes[3]!.retryOnFail, undefined);
});

test('undo refuses when someone edited after the patch: restoring would erase their work', async () => {
  const n8n = new FakeN8n(fixture());
  const out = await deploy(n8n, ID, retry, { apply: true, backupDir: dir() });
  if (out.kind !== 'applied') return assert.fail(out.kind);
  n8n.edit(ID, (wf) => (wf.nodes[0]!.parameters.path = 'later'));
  await assert.rejects(deploy(n8n, ID, restore(out.live), { apply: true, backupDir: dir(), expectUpdatedAt: out.after.updatedAt }), stop(/after the backup/));
  assert.equal(n8n.peek(ID).nodes[0]!.parameters.path, 'later');
});
