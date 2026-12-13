---
name: editgo-render-pipeline
description: >-
  Use when implementing or debugging video decoding, GPU compositing shaders, A/V sync,
  decoder pooling, proxy generation, or hardware export on Android, iOS, or PC Web.
---

# EditGo Cross-Platform Render, Audio & Export Pipeline

Use this skill when working in `apps/mobile/android`, `apps/mobile/ios`, `apps/web/workers`, `apps/web/audio-worklets`, or `engine/core` sync/DSP paths.

## 1. Zero-Copy GPU & Resource Rules
- **Android:** `MediaCodec` -> `SurfaceTexture` / `AHardwareBuffer` -> external OES / Vulkan image (`VK_ANDROID_external_memory_android_hardware_buffer`).
- **iOS:** `CVPixelBuffer` (`IOSurface`) -> `CVMetalTextureCacheCreateTextureFromImage` -> `MTLTexture`.
- **PC Web:** `WebCodecs` `VideoFrame` -> WebGPU `device.importExternalTexture()` -> call `frame.close()` immediately after render pass completes. Cap decoded frame ring buffers (12–18 frames/stream) to hold memory `< 2.0 GB`.
- **Forbidden:** `glReadPixels`, `getImageData`, or per-frame heap allocations (`new`/`malloc`) inside render or audio callbacks.

## 2. Decoder Pool & Device Tiering
- **Mobile Decoder Cap:** Default max `3` concurrent hardware decoders on Android, `4` on iOS; only clips inside `[playhead - 1.5s, playhead + 3.0s]` retain active decoders.
- **Dense Track Pre-Flatten:** When `> 3` video/PIP tracks overlap at the same timestamp, pre-flatten lower layers into a temporary intermediate segment.
- **Tiering (`LOW` / `MID` / `HIGH` / `ULTRA`):** Respect device capability tiers (`540p`/`720p`/`1080p`/native) and silently step down internal preview resolution if frame time exceeds `16.6ms` for `> 15` consecutive frames or an OS thermal warning fires.

## 3. Shaders, Color & Text
- **Merged Single-Pass Compositing:** Keep Transform, Crop, Opacity, Shape Mask, Primary Color, HSL, and 3D `.cube` LUTs in a merged uber-shader per layer. Pre-warm shader/pipeline caches at idle startup to avoid runtime compilation hitches.
- **Color & Orientation:** Apply import-probed `rotationDeg`, SAR/DAR, YUV range (`Limited` vs `Full`), matrix (`BT.601/709/2020`), and HDR-to-SDR tone mapping (`HLG`/`Dolby Vision` -> `Rec.709`) consistently across all 3 platforms.
- **Typography:** Render via HarfBuzz + FreeType (`engine/text`) with fallback stack `Primary Font -> System Fallback -> Color Emoji`.

## 4. Audio & Export Resilience
- **Canonical Audio Graph:** Lock-free C++ SIMD resample to `48kHz` float32 stereo, WSOLA pitch preservation for speed ramps, and `-1.0 dBTP` True-Peak Limiter on master bus.
- **Export Safety:**
  - Pre-flight check disk space (`>= 2.5×` estimated output), thermal state, and hardware encoder support.
  - **Android:** Foreground Service + `AudioFocus` handling.
  - **iOS:** `AVAudioSession` interruption handling + `beginBackgroundTask` / foreground keep-awake checkpoints (do not rely solely on deferred `BGProcessingTask` for active immediate exports).
  - **Web:** Dedicated Web Worker (no `requestAnimationFrame`), MP4 muxer for `WebCodecs` chunks, `WebGL2` shader fallback, and `FFmpeg.wasm`/Cloud Assist notice if `WebCodecs` is unavailable.
