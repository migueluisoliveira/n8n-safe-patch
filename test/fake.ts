// An in-memory n8n that behaves like the real API where it matters here: PUT bumps updatedAt,
// GET returns a copy. Hooks let a test play another editor or a server that drops changes.
import type { N8n, PutBody } from '../src/n8n.ts';
import type { Workflow } from '../src/types.ts';

export class FakeN8n implements N8n {
  puts = 0;
  gets = 0;
  onGet?: (n: number) => void; // called before the nth GET is answered (1-based)
  storeFilter?: (body: PutBody) => PutBody; // what the server actually keeps
  private wfs = new Map<string, Workflow>();
  private clock = 0;

  constructor(...wfs: Workflow[]) {
    for (const wf of wfs) this.wfs.set(wf.id, structuredClone(wf));
  }

  async get(id: string) {
    this.onGet?.(++this.gets);
    const wf = this.wfs.get(id);
    if (!wf) throw new Error(`GET workflow ${id}: HTTP 404`);
    return structuredClone(wf);
  }

  async put(id: string, body: PutBody) {
    this.puts++;
    this.edit(id, (wf) => Object.assign(wf, structuredClone(this.storeFilter ? this.storeFilter(body) : body)));
  }

  // Another editor saving in the n8n UI.
  edit(id: string, change: (wf: Workflow) => void) {
    const wf = this.wfs.get(id)!;
    change(wf);
    wf.updatedAt = `2026-12-01T11:00:${String(++this.clock).padStart(2, '0')}.000Z`;
  }

  peek(id: string) {
    return structuredClone(this.wfs.get(id)!);
  }
}
