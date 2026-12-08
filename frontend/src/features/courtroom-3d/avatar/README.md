# Judge avatar

The live hearing's main stage. `JudgeAvatar` takes signals (`speaking`, `counselSpeaking`, `deliberating`, `responsiveness`, `degraded`), never hearing internals; `JudgeStagePanel` in `features/hearing/HearingView.tsx` does the translation. Everything outside `hooks/` and `components/` is pure and unit tested, because jsdom has no GPU.

## Asset contract

`judgeFaces.test.ts` checks every shipped face against this:

1. One glTF binary (`.glb`), under ~15 MB and ~80k triangles.
2. Morph targets named for the 52 ARKit shapes (`jawOpen`, `eyeBlinkLeft`, ...). `normalizeBlendshapeName` also binds `Head.jawOpen`, `JawOpen` and `jaw_open`.
3. Faces +Z, head centred on the origin, about 1.8 units tall.

Serve models from `frontend/public/models/` by path. A GLB imported through Vite lands inside a JS chunk. The shipped faces are built by `tools/avatars/`.

## Lip sync

- **Visemes**, for Azure voices: each spoken frame carries `visemes` as `[[offset_ms, id], ...]` (`compact_viseme_track` in `services/speech.py`). `mouthForFrame` reads the viseme at the clip's `currentTime` plus `VISEME_LEAD_MS`.
- **Loudness**, for every clip without a track: an RMS envelope drives the jaw only, so it opens on "m" and "f".

## Expression

`EXPRESSION_POSES` maps judicial registers to low blendshape weights; weights near 1.0 read as uncanny. `skeptical` is asymmetric because matched raised brows read as surprise. A new register is a new pose and nothing else.
