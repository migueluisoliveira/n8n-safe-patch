// Declarative edits to node fields, applied as a pure function. Every rule here exists because a
// looser version once changed the wrong thing or changed it twice.
import { getField, record, setField } from './fields.ts';
import { syntaxError } from './syntax.ts';
import { Stop, type Change, type Transform, type WfNode, type Workflow } from './types.ts';

export type Selector = { name: string } | { type: string };

export type Op =
  // Swap text that occurs exactly once. Already swapped (find absent, replacement present) is a no-op.
  | { op: 'replace'; node: Selector; field: string; find: string; with: string }
  // Set a field to a value; equal already is a no-op.
  | { op: 'set'; node: Selector; field: string; value: unknown };

const count = (hay: string, needle: string) => hay.split(needle).length - 1;

function select(wf: Workflow, sel: Selector): WfNode[] {
  if ('name' in sel) {
    const hits = wf.nodes.filter((n) => n.name === sel.name);
    if (hits.length !== 1) throw new Stop(`node "${sel.name}" found ${hits.length} times, expected 1`);
    return hits;
  }
  const hits = wf.nodes.filter((n) => n.type === sel.type);
  if (hits.length === 0) throw new Stop(`no node of type ${sel.type}`);
  return hits;
}

function validate(op: Op): void {
  if (op.op !== 'replace') return;
  if (op.find === '') throw new Stop('replace: find is empty');
  // If the new text still contains the old, a second run would apply the swap again.
  if (op.with.includes(op.find)) throw new Stop(`replace: the replacement contains the search text, so it would not be idempotent: ${JSON.stringify(op.find)}`);
}

export function patch(ops: Op[]): Transform {
  ops.forEach(validate);
  return (live) => {
    const wf = structuredClone(live);
    const changes: Change[] = [];
    for (const op of ops) {
      for (const node of select(wf, op.node)) {
        const before = getField(node, op.field);
        let after: unknown;
        if (op.op === 'set') after = op.value;
        else {
          if (typeof before !== 'string') throw new Stop(`"${node.name}": ${op.field} is not text`);
          const n = count(before, op.find);
          if (n === 0 && before.includes(op.with)) continue; // applied on an earlier run
          if (n !== 1) throw new Stop(`"${node.name}": ${op.field} contains the search text ${n} times, expected 1: ${JSON.stringify(op.find)}`);
          after = before.replace(op.find, () => op.with);
        }
        const original = getField(live.nodes[wf.nodes.indexOf(node)]!, op.field);
        setField(node, op.field, structuredClone(after));
        record(changes, node.name, op.field, original, after);
      }
    }
    for (const c of changes) {
      if (!c.field.endsWith('jsCode')) continue;
      const err = syntaxError(String(c.after));
      if (err) throw new Stop(`"${c.node}" would not parse after the change: ${err}`);
    }
    return { workflow: wf, changes };
  };
}
