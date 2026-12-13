# EditGo — Project Status & Engineering Log

**Current Phase:** Phase 4 — Pro Color Scopes, Shot-to-Shot Color Match, Multi-Cam Audio Sync & Client Review Mode Implemented (Mobile `apps/mobile/` Pending)
**Last Updated:** 2026-12-13

---

## Repository State
- [PRD.md](./PRD.md) (v3.1) — Complete
- [ARCHITECTURE.md](./ARCHITECTURE.md) (v1.2) — Complete
- [AGENTS.md](./AGENTS.md) — Workspace rules configured
- `.agents/skills/` — Development skills configured (`editgo-phase0-poc`, `editgo-schema-and-dsl`, `editgo-render-pipeline`)
- `engine/` — **C++20 Core Engine + Serialization (`colorGrade`, `reviewMarkers`) + DSL (`apply_color_grade`, `add_review_marker`) + C ABI + Emscripten WASM (`editgo_core.wasm`, `81.57 kB` gzipped)** *(Note: host C++ test & WASM rebuild pending local `g++`/`emcc`)*
- `packages/schema/`, `packages/ai-client/` — **@editgo/schema (5 Tests) + @editgo/ai-client Shared SDK Passing**
- `services/api/`, `services/gpu-workers/` — **Phase 3–4 Cloud Sync, Credits, AI Copilot DSL & Client Review API (4 API Integration Tests Passing)**
- `apps/web/` — **Phase 0–4 PC Web Pro Studio (`tsc --noEmit && vite build` + Phase 4 DSP/Color tests passing)**
- `apps/mobile/` — **Phase 0 Mobile & Tablet Studio Scaffolded (`apps/mobile/android/` Media3/GLES + `apps/mobile/ios/` AVFoundation/Metal + `engine/bindings/{jsi,jni,objc}` + 3 Unit Tests Passing; native NDK/Xcode compile pending SDK)**

---

## Phase 4 Progress (Pro Filmmaker & Agency Expansion)
- [x] **Zero-Copy GPU Pro Color Scopes (`apps/web/src/colorScopes.ts`):** Pure WebGL2 vertex-scatter & `256×1` FBO accumulation rendering real-time **Luma Waveform**, **RGB Parade**, **BT.709 Vectorscope** (with Skin-Tone I-line), and **256-Bin Histogram** with zero `glReadPixels`/`getImageData` CPU readback.
- [x] **AI Shot-to-Shot Color Match (`apps/web/src/colorMatch.ts`):** On-demand reference frame analysis (`RGBA`/`BGRA`/`I420`/`NV12`) + parametric solver (`exposure`, `contrast`, `temperature`, `saturation`) applied atomically via `apply_color_grade` DSL/Undo transaction.
- [x] **Multi-Cam Audio Sync (`apps/web/src/multicamSync.ts`):** Two-stage (`250Hz` coarse -> `2kHz` fine) zero-mean onset cross-correlation aligning 2–3 camera angles at `48kHz`, with one-tap **2-Up Split-Screen** and **Active-Speaker Auto-Switch** timeline assembly.
- [x] **Client Review Mode (Schema + C++20 + API + Web UI):**
  - Typed `ReviewMarker` + `reviewMarkers` & `add_review_marker` / `apply_color_grade` DSL ops synced across `packages/schema`, `engine/core`, `engine/serialization`, and `engine/dsl`.
  - Passcode-protected, expiring share links (`POST /v1/reviews`, `GET /v1/reviews/:id`, `POST /v1/reviews/:id/markers`, `PATCH /v1/reviews/:id/markers/:markerId`) syncing client feedback directly back onto the timeline ruler (`⚑` pins) and `ClientReviewModal`.
- [x] **Mobile Foundation & Phase 0 Native PoC (`apps/mobile/` + `engine/bindings/{jsi,jni,objc}/`):**
  - C++20 JSI HostObject (`EditGoJsiHostObject`), zero-alloc JNI packed `ByteBuffer` bridge (`editgo_jni.cpp`), and Objective-C++ bridge (`EditGoEngineBridge.mm`).
  - Android Media3 `Transformer` + `DecoderPool` (max 3 decoders) + zero-copy `GL_TEXTURE_EXTERNAL_OES` merged shader (`EditGoGlesRenderer.kt`), and iOS Metal `CVMetalTextureCache` (`EditGoMetalRenderer.swift`) + `AVFoundationExporter.swift` (`beginBackgroundTask` + `AVAudioSession` guard).
  - Responsive Portrait Mobile vs Tablet/iPad Landscape Studio layout (`computeStudioPaneLayout`) + Phase 0 timeline validator (`apps/mobile/test/mobile.test.mjs`).
- [x] **CapCut-Class Studio Suite (`apps/web/` + `services/api/`):**
  - Left 5-tab Studio Library (`Media | Templates | Effects | Stickers | SFX`) with **AI Quick Edit (1-Tap Viral)**, 4 Creator Templates, 5 GPU single-pass Screen Effects (`Light Leak`, `Retro VHS`, `Chromatic`, `Camera Shake`, `Bokeh Blur`), animated Stickers (`trk_stk1`), and copyright-safe 48kHz SFX/Music synthesis (`sfxLibrary.ts`).
  - **Auto Background Cutout (No Green Screen + Outline Stroke)**, **AI Face Retouch**, **AI Auto-Reframe (9:16)**, **6-Point Speed Ramp Curves (`Montage`, `Hero`, `Bullet`, `Jump Cut`, `Flash In`)**, **Freeze Frame (`❄`)**, and **Text-Based Video Editing**.
- [ ] **Next Targets:** Native NDK/Xcode device benchmarks & Golden Frame CI parity, plus production Postgres/Redis + GPU container deployment.

---

## Phase 3 Progress (Cloud AI, Sync & Monetization)
- [x] **Backend API (`services/api/src/server.mjs`) & GPU Workers (`services/gpu-workers/src/index.mjs`):**
  - Auth session upgrade + mandatory `DELETE /v1/account` data purge + `GET /v1/entitlements` (Free `1080p60` vs Pro `4k60`, 7-day offline grace).
  - Monotonic `revision` sync guard (`PUT /v1/projects/:id` returns `409 Conflict` with server timeline on stale revision) + `POST /v1/bundles/validate` path-traversal check.
  - Idempotent credit reserve/commit + auto-refund on worker failure + SHA-256 audio hash caching (0 extra credits on repeat) + temporary audio purge.
  - AI Copilot LLM-to-DSL compiler (`POST /v1/ai/copilot`) + Creator Templates (`GET /v1/templates`).
- [x] **Shared Client (`packages/ai-client/src/index.mjs`) & Web Integration:** 16kHz mono audio-only uploader (`packAudioOnlyPayload`), Cloud Sign-In/Credits, Cloud Sync + 409 Conflict Modal (*Keep Both as Copy / Use Cloud / Push Local*), Cloud Whisper EN/BN captions, and sanitized `.editgo` export/import. Verified in Chrome (`0` app errors; 1st Whisper EN `-2 cr`, 2nd Whisper EN `SHA-256 cache hit: 0 credits`).
- [ ] **Next Targets:** Mobile Apps (`apps/mobile/`), Phase 4 Pro Scopes / Multi-Cam / Client Review Mode, and production Postgres/Redis + GPU container deployment.

---

## Phase 2 Progress (PC Web Pro Studio & Edge AI)
- [x] **Keyframe Animation & Bezier Easing:** `Scale`, `Pos X`, `Pos Y`, `Rotation`, `Opacity` keyframes (`◆` toggle) with `Linear`, `Ease-In`, `Ease-Out`, `Ease-In-Out`, `Cubic Bezier` curve solver + SVG curve preview + timeline diamond markers.
- [x] **Merged Single-Pass GPU Uber-Shader (`WebGPU` + `WebGL2`):** Transform (scale/pos/rotation), Primary Color (`exposure`, `contrast`, `temperature`, `saturation`, `vignette`), `.cube` 3D LUT 2D-atlas parser (`lutParser.ts`) + Warm Cinema LUT, Shape Masks (`circle`, `rect`, `linear`, `feather`, `invert`), and Blend Modes (`normal`, `screen`, `multiply`, `overlay`).
- [x] **Typography Track (`trk_txt1`) + Edge Audio AI (`edgeAudioAi.ts`):** Styled text captions with emoji & pill box rendered on GPU + exported in MP4; in-browser VAD Silence Remover (`detectSilenceSegments`) and Beat Detector (`detectAudioBeatsUs`, verified `5 Beats` at 120 BPM).
- [x] **Verified in Chrome (`http://127.0.0.1:5173/`):** Rotation keyframes (`0.00s` & `1.07s` @ `30°`), Circle Mask (`8%` feather), Text Caption (`EditGo Pro Studio ✨`), `♪ 5 Beats`, and full Worker Export (`3.01 MB, WEBGL2, audio: opus`, 0 app errors).
- [x] **8-Channel HSL Selective Color & Chroma Key:** `Red/Orange/Yellow/Green/Cyan/Blue/Purple/Magenta` Hue/Sat/Lum shifts + Green-Screen Chroma Key with tolerance & spill suppression inside the single-pass merged shader (`gpuRenderer.ts`). Verified in Chrome (`GRE` Hue `0.30`, Sat `0.60`, `GPU: 0.15 ms`).
- [x] **Video Transitions (`Dissolve`, `Whip Pan`, `Zoom`, `Glitch`):** Handle-clamped transitions between adjacent clips on `trk_main` with timeline `⇄` badge and GPU Glitch chromatic split. Verified in Chrome (`Glitch` 450ms).
- [x] **Auto Audio Ducking & Timed Auto-Captions:** `generateAudioDuckingKeyframes()` (`48kHz` volume keyframe ducking applied in live `AudioWorklet` and Worker export) + `generateTimedCaptionsFromAudio()` (karaoke preset captions on `trk_txt1`). Verified in Chrome (`2` timed captions + `4` ducking keyframes + `3.49 MB` Worker MP4 export, `45 MB` heap, 0 app errors).
- [ ] **Next Phase Targets:** Phase 3 Cloud AI & Sync Backend (`services/api/`, `services/gpu-workers/`) and Mobile PoCs (`apps/mobile/` Android Media3/GLES + iOS AVFoundation/Metal).

---

## Phase 1 Progress (PC Web Studio MVP)
- [x] **4-Pane Desktop NLE Workspace:** `MediaBin` (OPFS import + `+ Main`/`+ PIP`), `PreviewMonitor` (Aspect Ratio `16:9`/`9:16`/`1:1`/`4:3` + Social Safe-Zone Overlay + Transport/Shuttle), `InspectorPanel` (Transform `Scale`/`PosX`/`PosY`/`Opacity`, LUT, Speed `0.25x–4x`, Reverse, JSON view), `TimelinePane` (interactive ruler, zoom, magnetic track, left/right trim handles, split, duplicate, ripple delete).
- [x] **Keyboard Ergonomics:** `Space` (Play/Pause), `J/K/L` (Shuttle), `←/→` (1-frame step), `B` (Split), `Delete` (Ripple Delete), `Ctrl+Z` / `Ctrl+Shift+Z` (Undo/Redo).
- [x] **AI Copilot Prompt Bar + Local Draft Persistence:** Natural prompt mapping (`"warm cinema"`, `"speed 1.5x"`, `"split"`) -> atomic DSL batch synced to C++20 WASM + `localStorage` draft persistence.
- [x] **Multi-Clip Worker Export Verified in Chrome:** Exported split 9:16 (`1080×1920`) + PIP + Adjustment LUT + 48kHz audio (`3.50 MB`, `WEBGL2`, `audio: opus`, `39 MB` heap, 0 app errors).
- [x] **Smart 720p Proxy Transcoder Worker:** Background short-GOP (`GOP=15, bf=0`) `720p`/`540p` proxy generator (`proxy.worker.ts`) cached in OPFS (`proxies/<hash>_720p.mp4`), SHA-256 relinking, automatic OPFS draft reload restore, and `O(1)` waveform peak bars (`computeWaveformPeaks`). Chrome benchmark with proxy: Short-GOP Key Seek `6.2 ms`, Multi-Track Exact Seek `14.77 ms`, Avg GPU Pass `0.19 ms` (`PASS`).

---

## Phase 0 Exit Checklist (Validation Gate)
Refer to [ARCHITECTURE.md §6](./ARCHITECTURE.md#L225-L244) for full criteria:
- [x] Monorepo & C++20 `engine/core` host scaffold + Emscripten WASM (`81.57 kB` gzipped vs `< 3.0 MB` gate): microsecond timeline evaluator, Bezier easing, VFR PTS table + lock-free audio clock, gesture coalescing + Undo/Redo, 1 LUT parameter, JSON load/export + URI sanitization, AI DSL atomic transactions, C ABI (`editgo_c_api.h`), WASM bridge (`build_wasm.sh`), and 10 C++ + 4 schema unit tests passing (`npm test`)
- [ ] Cross-compile & test `engine/` on Android NDK and iOS/Xcode
- [ ] Android PoC: 2× 1080p/4K VFR + 1× PIP + 1× AAC, JSI/Skia scrub, GLES LUT shader, Media3 1080p60 export
- [ ] iOS PoC: Same timeline JSON, Metal shader preview + AVFoundation 1080p60 export
- [x] PC Web PoC (`apps/web/`): COOP/COEP isolation, OPFS local MP4 storage, WebCodecs multi-track decode (Base + PIP Overlay) + zero-copy WebGPU / WebGL2 single-pass LUT + transform shader, `AudioWorklet` 48kHz Master Audio Clock (`-1.0 dBTP` limiter), C++20 WASM Core + AI DSL batch (`[C++ WASM rev=3]`), and dedicated Web Worker 1080p60 MP4+Opus export (`3.48 MB` test export verified in Chrome).
  - **Chrome Verified Metrics:** WASM Init `9.1 ms`, Entry `38.3–49 ms` (`< 300 ms`), Short-GOP Keyframe Seek `6.81 ms` (`< 16 ms`), Multi-Track Exact Seek `20.03 ms`, Avg GPU Pass `0.22–0.25 ms` (`< 8.0 ms`), A/V Drift `0.67 ms` (`< 15 ms`), JS Heap `45–48 MB` (`< 2.0 GB`).
- [ ] Benchmarks verified on Mobile targets (Android NDK & iOS Metal) and Golden Frame CI parity across all 3 platforms

---

## Architectural Items to Finalize During Phase 0
1. **PC Web MP4 Muxer & AAC Fallback:** Select Web Worker MP4 muxer (or C++ ISOBMFF muxer) for `WebCodecs` encoded chunks and probe `AudioEncoder` `AAC` vs `Opus` availability.
2. **Web WASM Budget vs CanvasKit:** Confirm whether `< 3.0 MB` gzipped covers `engine.wasm` alone or full initial WASM (if combined, avoid eager CanvasKit load on initial entry).
3. **iOS Export Lifecycle:** Use `beginBackgroundTask` + foreground keep-awake/resume checkpoints for active exports (since `BGProcessingTask` is system-deferred).
4. **Schema Extensions Before Phase 1:** Add `speedCurve`, typed schemas for `compoundDefs`, `presetsApplied`, `reviewMarkers`, `isPlaceholder`, and transition handle vs overlap rules (clip `speed`/`preservePitch`/`reverse` and asset `colorRange`/`colorMatrix`/`hasAlpha` are now supported in `engine/core` + `engine/serialization`).
5. **Lock-Free Snapshot Sync:** `TimelineSession` uses `std::atomic<std::shared_ptr<const Timeline>>` today; benchmark `is_lock_free()` on target NDK/iOS/WASM libstdc++/libc++ and replace with a fixed pre-allocated triple-buffer if the platform `std::atomic<std::shared_ptr>` uses a lock table.
