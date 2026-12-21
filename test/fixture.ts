// A made-up workflow shaped like the n8n API's: a webhook, a Code node, two Telegram nodes, one LLM call.
import type { Workflow } from '../src/types.ts';

export function fixture(): Workflow {
  return {
    id: 'wf-demo-1',
    name: 'Demo: score and notify',
    active: true,
    updatedAt: '2026-12-01T10:00:00.000Z',
    versionId: 'v1',
    settings: { executionOrder: 'v1' },
    connections: { Webhook: { main: [[{ node: 'Score', type: 'main', index: 0 }]] } },
    nodes: [
      { name: 'Webhook', type: 'n8n-nodes-base.webhook', parameters: { path: 'demo' } },
      {
        name: 'Score',
        type: 'n8n-nodes-base.code',
        parameters: {
          jsCode: [
            'const clean = (s) => String(s).replace(/[^{}a-z]/g, "");',
            '',
            'function score(item) {',
            '  return item.reviews > 10 ? 2 : 1;',
            '}',
            '',
            'return $input.all().map((i) => ({ json: { score: score(i.json) } }));',
          ].join('\n'),
        },
      },
      { name: 'Ask model', type: 'n8n-nodes-base.httpRequest', parameters: { jsonBody: '={{ { model: $json.model, temperature: 0.2, messages: [] } }}' } },
      { name: 'Notify', type: 'n8n-nodes-base.telegram', parameters: { text: 'done' } },
      { name: 'Notify owner', type: 'n8n-nodes-base.telegram', parameters: { text: 'owner' }, retryOnFail: true, maxTries: 3 },
    ],
  };
}
