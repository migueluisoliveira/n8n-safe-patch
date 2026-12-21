# 003. The read-back decides, not the status code

**Status:** accepted

## Context
A 200 from PUT says the request was accepted, not that the workflow now holds the change, still holds everything else, or is still active. Reporting "applied" when it isn't is worse than failing: the next person trusts it.

## Decision
After the PUT, GET the workflow and require all of: the transform finds nothing left to do, every node the change didn't touch has the same parameters, connections equal the planned ones, and `active` is unchanged. Any miss is a STOP that prints the undo command. `before.json` and `after.json` are kept either way.

## Consequences
A change can be "sent but wrong", and the tool says exactly that rather than retrying on its own: the safe next step (undo or fix forward) depends on what went wrong, and that is a human call.
