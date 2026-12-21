// Each test name says what goes wrong if the rule breaks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { patch } from '../src/patch.ts';
import { Stop } from '../src/types.ts';
import { fixture } from './fixture.ts';

const capTokens = { op: 'replace', node: { name: 'Ask model' }, field: 'parameters.jsonBody', find: 'temperature: 0.2, messages', with: 'temperature: 0.2, max_tokens: 3000, messages' } as const;

test('replace changes only the named field and leaves the live object untouched', () => {
  const live = fixture();
  const { workflow, changes } = patch([capTokens])(live);
  assert.match(String(workflow.nodes[2]!.parameters.jsonBody), /max_tokens: 3000/);
  assert.equal(live.nodes[2]!.parameters.jsonBody, fixture().nodes[2]!.parameters.jsonBody);
  assert.deepEqual(changes.map((c) => [c.node, c.field]), [['Ask model', 'parameters.jsonBody']]);
});

test('a second run is a no-op, so re-running after a partial failure never doubles an edit', () => {
  const once = patch([capTokens])(fixture()).workflow;
  assert.deepEqual(patch([capTokens])(once).changes, []);
});

test('text found twice is refused: guessing which copy to change is how the wrong node gets edited', () => {
  const wf = fixture();
  wf.nodes[2]!.parameters.jsonBody = 'temperature: 0.2, messages, temperature: 0.2, messages';
  assert.throws(() => patch([capTokens])(wf), (e) => e instanceof Stop && /2 times/.test(e.message));
});

test('text that has drifted live (found 0 times, not yet applied) is refused instead of skipped', () => {
  const wf = fixture();
  wf.nodes[2]!.parameters.jsonBody = 'temperature: 0.7, messages';
  assert.throws(() => patch([capTokens])(wf), /0 times/);
});

test('a replacement that contains its own search text is rejected up front: it would apply again on every run', () => {
  assert.throws(() => patch([{ ...capTokens, find: 'messages: []', with: 'messages: [], stream: false' }]), /idempotent/);
});

test('$& in the replacement is inserted literally, not expanded like String.replace patterns', () => {
  const op = { op: 'replace', node: { name: 'Score' }, field: 'parameters.jsCode', find: 'return item.reviews > 10 ? 2 : 1;', with: 'return String(item.reviews).replace(/\\d/g, "$&") ? 2 : 1;' } as const;
  const code = String(patch([op])(fixture()).workflow.nodes[1]!.parameters.jsCode);
  assert.ok(code.includes('"$&"'));
});

test('a Code node edit that breaks the syntax is stopped before anything is sent', () => {
  const op = { op: 'replace', node: { name: 'Score' }, field: 'parameters.jsCode', find: '  return item.reviews > 10 ? 2 : 1;\n}', with: '  return item.reviews > 10 ? 2 : 1;' } as const;
  assert.throws(() => patch([op])(fixture()), /would not parse/);
});

test('set by type reaches every matching node and reports only the ones that actually changed', () => {
  const ops = [
    { op: 'set', node: { type: 'n8n-nodes-base.telegram' }, field: 'retryOnFail', value: true },
    { op: 'set', node: { type: 'n8n-nodes-base.telegram' }, field: 'maxTries', value: 3 },
  ] as const;
  const { changes } = patch([...ops])(fixture());
  assert.deepEqual(changes.map((c) => `${c.node}.${c.field}`), ['Notify.retryOnFail', 'Notify.maxTries']);
});

test('a node name that is missing or duplicated stops the patch', () => {
  assert.throws(() => patch([{ ...capTokens, node: { name: 'Ask modle' } }])(fixture()), /found 0 times/);
  const wf = fixture();
  wf.nodes.push(structuredClone(wf.nodes[2]!));
  assert.throws(() => patch([capTokens])(wf), /found 2 times/);
});

test('two edits to one field report the live value as before, so the diff shows the whole change', () => {
  const ops = [
    { op: 'set', node: { name: 'Notify' }, field: 'parameters.text', value: 'step' },
    { op: 'set', node: { name: 'Notify' }, field: 'parameters.text', value: 'final' },
  ] as const;
  assert.deepEqual(patch([...ops])(fixture()).changes, [{ node: 'Notify', field: 'parameters.text', before: 'done', after: 'final' }]);
});

test('the dry-run diff lists removed lines before added ones and keeps shared lines as context', async () => {
  const { lineDiff } = await import('../src/diff.ts');
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nB\nc'), ['@@ line 2', '- b', '+ B']);
  assert.deepEqual(lineDiff('a\nb\nc\nd', 'a\nx\nc\ny'), ['@@ line 2', '- b', '+ x', '  c', '- d', '+ y']);
});
