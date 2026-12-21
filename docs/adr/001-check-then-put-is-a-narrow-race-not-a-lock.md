# 001. Check-then-PUT is a narrow race, not a lock

**Status:** accepted

## Context
The worst outcome of a scripted change is silently overwriting an edit someone just saved in the n8n UI. A real fix needs the server to refuse a stale write (`If-Match` / version precondition). n8n's public API has none: PUT replaces the workflow unconditionally.

## Decision
Right before the PUT, GET the workflow again and refuse if `updatedAt` differs from the copy the change was planned on. Nothing is sent in that case; the user re-runs and the change is re-planned on the new version.

## Consequences
The race window shrinks from "however long I looked at the diff" to the milliseconds between two requests. It is not zero, and the README says so instead of calling this a lock. The backup taken before the check means a lost race is still recoverable by hand.
