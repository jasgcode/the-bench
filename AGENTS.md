# AGENTS.md

The Bench: practice appellate oral argument against a judge panel that interrupts and scores you. This repo is the React app and the FastAPI backend. Every judgement (reading a brief, the agenda, when a judge asks, the score) sits behind the **engine contract**, `backend/engine/contract.py`. `backend/engine/demo` is the scripted reference engine.

Read next, by what you touch:

- backend: [backend/BACKEND.md](backend/BACKEND.md)
- frontend: [frontend/FRONTEND.md](frontend/FRONTEND.md)
- socket frames, auth, invariants: [docs/architecture.md](docs/architecture.md)
- the contract or an engine: [docs/writing-an-engine.md](docs/writing-an-engine.md)

## Gates

```bash
cd backend && uv run ruff check . && uv run ruff format --check . && uv run ty check . && uv run pytest
```

```bash
cd frontend && bun run typecheck && bun run lint && bun run format:check && bun run test:run
```

E2E is `CI=1 bun run e2e` in `frontend/`. It needs port 5174 free and one worker; with parallel workers the presentation-coach spec times out.

## Contract-sync

A route's request or response shape changed: regenerate both files and commit them with the change. Done when the frontend typechecks.

```bash
cd backend && uv run python export_openapi.py && cd ../frontend && bun run gen:api
```

## Rules

- **The seam.** Routes and the hearing socket import `engine`, nothing below it. A new judgement is a contract method, its demo implementation, and an engine-swap test in `tests/test_engine_seam.py`, in one change.
- **Public API.** The contract and the socket frames are used by engines in other repos. Adding is cheap; renaming or removing breaks them, so say so in the PR title. A frame changes in the frontend parser, the transport and the demo together.
- **Generated.** `frontend/src/api/types.ts` and `frontend/src/routeTree.gen.ts`: change the source and regenerate.
- **Logs** carry ids, counts, sizes, status and latency. Brief, transcript, question and model text stay out, in engines too.
- **One backend instance.** The socket slot and budgets are process-local.
- `./tools/dev.sh` starts both sides. A Vite already answering on :5173 is reusable.
