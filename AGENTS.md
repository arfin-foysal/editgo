# EditGo — Workspace Agent Guide

**Product:** EditGo (`editgo.app`) — AI-first cross-platform pro video editor (iOS, Android, PC Web).
**Source Docs:**
- [PRD.md](./PRD.md) (v3.1 — product requirements, modules, UX flows, roadmap)
- [ARCHITECTURE.md](./ARCHITECTURE.md) (v1.2 — monorepo layout, zero-copy pipelines, schema, Phase 0 PoC)
- [STATUS.md](./STATUS.md) (live build status, current phase, active checklist & open technical decisions)

---

## 1. How to Start Every Development Session
1. Read [STATUS.md](./STATUS.md) first to see the current phase, completed milestones, and active blockers.
2. Check the relevant section of [ARCHITECTURE.md](./ARCHITECTURE.md) and [PRD.md](./PRD.md) before designing or editing a module.
3. Activate the matching project skill in `.agents/skills/` when working on Phase 0 PoC, Timeline Schema/DSL changes, or GPU Render/Export pipelines.
4. After completing a milestone or architectural decision, update [STATUS.md](./STATUS.md) so the next session stays in sync.

---

## 2. Target Monorepo Layout
- `engine/` — Shared **C++20 core** (single source of truth):
  - `core/` (Timeline Graph, Track, Clip, Keyframe, Bezier math, VFR/PTS clock)
  - `serialization/` (Canonical JSON <-> C++ AST, `.editgo` manifest, URI sanitization)
  - `dsl/` (AI Copilot Command DSL parser, validator, atomic Undo/Redo transactions)
  - `text/` (HarfBuzz + FreeType GPU text shaping & font fallback)
  - `bindings/` (`jsi/`, `jni/`, `objc/`, `wasm/`)
  - `tests/` (GoogleTest suite)
- `packages/` — Shared TypeScript (`state/`, `schema/` Zod parity, `i18n/`, `ai-client/`)
- `apps/mobile/` — React Native New Architecture + Skia + Reanimated (`android/` Media3 + GLES/Vulkan, `ios/` AVFoundation + Metal)
- `apps/web/` — PC Web Studio (React + TypeScript + Vite + WebGPU/CanvasKit + WebCodecs Workers + OPFS + AudioWorklet)
- `services/` — Cloud AI & Sync (`api/`, `gpu-workers/`) — Phase 3+

---

## 3. Non-Negotiable Engineering Invariants
1. **Integer Microsecond Time:** All timeline timestamps (`startUs`, `durationUs`, `sourceInUs`, `sourceOutUs`) must use 64-bit integer microseconds (`int64_t`), never floating-point seconds.
2. **Zero-Copy GPU Video:** Never read decoded preview/export frames back to CPU (`glReadPixels` / `getImageData`). Use `AHardwareBuffer`/`SurfaceTexture` (Android), `IOSurface`/`CVMetalTextureCache` (iOS), and `WebGPU` `importExternalTexture` + immediate `frame.close()` (Web).
3. **Zero-Allocation Hot Paths:** `renderFrame(ptsUs)` and real-time audio callbacks (`AAudio`, `AVAudioEngine`, `AudioWorklet`) must perform zero heap allocations, zero blocking mutex locks, and zero JS GC. Swap timeline evaluation state via immutable snapshots.
4. **Merged Single-Pass Shaders:** Combine Transform, Crop, Opacity, Mask, Color, HSL, and 3D LUTs into a merged shader/pipeline per layer (avoid dynamic per-frame shader compilation hitches).
5. **Audio Is Master Clock:** `masterPtsUs` drives video frame snapping via per-clip VFR PTS tables. All audio mixes in canonical `48kHz` float32 stereo with `-1.0 dBTP` True-Peak Limiting.
6. **Instant Scrubbing & Progressive UX:** Short-GOP zero-B-frame `720p` proxies (`GOP=15–30`, `bf=0`), two-stage scrub (keyframe first, exact refine at ~80ms settle), playhead-first background generation (`±15s` outward), `< 300ms` project open.
7. **Gesture & AI Safety:** Wrap continuous UI drags in `beginGesture()`/`commitGesture()`. LLMs never mutate raw timeline JSON—only validated `engine/dsl` command batches executed as one atomic Undo/Redo transaction.
8. **Web Isolation & Memory Cap:** Serve PC Web with `COOP: same-origin` and `COEP: require-corp` (with `CORP: cross-origin` on CDN assets), run WebCodecs export in Web Workers (no `requestAnimationFrame`), and keep tab heap `< 2.0 GB` and initial WASM `< 3.0 MB` gzipped.
9. **Security & Sync Integrity:** Enforce monotonic `revision` conflict guards on sync, `sha256` relinking for proxy-to-4K upgrades, and path-traversal/numeric clamping on `.editgo` imports.

---

## 4. Phased Delivery Rule
Respect the phase gates in [PRD.md](./PRD.md#L221-L232) and [ARCHITECTURE.md](./ARCHITECTURE.md#L225-L244):
- **Do not** build full UI screens, cloud billing, or Phase 2–4 AI features before **Phase 0** performance gates pass on real hardware.
- Keep `engine/serialization` and `packages/schema` strictly synchronized whenever modifying Timeline JSON or DSL commands.
