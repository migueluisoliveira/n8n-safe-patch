// Plain line diff for the dry-run report. Fine for Code nodes of a few thousand lines.
export function lineDiff(a: string, b: string): string[] {
  const x = a.split('\n');
  const y = b.split('\n');
  // Trim the shared head and tail first so the LCS table stays small.
  let head = 0;
  while (head < x.length && head < y.length && x[head] === y[head]) head++;
  let tail = 0;
  while (tail < x.length - head && tail < y.length - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++;
  const xs = x.slice(head, x.length - tail);
  const ys = y.slice(head, y.length - tail);
  const L = Array.from({ length: xs.length + 1 }, () => new Array<number>(ys.length + 1).fill(0));
  for (let i = xs.length - 1; i >= 0; i--) for (let j = ys.length - 1; j >= 0; j--) L[i]![j] = xs[i] === ys[j] ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
  const out = [`@@ line ${head + 1}`];
  let i = 0;
  let j = 0;
  while (i < xs.length || j < ys.length) {
    if (i < xs.length && j < ys.length && xs[i] === ys[j]) out.push(`  ${xs[i++]}`), j++;
    else if (i < xs.length && (j === ys.length || L[i + 1]![j]! >= L[i]![j + 1]!)) out.push(`- ${xs[i++]}`);
    else out.push(`+ ${ys[j++]}`);
  }
  return out;
}

export const show = (v: unknown) => (v === undefined ? '(unset)' : JSON.stringify(v));
