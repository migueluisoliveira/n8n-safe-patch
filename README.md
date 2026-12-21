# n8n-safe-patch

Change live n8n workflows the way you'd run a database migration: **dry-run diff → backup → refuse if someone else changed it → PUT → read back and verify.** Undo goes through the same path.

Editing a production workflow by hand in the UI, or with a one-off script that GETs, edits and PUTs, fails in quiet ways: a text swap hits two places, someone saves in the UI between your GET and your PUT, the server answers 200 but the change isn't there, or the workflow comes back inactive and its triggers stop. This tool exists so that each of those stops the change loudly instead.

It comes from a personal automation system with 80+ n8n workflows, where 23 one-off change scripts had grown the same habits. This is those habits pulled into one tool, with no runtime dependencies.

```
$ n8n-safe-patch patch wf-demo-1 caps.json
Demo: score and notify (wf-demo-1) live at 2026-12-01T10:00:00.000Z

--- "Notify" retryOnFail
- (unset)
+ true

--- "Ask model" parameters.jsonBody
@@ line 1
- ={{ { model: $json.model, temperature: 0.2, messages: [] } }}
+ ={{ { model: $json.model, temperature: 0.2, max_tokens: 3000, messages: [] } }}

would change 2 field(s) in 2 node(s). Dry run: nothing sent. --apply to deploy.

$ n8n-safe-patch patch wf-demo-1 caps.json --apply
...
applied and verified by read-back. now at 2026-12-02T00:00:01.000Z, active=true
backup: backups/patch_wf-demo-1_2026-12-21T22-08-35-890Z
undo:   n8n-safe-patch undo backups/patch_wf-demo-1_2026-12-21T22-08-35-890Z --apply

$ n8n-safe-patch patch wf-demo-1 caps.json      # run it again
nothing to change
```

## How a change goes out

```mermaid
flowchart LR
    A[GET live] --> B[transform<br/>pure, idempotent]
    B -->|no changes| Z[nothing to change]
    B -->|dry run| D[print diff, exit 1]
    B -->|--apply| C[save before.json]
    C --> E{GET again:<br/>updatedAt same?}
    E -->|no| S1[STOP: nothing sent]
    E -->|yes| F[PUT name, nodes,<br/>connections, settings]
    F --> G[GET, save after.json]
    G --> H{transform finds nothing left?<br/>untouched nodes same?<br/>connections same? still active?}
    H -->|no| S2[STOP + undo command]
    H -->|yes| OK[applied]
```

Every change is a **pure function** of the live workflow, `(workflow) → (workflow, changes)`, and running it on its own output must change nothing. That one property does a lot of work. A re-run after a crash is safe. "Nothing to change" means no PUT, so no empty version in n8n's history. And the read-back check is just "run the transform on what came back; it should find nothing to do".

## Commands

**`patch <workflow-id> <patch.json>`**: edits to node fields.

```json
[
  { "op": "set", "node": { "type": "n8n-nodes-base.telegram" }, "field": "retryOnFail", "value": true },
  { "op": "replace", "node": { "name": "Ask model" }, "field": "parameters.jsonBody",
    "find": "temperature: 0.2, messages", "with": "temperature: 0.2, max_tokens: 3000, messages" }
]
```

- `replace` swaps text that occurs **exactly once**. If the text is found 0 times and the replacement is already there, that op is treated as already applied. Any other count stops the patch.
- A `replace` whose new text contains its search text is rejected before anything is read, because it would apply again on every run.
- `node` is `{ "name": ... }` (must match exactly one node) or `{ "type": ... }` (every node of that type, at least one).
- Any changed `jsCode` must compile as the body of an async function (which is how n8n runs Code nodes) before it is sent.

**`sync-helpers <workflow-id> <master.js>`**: keeps shared helper code identical across the Code nodes that carry copies of it. The master file is split into units:

```js
// @unit clean: Score, Tidy
// strips everything but letters and braces
const clean = (s) => String(s).toLowerCase().replace(/[^{}a-z]/g, "");

// @unit score: Score
function score(item) { ... }
```

In each listed node, a unit spans from its first declaration to the end of its last one. That span is replaced with the master text and the rest of the node is kept. The end of a statement is found by parsing, not by counting brackets, because `/[^{}]/` would throw a bracket counter off.

**`undo <backup-dir>`**: puts `before.json` back through the same deploy path. It's refused if the workflow was edited after the patch, because restoring then would erase that later edit.

Dry run is the default for all three. Exit codes: `0` applied or nothing to change, `1` dry run with changes, `2` usage, `3` stopped by a rule, `4` unexpected error.

## Failure modes

| What happens | What the tool does |
|---|---|
| Search text found 2+ times, or 0 times and not yet applied | Stops before reading further. Nothing sent |
| Node name missing or duplicated | Stops. Nothing sent |
| An edit would break a Code node's syntax | Stops. Nothing sent |
| Someone saves in the UI between the plan and the PUT | Second GET sees a new `updatedAt`. Stops; nothing sent; re-run to re-plan |
| PUT returns 200 but the change isn't stored | Read-back still has changes left. STOP with the undo command |
| PUT changes a node the patch didn't touch | Caught by comparing untouched nodes' parameters. STOP with the undo command |
| Workflow comes back inactive | STOP with the undo command: its triggers would stop silently |
| Crash halfway through | Re-run: the transform is idempotent and plans only what's left |
| Two editors racing within milliseconds | **Not fully prevented.** n8n has no `If-Match`. See [ADR 001](docs/adr/001-check-then-put-is-a-narrow-race-not-a-lock.md) |

## Use

```sh
npm install
export N8N_URL=https://n8n.example.com N8N_API_KEY=...
node src/cli.ts patch <workflow-id> patch.json          # look first
node src/cli.ts patch <workflow-id> patch.json --apply  # then send
```

Needs Node 22.18+ (it runs the TypeScript directly). Backups go to `./backups/`, which is git-ignored. They contain whole workflows, so treat them like the workflows themselves.

## Non-goals

- Adding or removing nodes and rewiring connections. Patches edit fields of nodes that already exist.
- Copying one whole workflow into another (master/copy workflows). That needs a per-node list of what the copy keeps, and that list is specific to each pair.
- Locking. n8n doesn't offer it. This tool narrows the race but doesn't claim to close it.

## Tests

```sh
npm run check   # tsc --strict + node:test
```

Each test name says what goes wrong if its rule breaks, e.g. *"an edit saved in the UI while the patch runs is not overwritten: the PUT is refused"*. The deploy tests run against an in-memory n8n (`test/fake.ts`) that bumps `updatedAt` on every save. It can play another editor, or a server that drops or mangles what it was sent. All workflows in the tests are made up.

## How this was built

I wrote and ran the original change scripts against my own production n8n. This repo is a clean-room rewrite of their shared pattern as one tool. I used Claude Code as a pair programmer for the port. The rules, failure modes and test cases come from changes that went wrong, or nearly did. The port also turned up a latent bug in the original helper sync (a unit's leading comment pushed the span start to −1 when a copy didn't have it). It's fixed here and covered by a test.

## License

MIT
