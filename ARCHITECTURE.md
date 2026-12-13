# EditGo — Architecture Blueprint & Phase 0 PoC Plan

**Product Name:** EditGo (`editgo.app`)  
**Document Version:** 1.2  
**Related Spec:** [PRD.md](./PRD.md) (v3.1 — iOS, Android & PC Web)  
**Purpose:** Code-free technical blueprint defining the monorepo layout, C++/WASM shared core boundaries, zero-copy GPU optimization standards, canonical Timeline JSON schema, and Phase 0 validation gates before production implementation begins.

---

## 1. Unified Monorepo Structure

```text
editgo/
├── engine/                     # Shared C++20 Core Engine (Single Source of Truth)
│   ├── core/                   # Timeline Graph, Track, Clip, Keyframe, Bezier Math, Clock
│   ├── serialization/          # Canonical JSON <-> C++ AST, .editgo bundle manifest, migrations
│   ├── dsl/                    # AI Copilot Command DSL parser, validator & Undo/Redo transactions
│   ├── text/                   # HarfBuzz + FreeType GPU text shaper & font fallback
│   ├── bindings/
│   │   ├── jsi/                # React Native JSI C++ HostObjects (iOS + Android)
│   │   ├── jni/                # Android NDK bridge to Media3 / OpenGL ES / Vulkan
│   │   ├── objc/               # iOS Objective-C++ bridge to AVFoundation / Metal
│   │   └── wasm/               # Emscripten WASM + SIMD + Pthreads bridge for PC Web
│   └── tests/                  # GoogleTest suite (keyframe math, PTS sync, DSL, serialization)
│
├── packages/                   # Shared TypeScript Logic (Mobile + PC Web)
│   ├── state/                  # Store selectors, optimistic UI state, Copilot diff previews
│   ├── schema/                 # TypeScript types & Zod validators mirroring C++ Timeline JSON
│   ├── i18n/                   # Localization dictionaries & formatting helpers
│   └── ai-client/              # Audio-only Opus uploader, SHA-256 hash cache, job polling
│
├── apps/
│   ├── mobile/                 # React Native (New Architecture) — iOS & Android
│   │   ├── src/                # Skia Timeline, Reanimated worklets, Editor UI
│   │   ├── android/            # Jetpack Media3 + OpenGL ES/Vulkan Shader Graph + Decoder Pool
│   │   └── ios/                # AVFoundation + Metal Shader Graph
│   │
│   └── web/                    # PC Web Desktop Studio (React + TypeScript + Vite)
│       ├── src/                # 4-Pane NLE UI, CanvasKit/WebGPU Timeline, Keyboard Shortcuts
│       ├── workers/            # WebCodecs decode/encode, OPFS proxy cache, WASM engine host
│       └── audio-worklets/     # Sample-accurate multi-track Web Audio mixing & ducking
│
└── services/                   # Cloud AI & Sync Backend (Phase 3+)
    ├── api/                    # Auth, Project Sync, Credits, Presets, .editgo metadata
    └── gpu-workers/            # Whisper (BN/EN), Demucs, AI Copilot LLM, Cloud Render Fallback
```

---

## 2. Cross-Platform Rendering & Sync Pipeline

All three platforms share identical timeline math from `engine/core` while delegating pixels and audio to native hardware APIs:

| Subsystem | Android (`apps/mobile/android`) | iOS (`apps/mobile/ios`) | PC Web (`apps/web`) |
| :--- | :--- | :--- | :--- |
| **UI & Timeline Canvas** | React Native New Arch + Skia | React Native New Arch + Skia | React + CanvasKit / WebGPU |
| **Core Bridge** | JSI (UI) + JNI (Renderer) | JSI (UI) + Obj-C++ (Renderer) | Emscripten WASM + SIMD (`SharedArrayBuffer`) |
| **Video Decode/Encode** | Media3 `ExoPlayer` / `Transformer` (`MediaCodec`) | `AVFoundation` (`VTDecompressionSession` / `AVAssetWriter`) | `WebCodecs` (`VideoDecoder` / `VideoEncoder`) |
| **GPU Shader Pipeline** | OpenGL ES 3.0 / Vulkan | Metal (`MTLComputePipeline` / Render) | WebGPU (`WGSL`) with WebGL2 fallback |
| **Audio Mixing Engine** | Oboe / AAudio + Media3 AudioProcessor | `AVAudioEngine` | Web Audio API (`AudioWorklet`) |
| **Media & Proxy Cache** | App Private Storage + SQLite (LRU) | App Sandbox + SQLite (LRU) | **OPFS** (Origin Private File System) + IndexedDB |
| **Background Export** | Android Foreground Service | iOS `BGProcessingTask` | Dedicated Web Worker (+ Cloud Fallback) |

### Critical Sync & Resource Rules
1. **Master Audio Clock:** Audio playback drives the master presentation clock (`masterPtsUs`). Video frames snap to `masterPtsUs` using per-clip VFR PTS lookup tables built during media import.
2. **Active Hardware Decoder Pool (Mobile):**
   * Maximum concurrent hardware decoders capped per SoC capability (default `3` on Android, `4` on iOS).
   * Only clips within `[playhead - 1.5s, playhead + 3.0s]` hold active decoders; idle clips release decoders immediately.
   * When `> 3` video/PIP tracks overlap simultaneously at the same timestamp, a background pre-flatten cache renders the lower layers into a temporary intermediate segment.
3. **PC Web Tab Isolation, Fallback & Memory Guard:**
   * Host web app with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` so `SharedArrayBuffer` and WASM Pthreads work at native speed.
   * Decoded GPU frame ring buffers stay strictly capped (e.g., max 12–18 decoded frames per active stream) to hold browser tab memory `< 2.0 GB`.
   * **Browser Feature Detection & Graceful Fallback:** At startup, probe `WebGPU`, `WebCodecs`, `SharedArrayBuffer`, and `OPFS`, and request `navigator.storage.persist()` to prevent silent browser cache eviction. If `WebGPU` is unavailable, fall back to `WebGL2`; if `WebCodecs` is unavailable, display a lightweight compatibility notice and route decode/export via `FFmpeg.wasm` (short clips) or Cloud Render Assist. Export loops run strictly inside Web Workers without `requestAnimationFrame` so background tabs never throttle exports.
4. **Cross-Device SHA-256 Relinking, Permissions & Sync Conflicts:**
   * **SHA-256 Relinking:** Because Mobile ↔ PC Web handoff syncs lightweight `720p` proxies by default, `engine/serialization` matches re-imported original `4K` files by `assets[id].sha256` (plus duration/codec fingerprint) so users can upgrade from proxy to original before `4K` export without losing any cuts or keyframes.
   * **Offline Sync Conflict Guard:** Timeline JSON carries a monotonic `revision` counter; concurrent offline edits on Mobile + PC Web trigger a safe **"Keep Both / Choose Version"** resolution instead of silent overwrite.
   * **PC Web File Handle Re-Permission:** External files referenced via `FileSystemFileHandle` (outside OPFS) retain handle metadata in IndexedDB and prompt a one-click `requestPermission()` restore flow when reopening a draft after browser restart.
5. **`.editgo` Bundle & Preset Sanitization:** `engine/serialization` strictly rejects path-traversal URIs (`../`, absolute OS paths) and clamps malformed numeric parameters when importing external `.editgo` archives or shared presets.

---

## 3. High-Performance & Zero-Copy Optimization Standards

To guarantee consistent `60fps` (and `120fps` ProMotion/LTPO UI) responsiveness without frame drops, thermal throttling, or GC stutters, the engine enforces the following non-negotiable optimization rules:

### 3.1 Zero-Copy GPU Video Pipeline (No CPU Frame Readback)
Decoded video frames must **never** be copied back to CPU memory (`glReadPixels` / `getImageData`) during preview or hardware export:
* **Android:** `MediaCodec` outputs directly to `SurfaceTexture` / `AHardwareBuffer`, sampled as an external OES/Vulkan image (`VK_ANDROID_external_memory_android_hardware_buffer`).
* **iOS:** `CVPixelBuffer` (`IOSurface`-backed) binds zero-copy to `MTLTexture` via `CVMetalTextureCacheCreateTextureFromImage`.
* **PC Web:** `WebCodecs` `VideoFrame` binds zero-copy via WebGPU `device.importExternalTexture()` and is explicitly released (`frame.close()`) immediately after the render pass finishes.

### 3.2 Zero-Allocation Hot Paths & Object Pooling
* **Render & Audio Callbacks:** The per-frame `renderFrame(ptsUs)` loop and real-time audio mixing callback (`AAudio` / `AVAudioEngine` / `AudioWorklet`) must perform **zero dynamic heap allocations (`new`/`malloc`)** and trigger **zero JS garbage collection**.
* **Resource Pools:** All FBOs, intermediate render targets, command buffers, and C++ timeline evaluation scratch buffers are pre-allocated in fixed-capacity arena/ring pools.

### 3.3 Merged Uber-Shader / Single-Pass Compositing
* Instead of executing separate GPU render passes for Transform, Crop, Opacity, Shape Mask, Primary Color, HSL, and 3D `.cube` LUTs, adjacent effects compile into a **merged single-pass fragment/compute shader** per layer—cutting mobile GPU memory bandwidth and battery drain by 60–70%.

### 3.4 Scrub-First Priority Scheduler & Intra-Friendly Proxies
* **Smart Proxy Encoding Profile:** Background `720p` proxies use a **short-GOP, zero-B-frame** H.264 profile (`GOP = 15–30`, `bf = 0`) so random scrubbing and reverse playback achieve `< 16ms` seek latency without decoder lookahead stalls.
* **Two-Stage Scrubbing:** During rapid finger/mouse scrubbing, the decoder prioritizes **I-frames / nearest keyframe** at half preview resolution; once the playhead settles (`~80ms`), the scheduler refines the exact frame-accurate high-res composite.
* **Pre-Computed Mipmapped Assets:** Timeline thumbnails are GPU-downscaled into packed texture atlases, and audio waveforms use pre-computed **multi-resolution min/max peak pyramids** so zooming the timeline renders in `O(1)` time.

### 3.5 SIMD, Data-Oriented Layout & Binary Footprint
* **CPU Vectorization:** `engine/core` uses **Structure-of-Arrays (SoA)** memory layouts for clips/keyframes and SIMD intrinsics (**ARM NEON** on iOS/Android, **WASM SIMD128** on PC Web) for audio DSP (gain, auto-ducking, resampling) and matrix/Bezier evaluation.
* **Lean Binaries & Fast Startup:** Compiled with `-O3 -flto` + symbol stripping; initial compressed PC Web WASM core capped under `< 3.0 MB`; optional AI models, LUTs, and fonts stream lazily from CDN.

### 3.6 Adaptive Device Capability Tiering & Silent Self-Healing
On first launch (cached in `< 10ms` thereafter), a lightweight hardware profiler classifies the user's device into one of four runtime tiers so weak devices never lag and strong devices never hit unnecessary limits:

| Tier | Example Hardware | Preview / Proxy Res | Max Active Decoders | AI & Effects Strategy |
| :--- | :--- | :--- | :--- | :--- |
| **`LOW`** | 3–4GB RAM Android / Old Laptop | `540p` / `540p` | `2` (+ early flatten) | Core single-pass LUTs; heavy AI offloaded to Cloud |
| **`MID`** | 6GB RAM Android / iPhone 11–12 / 8GB Laptop | `720p` / `720p` | `3` | `60fps` scrub, edge cutout/VAD, `1080p60`/`4K30` export |
| **`HIGH`** | 8GB+ Android / iPhone 13–15 / Modern Laptop | `1080p` / `720p` (4K only) | `4` | Full edge AI + `4K60` hardware export |
| **`ULTRA`** | Flagship SoC / M-Series / Dedicated GPU PC | Native / Skip proxy if fast | `4–6` | Direct 4K scrubbing, real-time scopes & heavy shaders |

* **Dynamic Frame-Budget Self-Healing:** If frame render time exceeds `16.6ms` for `> 15` consecutive frames—or an OS thermal warning triggers—the renderer silently drops internal preview resolution one step (`1080p → 720p → 540p`) without interrupting playback or showing lag.

### 3.7 Zero-Loading Instant UX & Playhead-First Progressive Pipeline
* **No Blocking Load Screens:** Opening or creating a project renders the timeline UI immediately (`< 300ms`) with optimistic memory state; zero blocking "Generating Proxy / Loading Media" modals.
* **Playhead-First Prioritization:** Background workers generate thumbnails, waveform pyramids, and proxy segments **outward from the current playhead (`±15s` first)**—if the user jumps to `02:30`, the scheduler immediately cancels distant work and prioritizes `02:30`.
* **Predictive Idle Pre-Warming:** While the user is on Home/Media Picker, an idle background task pre-warms the C++ core / WASM worker and GPU shader pipeline, and bundles essential LUTs/transitions/core fonts locally so first-tap editing feels instantaneous.
* **Optimistic UI + Async Persistence:** Every trim, split, and slider adjustment updates the GPU preview in `< 8ms`; SQLite/OPFS disk writes and undo snapshots flush asynchronously off the UI thread.

### 3.8 Gesture Coalescing & Canonical Audio Resampling
* **Undo/Redo Gesture Coalescing:** Continuous UI drags (exposure slider, pinch-transform, trim handle) wrap in `beginGesture()` / `commitGesture()` so 60fps intermediate preview updates commit as **one single Undo/Redo entry** without memory bloat.
* **Canonical `48kHz` Float32 Audio Graph:** All heterogeneous audio inputs (`16kHz` mono mic, `44.1kHz` MP3/AAC, `48kHz` video audio) resample lock-free inside C++ SIMD into `48kHz` stereo float32 buffers, with WSOLA pitch preservation for speed-ramped clips.
* **Font Fallback Chain (`engine/text`):** HarfBuzz shaping resolves glyph clusters across a fallback stack (`Primary Font → System Fallback → Color Emoji`) so mixed-script or emoji text never renders missing-glyph boxes (`□`).
* **Container Orientation, YUV Range & Reverse GOP Cache:** Media probe reads display-matrix rotation (`90°/180°/270°`), pixel aspect ratio (SAR/DAR), YUV color range (`Limited 16–235` vs `Full 0–255`), and matrix coefficients (`BT.601/BT.709/BT.2020`) once at import so shaders render exact black levels without washed-out shadows or crushed highlights; reverse playback routes through short-GOP proxies or a bounded reverse-GOP frame cache to avoid Long-GOP decoder stalls.
* **Master Bus Audio Limiter & Interruption Guard:** Audio output passes through a `-1.0 dBTP` True-Peak Limiter in C++ SIMD, with `AVAudioSession` / Android `AudioFocus` lifecycle hooks pausing/resuming cleanly on phone calls or Bluetooth route changes.

---

## 4. Canonical Timeline JSON Schema (v1 Draft)

Every project saved locally, synced to cloud, or exported in `.editgo` bundles uses this deterministic schema evaluated identically by C++ on iOS, Android, and PC Web:

```json
{
  "schemaVersion": "1.0.0",
  "projectId": "proj_01J...",
  "revision": 1,
  "title": "Travel Vlog Reel",
  "canvas": {
    "width": 1080,
    "height": 1920,
    "fps": 60,
    "colorSpace": "rec709",
    "background": { "type": "blur", "intensity": 0.6 }
  },
  "assets": {
    "asset_01": {
      "type": "video",
      "sourceUri": "media/clip_01.mp4",
      "proxyUri": "proxies/clip_01_720p.mp4",
      "sha256": "...",
      "durationUs": 15400000,
      "width": 3840,
      "height": 2160,
      "rotationDeg": 90,
      "isVfr": true,
      "colorTransfer": "hlg"
    }
  },
  "tracks": [
    {
      "id": "trk_main",
      "kind": "video",
      "isMagnetic": true,
      "clips": [
        {
          "id": "clip_01",
          "assetId": "asset_01",
          "startUs": 0,
          "durationUs": 5000000,
          "sourceInUs": 1000000,
          "sourceOutUs": 6000000,
          "linkedClipId": "clip_a01",
          "effects": [{ "type": "lut", "id": "warm_cinema_01", "intensity": 0.75 }],
          "keyframes": {}
        }
      ],
      "transitions": [
        { "id": "trn_01", "betweenClipIds": ["clip_01", "clip_02"], "type": "whip_pan", "durationUs": 400000 }
      ]
    },
    { "id": "trk_pip1", "kind": "overlay", "isMagnetic": false, "clips": [] },
    { "id": "trk_adj1", "kind": "adjustment", "clips": [] },
    { "id": "trk_txt1", "kind": "text", "clips": [] },
    { "id": "trk_aud1", "kind": "audio", "clips": [] }
  ],
  "compoundDefs": {},
  "presetsApplied": [],
  "reviewMarkers": []
}
```

### Clip & Keyframe Structure
* **Time Units:** All timeline timestamps (`startUs`, `durationUs`, `sourceInUs`, `sourceOutUs`) use **64-bit integer microseconds (`int64_t`)**—never floating-point seconds—eliminating frame rounding drift across 60fps/50fps/24fps/29.97fps projects.
* **Keyframes:** Each animatable property (`posX`, `posY`, `scale`, `rotation`, `opacity`, `volume`) holds sorted `{ timeUs, value, easing: { type, cp1, cp2 } }` keyframes evaluated directly by C++.

---

## 5. AI Copilot Safe Command DSL

Instead of allowing an LLM to edit raw JSON directly, the AI Copilot emits a strict array of typed commands validated by `engine/dsl`:

```json
{
  "transactionId": "tx_9821",
  "summary": "Removed 14 silent pauses, applied Warm Cinema LUT, and generated bold yellow captions.",
  "commands": [
    { "op": "detect_and_trim_silence", "trackId": "trk_main", "thresholdDb": -38, "minSilenceMs": 350 },
    { "op": "add_adjustment_layer", "startUs": 0, "durationUs": "timeline_end", "lutId": "warm_cinema_01", "intensity": 0.75 },
    { "op": "generate_captions", "sourceTrackId": "trk_main", "language": "en", "stylePresetId": "bold_yellow_karaoke" }
  ]
}
```

* Every `commands[]` batch executes inside **one atomic Undo/Redo transaction** so the user can inspect the diff summary and revert everything with a single tap.

---

## 6. Phase 0: Architecture Spike & PoC Checklist (Validation Gate)

Before building full screens, AI features, or billing, **Phase 0** must prove that the core engine hits performance targets on real hardware:

### Scope of Phase 0 PoC (No Full UI)
1. **Shared C++ Core (`engine/core`):** Microsecond timeline evaluator + 1 LUT/Color adjustment parameter + JSON load + unit tests passing on host, Android, iOS, and WASM.
2. **Android PoC:** Load 2× 1080p/4K VFR clips + 1× PIP overlay + 1× AAC music track, scrub via JSI/Skia timeline, render 1 LUT shader in OpenGL ES, export 1080p60 MP4 via Media3.
3. **iOS PoC:** Same timeline JSON loaded on iOS, Metal shader preview + AVFoundation 1080p60 export.
4. **PC Web PoC:** Same timeline JSON + WASM core in Chrome/Edge, local MP4 loaded into OPFS, `WebCodecs` + `WebGPU` preview + 1080p60 MP4 export in a Web Worker.

### Phase 0 Pass/Fail Exit Criteria
* [ ] **60fps Scrubbing:** Timeline scrubbing stays `>= 55–60fps` across **Tier `LOW`/`MID`/`HIGH`** baselines (including 4GB/6GB Android, iPhone 12+, and 8GB laptop Chrome) using adaptive preview scaling.
* [ ] **Zero-Blocking Entry:** Selecting a 4K clip opens the editable timeline in `< 300ms` with playhead-first progressive thumbnails/proxies (no blocking spinner).
* [ ] **Zero-Copy Frame Time:** GPU render pass budget stays `< 8.0ms` per 1080p frame (`< 16.6ms` total frame budget including decode) with **zero** `glReadPixels`/`getImageData` calls on preview.
* [ ] **Short-GOP Seek Latency:** Random scrub seek on `720p` proxy completes in `< 16ms` on Android/iOS/PC Web.
* [ ] **A/V Sync:** Measured audio-video offset `< 15ms` on VFR iPhone/Android test clips after speed/trim edits.
* [ ] **Cross-Platform Parity & Golden Frame CI:** Exported frame at `t = 5.000s` matches visually (SSIM/PSNR threshold for transform + color LUT) across Android, iOS, and PC Web automated golden-frame tests.
* [ ] **Observability Smoke Check:** Frame-time histogram, decoder pool evictions, and device tier classification log cleanly without PII or media payload leakage.
* [ ] **No Decoder Crashes:** Rapid scrubbing across 4+ stacked PIP transitions runs 10 minutes continuously on mid-range Android without `MediaCodec` OOM/crash.
* [ ] **PC Web Heap Cap:** Browser tab memory stays `< 2.0 GB` during a 3-minute 1080p/4K multi-track edit + export, and initial WASM payload `< 3.0 MB` gzipped.
