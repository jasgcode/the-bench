# Architecture

## The seam

```
browser ──HTTP──▶ domain/*/router.py ──┐
        ──WS────▶ hearing_socket ──────┴──▶ engine.contract.Engine ──▶ engine/demo, or an installed engine
```

`contract.py` is the source of truth for the methods, the `HearingSession` hooks and the `Hearing` handle. An engine raises `EngineUnavailableError` for a feature it lacks (routes answer 503) and `EngineError` when it failed (502).

## Hearing frames

Client to server, `{"type": ..., "data": {...}}`:

| Type | Transport reads | Then |
|---|---|---|
| `config` | `agents`, `bench_voice`, brief text (bounded) | `session.configure`, reply `config_ack` |
| `set_agenda` | `agenda_items[].topics[]`, `opening_delivered` | `session.set_agenda`, reply `agenda_set_ack` |
| `phase_change` | `phase`, `stt_source` | reply `phase_update`, `session.phase_changed` |
| `browser_transcript` | `text`, only while `RECORDING` | echo `transcript_update`, `session.counsel_spoke` |
| `audio` | base64 PCM16/WebM/MP4 | server STT, then as `browser_transcript` |
| `end_hearing` | optional `student_brief`, `opposing_brief` | `phase_update: ENDED`, `hearing_evaluation: running`, `session.end` |
| `update_agents` | `agents` | `session.update_panel`, reply `agents_updated` |

Server to client, sent by engines: `hearing_opening` and `agent_question` (spoken: `audio`, `audio_format`, `visemes`), `bench_progress`, `argument_score`, `decorum_update`, `opponent_response`, `analysis_limit`, `hearing_evaluation` (`done` with `evaluation`, else `insufficient`/`limit`/`unavailable`/`error` with `message`). The frontend parsers in `frontend/src/features/hearing/` define each frame's fields; a frame they cannot parse is dropped silently.

Close codes: 1008 bad frame, 4001 ticket refused, 4003 origin or id refused, 4008 slot taken or hearing limit, 4009 usage quota. The socket accepts before closing so the browser sees the code.

## Flows

- **Auth.** WorkOS bearer on every call, validated against JWKS. The socket takes a 30-second single-use ticket from `POST /api/auth/ws-ticket`; middleware strips it from the URL. `WORKOS_AVAILABLE=false` plus `TEMP_SHARED_PASSWORD` accepts that password as one shared workspace.
- **Sessions.** `/api/sessions` is scoped by the authenticated subject; the record is the client's JSON snapshot (1 MiB cap), updated with ETags.
- **Costs.** Per-hearing budget (`services/hearing_budget.py`), per-user quota per window (`services/usage_quota.py`, off in development), and the cloud account's own alerts.
- **Speech.** Counsel is transcribed in the browser (Azure, or ElevenLabs Scribe when chosen). The bench is synthesized in `Hearing.speak`; a spent budget or failing voice falls back to text.

## Invariants

- Judgement lives behind the seam.
- The authenticated subject is the only ownership key; no route takes a user id from the client.
- Every ingress is bounded: documents 10 MiB, frames 1 MB, transcripts, agendas, panels, connection time, the hearing budget.
- One voice per turn: spoken frames go through `Hearing.speak`.
- Production fails closed: no engine, auth config, durable store, or a wildcard CORS list stops boot.
- Sensitive text never reaches logs.
- Camera video never leaves the browser.
