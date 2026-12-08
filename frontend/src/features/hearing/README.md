# Hearing

`HearingView` dispatches on the history entry's `started`: `HearingInitView` (setup) or the live courtroom. `markStarted` flips it only after the briefs are read, so a failed analysis leaves counsel on the form with their inputs.

## Setup is two phases

`prepareHearingSession` analyzes both briefs and leaves the session `reviewing`; `startHearingSession` builds the agenda from that analysis. Keep them apart: merged, each brief went to `/api/documents/analyze` twice, doubling extraction, engine calls and quota. `hooks/analyzeOnce.test.ts` fails if that returns.

## The session store is the truth

Anything that must survive the swap from setup to live view lives in the store from `hooks/useHearingSession.ts`, never component state.

- Start patches the session with the current form values first; edits made while reviewing are otherwise lost.
- A restored session has the analysis but no `File` objects, so the entry policy accepts an analyzed document in place of a file.

## Retry is a copy

`retryHearing.ts` makes a new hearing id from the old setup. Server budgets and client scores are keyed by hearing id, so a new id starts clean with nothing to reset. `FIELD_ORIGIN` classifies every `HearingSession` field as setup, attempt or identity, and is typed against every key: a new field fails the build until you classify it. A reopened attempt is `reviewOnly` and never reconnects.

## Bench settings and judge edits

- `BenchSettings` renders `GET /api/judge-instructions`. Its timing shortcuts are read off the opening-block and interruption-delay numbers, never stored twice. An engine's default bench must use the form defaults in `sessionLength.ts`, or a fresh form matches no bench.
- Judge edits live in `agentEdits` and fold over the catalog during render. Seating them in state needs a reseat effect, which the compiler lint rejects and a refetch would wipe. An empty override is sent as empty; the UI cannot clear a field.
- A drafted opposing brief is `aiGenerated: true` and keeps its text in the snapshot, because there is no file to go back to.
