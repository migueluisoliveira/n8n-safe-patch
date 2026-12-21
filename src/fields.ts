import { isDeepStrictEqual } from 'node:util';
import { Stop, type Change, type WfNode } from './types.ts';

export function getField(node: WfNode, field: string): unknown {
  let cur: unknown = node;
  for (const key of field.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

export function setField(node: WfNode, field: string, value: unknown): void {
  const keys = field.split('.');
  let cur = node as Record<string, unknown>;
  for (const key of keys.slice(0, -1)) {
    const next = cur[key];
    if (next === undefined) cur = cur[key] = {};
    else if (next !== null && typeof next === 'object') cur = next as Record<string, unknown>;
    else throw new Stop(`"${node.name}": ${field} goes through ${key}, which is not an object`);
  }
  cur[keys.at(-1)!] = value;
}

// Records a change, merging repeated edits to the same field so `before` stays the live value.
export function record(changes: Change[], node: string, field: string, before: unknown, after: unknown): void {
  const prev = changes.find((c) => c.node === node && c.field === field);
  if (prev) prev.after = after;
  else changes.push({ node, field, before, after });
  const i = changes.findIndex((c) => c.node === node && c.field === field);
  if (isDeepStrictEqual(changes[i]!.before, changes[i]!.after)) changes.splice(i, 1);
}
