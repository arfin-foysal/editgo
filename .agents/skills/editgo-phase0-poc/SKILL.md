---
name: editgo-phase0-poc
description: >-
  Use when scaffolding the EditGo monorepo, implementing the Phase 0 C++20 core engine
  spike, or building and benchmarking the Android, iOS, and PC Web PoC pipelines.
---

# EditGo Phase 0 PoC Workflow

Use this skill when setting up or executing **Phase 0** (Architecture Spike & Validation Gate) defined in [ARCHITECTURE.md §6](../../ARCHITECTURE.md#L225-L244).

## Scope Guardrails
- **No full UI, auth, billing, or cloud AI** in Phase 0. Build minimal test harnesses only.
- All three targets (Android, iOS, PC Web) must load the **exact same Timeline JSON** and evaluate time via `engine/core`.

## Step-by-Step Execution Order

### 1. Scaffold Monorepo & C++20 Core (`engine/`)
- Create `engine/core/`, `engine/serialization/`, `engine/bindings/{jsi,jni,objc,wasm}/`, and `engine/tests/`.
- Implement 64-bit `int64_t` microsecond timeline evaluation, VFR PTS lookup table binary search, and 1 LUT/color adjustment parameter.
- Implement lock-free/immutable timeline snapshot handoff so `renderFrame(ptsUs)` never locks against UI/JSI edits.
- Add GoogleTest unit tests in `engine/tests/` verifying microsecond math, Bezier easing, and deterministic JSON load across host, NDK, iOS, and Emscripten WASM.

### 2. Android PoC (`apps/mobile/android`)
- Wire JSI (UI scrub control) + JNI (`Media3` `ExoPlayer`/`Transformer`, `OpenGL ES 3.0` / `Vulkan`).
- Enforce zero-copy `MediaCodec` -> `SurfaceTexture` / `AHardwareBuffer` sampling.
- Test 2× 1080p/4K VFR clips + 1× PIP overlay + 1× AAC music track with 1 LUT shader and 1080p60 MP4 export.
- Run 10-minute continuous rapid-scrub stress test across 4+ stacked PIP transitions to verify active decoder pool limits (max 3) prevent `MediaCodec` OOM/crash.

### 3. iOS PoC (`apps/mobile/ios`)
- Wire JSI + Objective-C++ (`AVFoundation`, `VTDecompressionSession`, `Metal`, `AVAssetWriter`).
- Enforce zero-copy `CVPixelBuffer` (`IOSurface`) -> `CVMetalTextureCacheCreateTextureFromImage` -> `MTLTexture`.
- Verify 1080p60 export parity against the same Timeline JSON.

### 4. PC Web PoC (`apps/web`)
- Configure `COOP: same-origin` and `COEP: require-corp` headers so `SharedArrayBuffer` + WASM SIMD + Pthreads work.
- Load local MP4 into OPFS, decode via `WebCodecs` `VideoDecoder` in a Web Worker, bind zero-copy via WebGPU `device.importExternalTexture()` (calling `frame.close()` immediately after render pass).
- Pair `WebCodecs` `VideoEncoder`/`AudioEncoder` with an MP4 muxer inside the Worker (no `requestAnimationFrame` in export loop).
- Verify gzipped WASM payload `< 3.0 MB` and peak tab memory `< 2.0 GB`.

### 5. Verification & Golden Frame CI
Check all Phase 0 Exit Criteria in [STATUS.md](../../STATUS.md) and split Golden Frame CI checks into:
1. **Rendered Framebuffer Parity** (before encode) at `t = 5.000s` across Android, iOS, and Web.
2. **Exported MP4 Parity** at `t = 5.000s` with explicit SSIM/PSNR tolerances.
Record benchmark results in [STATUS.md](../../STATUS.md) before moving to Phase 1.
