# Writing an engine

An engine is a Python package that subclasses `engine.contract.Engine`. The open backend loads it at boot and routes every judgement to it. `backend/engine/demo` is a complete, small example; read it alongside this page.

## 1. Implement the contract

```python
# my_engine/__init__.py
from engine import Engine, EngineUnavailableError, Hearing, HearingSession
from engine.models import EngineStatus, ...

class MyHearing(HearingSession):
    async def counsel_spoke(self, text: str) -> None:
        if self.hearing.charge("analysis_calls"):          # budget first, then the model
            self.hearing.start_soon(self._maybe_ask, text)  # keep the socket reading

    async def _maybe_ask(self, text: str) -> None:
        question = await my_model(text)
        await self.hearing.speak(
            {"type": "agent_question", "data": {"agent_id": "j1", "agent_name": "Judge", "question": question}},
            text=question, speaker="judge",
        )

class MyEngine(Engine):
    def status(self) -> EngineStatus:
        return EngineStatus(name="mine", label="My engine", ready=True)
    def open_hearing(self, hearing: Hearing) -> HearingSession:
        return MyHearing(hearing)
    ...  # panel, judge_instructions, analyze_brief, draft_opposing_brief,
         # predict_agenda, socratic_reply
```

Rules the transport relies on:

- Spend through `hearing.charge(...)` before every paid call, and stop when it says no. Send one `analysis_limit` frame the first time it does.
- Put long work in `hearing.start_soon`; it is cancelled when the socket closes.
- Send spoken frames with `hearing.speak` so turns never overlap.
- `end` finishes with exactly one `hearing_evaluation` frame.
- Raise `EngineUnavailableError` for a feature you do not offer.
- Log ids, counts and timings, never brief, transcript or model text.

## 2. Register it

Declare an entry point in your package's `pyproject.toml`:

```toml
[project.entry-points."the_bench.engines"]
mine = "my_engine:MyEngine"
```

Install the package into the backend's environment (`uv add` from a path, a private index, or a git URL with credentials) and set `BENCH_ENGINE=mine`. During development, `BENCH_ENGINE=my_engine:MyEngine` works without an entry point.

Keep your engine in its own repository and depend on this one; nothing in this repository needs to know your engine exists.

## 3. Prove it

Run the backend's socket test against your engine by setting it in a fixture (`engine.set_engine(MyEngine())`), and run the frontend against it with `./tools/dev.sh`. The frames you send must parse in the frontend's readers (`frontend/src/features/hearing/`); a frame they cannot read is dropped without an error.
