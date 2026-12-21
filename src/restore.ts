// Undo as a transform: put a backup's name, nodes, connections and settings back.
// Going through deploy() gives undo the same refusal check and read-back as any change.
import { isDeepStrictEqual } from 'node:util';
import { record } from './fields.ts';
import type { Change, Transform, Workflow } from './types.ts';

export function restore(backup: Workflow): Transform {
  return (live) => {
    const changes: Change[] = [];
    const names = new Set([...live.nodes, ...backup.nodes].map((n) => n.name));
    for (const name of names) {
      const now = live.nodes.find((n) => n.name === name);
      const then = backup.nodes.find((n) => n.name === name);
      if (!now || !then) {
        record(changes, name, '(node)', now ? 'present' : 'absent', then ? 'present' : 'absent');
        continue;
      }
      for (const key of new Set([...Object.keys(now), ...Object.keys(then)])) {
        if (!isDeepStrictEqual(now[key], then[key])) record(changes, name, key, now[key], then[key]);
      }
    }
    for (const key of ['name', 'connections', 'settings'] as const) {
      if (!isDeepStrictEqual(live[key], backup[key])) record(changes, '(workflow)', key, live[key], backup[key]);
    }
    const workflow = { ...structuredClone(live), ...structuredClone({ name: backup.name, nodes: backup.nodes, connections: backup.connections, settings: backup.settings }) };
    return { workflow, changes };
  };
}
