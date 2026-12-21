import type { Workflow } from './types.ts';

// The four fields n8n's PUT accepts. Anything else (id, active, updatedAt...) is server-owned.
export type PutBody = Pick<Workflow, 'name' | 'nodes' | 'connections' | 'settings'>;

export interface N8n {
  get(id: string): Promise<Workflow>;
  put(id: string, body: PutBody): Promise<void>;
}

export const putBody = (wf: Workflow): PutBody => ({ name: wf.name, nodes: wf.nodes, connections: wf.connections, settings: wf.settings ?? {} });

export function n8nApi(baseUrl: string, apiKey: string): N8n {
  const call = async (method: string, id: string, body?: PutBody) => {
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/v1/workflows/${encodeURIComponent(id)}`, {
      method,
      headers: { 'X-N8N-API-KEY': apiKey, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${method} workflow ${id}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.json();
  };
  return {
    get: async (id) => (await call('GET', id)) as Workflow,
    put: async (id, body) => void (await call('PUT', id, body)),
  };
}
