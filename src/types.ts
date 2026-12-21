// The slice of an n8n workflow this tool reads and writes (GET/PUT /api/v1/workflows/:id).
export interface WfNode {
  name: string;
  type: string;
  parameters: Record<string, unknown>;
  [field: string]: unknown;
}

export interface Workflow {
  id: string;
  name: string;
  nodes: WfNode[];
  connections: Record<string, unknown>;
  settings?: Record<string, unknown>;
  active: boolean;
  updatedAt: string;
  versionId?: string;
}

// One field of one node, before and after a change. Field is a dot path inside the node.
export interface Change {
  node: string;
  field: string;
  before: unknown;
  after: unknown;
}

// A pure change: same input, same output, no I/O. Running it on its own output must change nothing.
export type Transform = (wf: Workflow) => { workflow: Workflow; changes: Change[] };

// Thrown when a change can't be made exactly as described. Nothing has been sent when it's thrown.
export class Stop extends Error {}
