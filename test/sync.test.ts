// Each test name says what goes wrong if the rule breaks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMaster, statementEnd, syncHelpers } from '../src/sync.ts';
import type { Workflow } from '../src/types.ts';
import { fixture } from './fixture.ts';

// Score carries old copies of clean() and score(); a second Code node carries clean() too.
function twoCopies(): Workflow {
  const wf = fixture();
  wf.nodes.push({ name: 'Tidy', type: 'n8n-nodes-base.code', parameters: { jsCode: 'const clean = (s) => String(s).replace(/[^{}a-z]/g, "");\nreturn [];' } });
  return wf;
}

const MASTER = [
  '// @unit clean: Score, Tidy',
  '// strips everything but letters and braces',
  'const clean = (s) => String(s).toLowerCase().replace(/[^{}a-z]/g, "");',
  '',
  '// @unit score: Score',
  'function score(item) {',
  '  if (!item) return 0;',
  '  return item.reviews > 10 ? 2 : 1;',
  '}',
].join('\n');

test('regex brackets like [^{}] do not end a statement early: bracket counting would cut the helper in half', () => {
  const lines = ['const re = /[^{}]/g;', 'function f() {', '  return "}";', '}', 'return 1;'];
  assert.equal(statementEnd(lines, 0), 1);
  assert.equal(statementEnd(lines, 1), 4);
});

test('every listed copy is replaced with the master text, and the rest of each node is kept', () => {
  const { workflow, changes } = syncHelpers(MASTER)(twoCopies());
  assert.deepEqual(changes.map((c) => c.node).sort(), ['Score', 'Tidy']);
  const score = String(workflow.nodes[1]!.parameters.jsCode);
  assert.ok(score.includes('// strips everything') && score.includes('if (!item) return 0;'));
  assert.ok(score.endsWith('return $input.all().map((i) => ({ json: { score: score(i.json) } }));'));
  assert.ok(String(workflow.nodes[5]!.parameters.jsCode).endsWith('\nreturn [];'));
});

test('a copy without the unit\'s leading comment gets it added, not the node duplicated above line 0', () => {
  const { workflow } = syncHelpers(MASTER)(twoCopies());
  const tidy = String(workflow.nodes[5]!.parameters.jsCode);
  assert.equal(tidy, '// strips everything but letters and braces\nconst clean = (s) => String(s).toLowerCase().replace(/[^{}a-z]/g, "");\nreturn [];');
});

test('a synced workflow syncs to itself: no drift means no PUT', () => {
  const once = syncHelpers(MASTER)(twoCopies()).workflow;
  assert.deepEqual(syncHelpers(MASTER)(once).changes, []);
});

test('a helper missing from a listed node stops the sync rather than skipping that copy', () => {
  const wf = twoCopies();
  wf.nodes[5]!.parameters.jsCode = 'return [];';
  assert.throws(() => syncHelpers(MASTER)(wf), /unit clean not found cleanly in "Tidy"/);
});

test('a helper declared twice in one node stops the sync: there is no safe guess which copy is live', () => {
  const wf = twoCopies();
  wf.nodes[5]!.parameters.jsCode += '\nconst clean = 1;';
  assert.throws(() => syncHelpers(MASTER)(wf), /declared 2 times/);
});

test('a master unit with stray code after its last declaration is refused before any node is read', () => {
  assert.throws(() => parseMaster('// @unit u: A\nconst a = 1;\nconsole.log(a);'), /not one clean block/);
});

test('a master with no unit headers is refused instead of syncing nothing and reporting success', () => {
  assert.throws(() => parseMaster('const a = 1;'), /no "\/\/ @unit/);
});
