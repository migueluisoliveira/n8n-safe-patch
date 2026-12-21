// Keep shared helper code identical across many Code nodes, from one master file.
//
// The master is split into units, each headed by the nodes that carry a copy:
//   // @unit pageHelpers: Build page, Render preview
// In each listed node, a unit spans from its first declaration to the end of its last one,
// and that span is replaced with the master text.
import { record } from './fields.ts';
import { syntaxError } from './syntax.ts';
import { Stop, type Change, type Transform } from './types.ts';

interface Unit {
  name: string;
  nodes: string[];
  lines: string[];
  first: string;
  last: string;
  lead: number; // comment lines above the first declaration that belong to the unit
}

const DECL = /^(?:async )?(?:function|const|let|var|class) (\w+)/;
const HEADER = /^\/\/ @unit (\w+): (.+)$/;

const declName = (line: string) => DECL.exec(line)?.[1];

function declLine(lines: string[], name: string): number {
  const hits = lines.flatMap((l, i) => (declName(l) === name ? [i] : []));
  if (hits.length !== 1) throw new Stop(`${name} is declared ${hits.length} times`);
  return hits[0]!;
}

// Index just past the statement that starts at line i. Counting brackets fails on code like
// /[^{}]/, so instead: cut only before a line that starts in column 0 with something other
// than a closing bracket, and take the first cut where the text in between compiles.
// Trailing blank and comment lines belong to whatever comes next.
export function statementEnd(lines: string[], i: number): number {
  for (let k = i + 1; k <= lines.length; k++) {
    if (k < lines.length && !/^[^\s})\]]/.test(lines[k]!)) continue;
    let e = k;
    while (e > i + 1 && (!lines[e - 1]!.trim() || lines[e - 1]!.startsWith('//'))) e--;
    if (syntaxError(lines.slice(i, e).join('\n')) === null) return e;
  }
  throw new Stop(`no end found for the statement at line ${i + 1}`);
}

// The unit's leading comment lines are taken only where the copy really has them: a copy without
// the comment (or a first sync) must not start the span above line 0.
function span(lines: string[], u: Unit): [number, number] {
  let s = declLine(lines, u.first);
  for (let j = 0; j < u.lead && s > 0 && lines[s - 1]!.startsWith('//'); j++) s--;
  return [s, statementEnd(lines, declLine(lines, u.last))];
}

export function parseMaster(text: string): Unit[] {
  const units: Unit[] = [];
  for (const line of text.split('\n')) {
    const m = HEADER.exec(line);
    if (m) units.push({ name: m[1]!, nodes: m[2]!.split(',').map((s) => s.trim()), lines: [], first: '', last: '', lead: 0 });
    else units.at(-1)?.lines.push(line);
  }
  if (units.length === 0) throw new Stop('master has no "// @unit name: node, node" headers');
  for (const u of units) {
    while (u.lines.length && !u.lines.at(-1)!.trim()) u.lines.pop();
    const names = u.lines.map(declName).filter((n) => n !== undefined);
    if (names.length === 0) throw new Stop(`unit ${u.name} declares nothing`);
    [u.first, u.last] = [names[0]!, names.at(-1)!];
    u.lead = u.lines.findIndex((l) => declName(l) !== undefined);
    const [s, e] = span(u.lines, u);
    if (s !== 0 || e !== u.lines.length) throw new Stop(`unit ${u.name} in the master is not one clean block (span ${s}-${e} of ${u.lines.length} lines)`);
  }
  return units;
}

export function syncHelpers(master: string): Transform {
  const units = parseMaster(master);
  return (live) => {
    const wf = structuredClone(live);
    const changes: Change[] = [];
    for (const u of units) {
      for (const name of u.nodes) {
        const node = wf.nodes.find((n) => n.name === name);
        if (!node) throw new Stop(`node "${name}" (unit ${u.name}) is not in the workflow`);
        const code = node.parameters.jsCode;
        if (typeof code !== 'string') throw new Stop(`"${name}" is not a JavaScript Code node`);
        const lines = code.split('\n');
        let s: number, e: number;
        try {
          [s, e] = span(lines, u);
        } catch (err) {
          throw new Stop(`unit ${u.name} not found cleanly in "${name}": ${(err as Error).message}`);
        }
        const next = [...lines.slice(0, s), ...u.lines, ...lines.slice(e)].join('\n');
        if (next === code) continue;
        node.parameters.jsCode = next;
        const original = live.nodes.find((n) => n.name === name)!.parameters.jsCode;
        record(changes, name, 'parameters.jsCode', original, next);
      }
    }
    for (const c of changes) {
      const err = syntaxError(String(c.after));
      if (err) throw new Stop(`"${c.node}" would not parse after the sync: ${err}`);
    }
    return { workflow: wf, changes };
  };
}
