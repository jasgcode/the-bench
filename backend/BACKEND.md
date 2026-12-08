# Backend

FastAPI, Python 3.13, uv. Protocol and invariants: [docs/architecture.md](../docs/architecture.md).

| Path | Holds |
|---|---|
| `main.py` | Wiring only: middleware, routers, health, `/api/features`, engine startup. |
| `engine/` | The seam: `contract.py` and `models.py` are public API; `demo/` is the reference engine. |
| `domain/<area>/router.py` | Validate, authorize, charge quota, call a service or the engine, shape the response. No orchestration. |
| `domain/hearing_socket/` | `frames.py` bounds, `connection.py` the `Hearing` handle and slot, `route.py` the loop. |
| `services/` | Adapters, each with a local stand-in for development. |
| `config/*.toml` | Data a non-programmer edits. Loaders reject an unusable file and name the entry. |

## Adding

- **A route**: `domain/<name>/router.py`, include it in `main.py`, run contract-sync.
- **A judgement**: a contract method (with a safe default where one exists), its types in `engine/models.py`, the demo implementation, a seam test.
- **A cloud service**: an adapter in `services/`, a local stand-in, a `*_from_env()` reader; production refuses to start when it is required and missing.
- **A metered action**: `QUOTA_ACTIONS` and `DEFAULT_LIMITS` in `services/usage_quota.py`, `enforce_usage_quota` at the entry point.
