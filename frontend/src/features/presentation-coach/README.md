# Presentation coach

Opt-in camera recording during a hearing, analysed on the device with MediaPipe in a worker, replayed afterwards with notes on facing the camera, nodding, gestures and posture.

## The one rule

Video, frames and landmarks never leave the tab. Nothing in this folder imports the API client. Sending anything means derived numbers through a bounded route, and the invariant in `docs/architecture.md` changes first.

## Gotchas

- `analysis/networkGuard.ts` makes the worker same-origin only; MediaPipe posts telemetry to Google otherwise. After a `@mediapipe/tasks-vision` upgrade, check that telemetry still goes only through `fetch` and that `vision_wasm_module_internal.*` still exists (the `mediapipeWasm` plugin in `vite.config.ts` serves it).
- Inference runs on CPU so the 3D judge keeps the GPU. One frame is in flight at a time; the pose model drops when inference averages over 220 ms.
- Every number is a webcam heuristic, tuned in `COACH_THRESHOLDS`. The copy says "facing the camera", not "eye contact", and never presents a grade.
