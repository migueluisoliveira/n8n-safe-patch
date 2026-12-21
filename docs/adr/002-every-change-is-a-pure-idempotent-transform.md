# 002. Every change is a pure, idempotent transform

**Status:** accepted

## Context
One-off change scripts mixed planning, I/O and verification, and each re-checked success its own way. Re-running one after a crash could apply an edit twice (a text swap whose new text contains the old one, for example).

## Decision
A change is `(workflow) → (workflow, changes)`: no I/O, never mutates its input, and running it on its own output returns no changes. Rules that would break that are rejected up front (a `replace` whose replacement contains its search text). `patch`, `sync-helpers` and `undo` are all just transforms handed to one `deploy()`.

## Consequences
- Re-running after any failure is safe: it plans only what's left.
- "No changes" means no PUT, so n8n's version history only holds real changes.
- Read-back verification is the same code as planning: run the transform on what the server returned; anything left means the change didn't land.
- New kinds of change get backup, the concurrency check and verification without writing any of it again.
