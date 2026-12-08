# The Bench

Practice appellate oral argument out loud. You upload the briefs, a judge panel predicts what it will ask, and then you argue while the bench interrupts with questions, in 3D, in voice, against a clock. At the end you get a scored review.

This repository is the open half of The Bench: the full web app and the backend that runs it. The part that decides **what the judges say and how you scored** is an *engine* behind a small, documented contract. The engine that ships here is a scripted demo: it asks questions built from your briefs' own headings and scores delivery by counting. It needs no API keys.

```
 browser ── React app ──▶ FastAPI backend ──▶ engine contract ──▶ demo engine (here)
                          auth · sessions ·                  └──▶ your engine (a package you install)
                          quotas · speech ·
                          hearing socket
```

## What's in the box

- **The courtroom**: a live hearing over WebSocket with 3D judge avatars and lip sync, captions, argument and rebuttal timers, and a speech queue so judges never talk over each other.
- **Setup**: brief upload and extraction, a predicted agenda, bench settings, panel editing, court-specific etiquette guides you can edit.
- **Review**: transcripts, a sectioned score sheet with quoted evidence, and a retry that keeps your setup.
- **Socratic study**: a question-and-answer tutor mode.
- **Presentation coach**: optional on-device camera analysis (MediaPipe in a worker; video never leaves the browser).
- **The plumbing**: WorkOS auth with single-use WebSocket tickets, per-hearing budgets and per-user quotas, Cosmos or local-file storage, Azure Speech or ElevenLabs for speech.

## Run it locally

You need [uv](https://docs.astral.sh/uv/) and [bun](https://bun.sh).

```bash
cp .env.example .env
```

For a local sign-in without a WorkOS account, set these two in `.env`:

```bash
WORKOS_AVAILABLE=false
TEMP_SHARED_PASSWORD=pick-a-long-random-string
```

Then start both sides:

```bash
./tools/dev.sh
```

Open http://localhost:5173, sign in with that password, and start a hearing. With no Azure keys, storage goes to `backend/.local_cloud/`, briefs are read locally (PDF and DOCX; no OCR), and the bench speaks as text. Live speech recognition needs an Azure Speech key (`AZURE_SPEECH_*`).

## Bring your own engine

Implement `Engine` from [`backend/engine/contract.py`](backend/engine/contract.py) in your own package, register it under the `the_bench.engines` entry point, install it next to the backend, and set `BENCH_ENGINE`. [docs/writing-an-engine.md](docs/writing-an-engine.md) covers this step by step.

## Docs

- [docs/architecture.md](docs/architecture.md): components, the seam, the hearing protocol, invariants
- [backend/BACKEND.md](backend/BACKEND.md) and [frontend/FRONTEND.md](frontend/FRONTEND.md): where code goes
- [AGENTS.md](AGENTS.md): commands and rules, for coding agents and people alike

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
