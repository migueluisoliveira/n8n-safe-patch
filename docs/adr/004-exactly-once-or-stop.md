# 004. Exactly once, or stop

**Status:** accepted

## Context
Text in production Code nodes and expressions drifts: someone edits a line in the UI, or the same snippet ends up in two places. A swap that picks "the first match" or "all matches" then changes the wrong thing, and nothing complains.

## Decision
A `replace` must find its search text exactly once in each node it targets. Found 0 times with the replacement already present counts as applied (that's what makes re-runs safe). Every other count stops the whole patch before anything is sent. Selecting a node by name must match exactly one node; by type, at least one.

## Consequences
Some patches are refused that would have "worked". The fix is a longer, more specific search string, which also documents exactly what was meant to change.
