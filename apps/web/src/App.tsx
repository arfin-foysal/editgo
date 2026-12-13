import { EditGoCloudClient, type CloudUser } from '@editgo/ai-client';
import { validateTimeline } from '@editgo/schema';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  computeWaveformPeaks,
  decodeAudioTo48kStereo,
  generateSynthetic48kAudio,
  MasterAudioEngine,
  type StereoPcm48k,
} from './audioEngine';
import { probeCapabilities, type WebCapabilities } from './capabilities';
import { InspectorPanel, type BenchmarkSummary } from './components/InspectorPanel';
import { ClientReviewModal } from './components/ClientReviewModal';
import { MediaBin, type MediaAssetItem } from './components/MediaBin';
import { PreviewMonitor, type PreviewTelemetry } from './components/PreviewMonitor';
import { TimelinePane } from './components/TimelinePane';
import {
  analyzeVideoFrameColorStats,
  computeColorMatchGrade,
  type FrameColorStats,
} from './colorMatch';
import { GpuScopeAnalyzer, type ScopeMode } from './colorScopes';
import {
  alignMulticamAngles,
  buildMulticamActiveSpeakerClips,
  buildMulticamSplitScreenLayout,
  generateMulticamAnglePcm,
} from './multicamSync';
import {
  detectAudioBeatsUs,
  detectSilenceSegments,
  generateAudioDuckingKeyframes,
  generateTimedCaptionsFromAudio,
} from './edgeAudioAi';
import { loadDraftFromStorage, saveDraftToStorage } from './draftStore';
import {
  createGpuCompositor,
  type CustomLutUpload,
  type GpuCompositor,
  type LayerRenderInput,
} from './gpuRenderer';
import { lutTo2DAtlasRgba8, parseCubeLut } from './lutParser';
import {
  demuxMp4,
  generateSyntheticPipMp4,
  generateSyntheticTestMp4,
  type DemuxedMp4Track,
} from './mp4Demuxer';
import {
  computeSha256Hex,
  importMediaToOpfs,
  readOpfsRelative,
  saveProxyToOpfs,
} from './opfsStore';
import { ScrubDecoderPool } from './scrubDecoder';
import {
  CREATOR_TEMPLATE_CARDS,
  mixSfxIntoMasterPcm,
  synthesizeSfx48k,
  type SfxPresetItem,
} from './sfxLibrary';
import {
  ASPECT_DIMENSIONS,
  createEmptyHsl,
  DEFAULT_AUTO_CUTOUT,
  DEFAULT_CHROMA_KEY,
  DEFAULT_COLOR_GRADE,
  DEFAULT_MASK,
  DEFAULT_VIDEO_EFFECT,
  evaluateTimelineAt,
  findClipInTimeline,
  getTimelineDurationUs,
  repackMagneticTrack,
  setClipScalarProp,
  SPEED_CURVE_PRESETS,
  toggleClipKeyframeAt,
  WebTimelineSession,
  type AspectPreset,
  type EasingKind,
  type SpeedCurvePreset,
  type TimelineDoc,
  type TransitionKind,
  type VideoEffectKind,
} from './timelineEngine';
import { WasmCoreBridge } from './wasmEngine';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const compositorRef = useRef<GpuCompositor | null>(null);
  const scopeAnalyzerRef = useRef<GpuScopeAnalyzer | null>(null);
  const sessionRef = useRef(new WebTimelineSession());
  const assetTracksRef = useRef(new Map<string, DemuxedMp4Track>());
  const proxyTracksRef = useRef(new Map<string, DemuxedMp4Track>());
  const assetAudioPcmsRef = useRef(new Map<string, StereoPcm48k>());
  const proxyWorkersRef = useRef(new Map<string, Worker>());
  const decoderPoolRef = useRef(new ScrubDecoderPool());
  const audioPcmRef = useRef<StereoPcm48k | null>(null);
  const audioEngineRef = useRef(new MasterAudioEngine());
  const wasmRef = useRef<WasmCoreBridge | null>(null);
  const customLutRef = useRef<CustomLutUpload | null>(null);
  const cloudClientRef = useRef(new EditGoCloudClient(''));

  const [caps, setCaps] = useState<WebCapabilities | null>(null);
  const [timeline, setTimeline] = useState<TimelineDoc>(() => sessionRef.current.snapshot());
  const [mediaBin, setMediaBin] = useState<MediaAssetItem[]>([]);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [aspectPreset, setAspectPreset] = useState<AspectPreset>('16:9');
  const [safeZoneOn, setSafeZoneOn] = useState(false);
  const [scopesOn, setScopesOn] = useState(false);
  const [scopeMode, setScopeMode] = useState<ScopeMode>('waveform');
  const [colorRefStats, setColorRefStats] = useState<{
    label: string;
    stats: FrameColorStats;
  } | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [isGuestReview, setIsGuestReview] = useState(false);
  const [reviewPasscode, setReviewPasscode] = useState('');
  const [reviewPasscodeRequired, setReviewPasscodeRequired] = useState(false);
  const [activeReviewLink, setActiveReviewLink] = useState<{
    reviewId: string;
    sharePath: string;
    expiresAt: string;
    hasPasscode: boolean;
  } | null>(null);
  const [copilotPrompt, setCopilotPrompt] = useState('');
  const [easingKind, setEasingKind] = useState<EasingKind>('ease_in_out');
  const [customLutName, setCustomLutName] = useState<string | null>(null);
  const [cloudUser, setCloudUser] = useState<CloudUser | null>(null);
  const [cloudSyncedRev, setCloudSyncedRev] = useState<number>(0);
  const [syncConflict, setSyncConflict] = useState<{
    serverRevision: number;
    serverTimeline: TimelineDoc;
  } | null>(null);

  const [playheadUs, setPlayheadUs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [shuttleRate, setShuttleRate] = useState(1);
  const [audioMuted, setAudioMuted] = useState(false);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [exportUrl, setExportUrl] = useState<string | null>(null);
  const [benchmark, setBenchmark] = useState<BenchmarkSummary | null>(null);
  const [statusNote, setStatusNote] = useState(
    'Ready — Load Sample Project or drop MP4 videos to start editing.',
  );
  const [telemetry, setTelemetry] = useState<PreviewTelemetry>({
    backend: 'probing...',
    wasmStatus: 'loading...',
    wasmLoadMs: 0,
    gpuFrameMs: 0,
    seekLatencyMs: 0,
    avSyncOffsetMs: 0,
    fps: 0,
    entryMs: 0,
    heapMb: null,
  });

  const playheadRef = useRef(0);
  const isPlayingRef = useRef(false);
  const shuttleRateRef = useRef(1);
  const scrubBusyRef = useRef(false);
  const pendingScrubUsRef = useRef<number | null>(null);
  const scopesOnRef = useRef(false);
  const scopeModeRef = useRef<ScopeMode>('waveform');

  const syncUiFromSession = useCallback((syncWasm = false) => {
    const snap = sessionRef.current.snapshot();
    setTimeline(snap);
    saveDraftToStorage(snap);
    if (syncWasm && wasmRef.current) {
      wasmRef.current.loadJson(JSON.stringify(snap), false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const audioEng = audioEngineRef.current;

    (async () => {
      const probed = await probeCapabilities();
      if (cancelled) return;
      setCaps(probed);
      await audioEng.init();

      const savedDraft = loadDraftFromStorage();
      if (savedDraft) {
        sessionRef.current.replaceTimeline(savedDraft);
        setTimeline(savedDraft);

        // Auto-restore cached OPFS originals and proxies across page reloads
        const restoredBin: MediaAssetItem[] = [];
        for (const [assetId, spec] of Object.entries(savedDraft.assets)) {
          if (spec.type !== 'video') continue;
          let hasAnyTrack = false;
          const origBuf = await readOpfsRelative(spec.sourceUri);
          if (origBuf) {
            try {
              const demuxed = await demuxMp4(origBuf);
              assetTracksRef.current.set(assetId, demuxed);
              hasAnyTrack = true;
              if (!audioPcmRef.current) {
                const pcm =
                  (await decodeAudioTo48kStereo(origBuf)) ??
                  generateSynthetic48kAudio(demuxed.durationUs);
                audioPcmRef.current = pcm;
                audioEngineRef.current.loadPcm(pcm);
                setWaveformPeaks(computeWaveformPeaks(pcm));
              }
            } catch {
              // Ignore corrupt cached entry
            }
          }
          if (spec.proxyUri) {
            const proxyBuf = await readOpfsRelative(spec.proxyUri);
            if (proxyBuf) {
              try {
                const demuxedProxy = await demuxMp4(proxyBuf);
                proxyTracksRef.current.set(assetId, demuxedProxy);
                hasAnyTrack = true;
              } catch {
                // Ignore
              }
            }
          }
          restoredBin.push({
            id: assetId,
            name: spec.sourceUri.split('/').pop() || assetId,
            spec,
            storedInOpfs: hasAnyTrack,
            proxyProgress: spec.proxyUri ? 1 : undefined,
            missingSource: !origBuf,
          });
        }
        if (restoredBin.length > 0) {
          setMediaBin(restoredBin);
          setStatusNote('Restored project draft & OPFS media cache.');
        }
      }

      const wasm = await WasmCoreBridge.tryLoad();
      if (cancelled) {
        wasm?.destroy();
        return;
      }
      if (wasm) {
        wasmRef.current = wasm;
        wasm.loadJson(JSON.stringify(sessionRef.current.snapshot()), false);
        setTelemetry((t) => ({ ...t, wasmStatus: 'C++20 READY', wasmLoadMs: wasm.wasmLoadMs }));
      } else {
        setTelemetry((t) => ({ ...t, wasmStatus: 'TS FALLBACK' }));
      }

      if (canvasRef.current) {
        try {
          const comp = await createGpuCompositor(canvasRef.current);
          if (cancelled) {
            comp.destroy();
            return;
          }
          compositorRef.current = comp;
          setTelemetry((t) => ({ ...t, backend: comp.backend.toUpperCase() }));
        } catch (err) {
          setStatusNote(err instanceof Error ? err.message : String(err));
        }
      }
    })();

    return () => {
      cancelled = true;
      audioEng.destroy();
      wasmRef.current?.destroy();
      wasmRef.current = null;
      for (const w of proxyWorkersRef.current.values()) w.terminate();
      proxyWorkersRef.current.clear();
      decoderPoolRef.current.disposeAll();
      scopeAnalyzerRef.current?.destroy();
      scopeAnalyzerRef.current = null;
      compositorRef.current?.destroy();
      compositorRef.current = null;
    };
  }, []);

  const renderFrameAt = useCallback(
    async (targetPtsUs: number, masterClockPtsUs?: number) => {
      const comp = compositorRef.current;
      if (!comp) return;

      const tDecodeStart = performance.now();
      const snap = sessionRef.current.snapshot();
      const evalState = evaluateTimelineAt(snap, targetPtsUs);
      if (evalState.visualLayers.length === 0 && evalState.textLayers.length === 0 && evalState.stickerLayers.length === 0) return;

      const decodedPairs = await Promise.all(
        evalState.visualLayers.map(async (layerEval) => {
          // Prefer short-GOP 720p/540p proxy for fast interactive scrubbing when ready
          const trackData =
            proxyTracksRef.current.get(layerEval.clip.assetId) ??
            assetTracksRef.current.get(layerEval.clip.assetId);
          if (!trackData) return null;
          const isProxy = proxyTracksRef.current.has(layerEval.clip.assetId);
          const decKey = `${layerEval.trackId}:${layerEval.clip.assetId}:${isProxy ? 'proxy' : 'orig'}`;
          const frame = await decoderPoolRef.current
            .get(decKey)
            .decodeAt(trackData, layerEval.sourcePtsUs);
          return frame ? { frame, layerEval } : null;
        }),
      );

      const seekLatencyMs = Number((performance.now() - tDecodeStart).toFixed(2));
      const layers: LayerRenderInput[] = [];
      let presentedPtsUs = targetPtsUs;

      for (const pair of decodedPairs) {
        if (!pair) continue;
        if (pair.layerEval.kind === 'video') {
          presentedPtsUs = pair.frame.timestamp;
        }
        layers.push({
          frame: pair.frame,
          lutIntensity: pair.layerEval.lutIntensity,
          colorGrade: pair.layerEval.colorGrade,
          faceRetouch: pair.layerEval.faceRetouch,
          hsl: pair.layerEval.hsl,
          chromaKey: pair.layerEval.chromaKey,
          autoCutout: pair.layerEval.autoCutout,
          videoEffect: pair.layerEval.videoEffect,
          mask: pair.layerEval.mask,
          blendMode: pair.layerEval.blendMode,
          glitchStrength: pair.layerEval.transitionType === 'glitch' ? 1.0 : 0.0,
          timeSec: targetPtsUs / 1_000_000,
          scale: pair.layerEval.scale,
          posX: pair.layerEval.posX,
          posY: pair.layerEval.posY,
          rotationDeg: pair.layerEval.rotationDeg,
          opacity: pair.layerEval.opacity,
        });
      }

      // Apply ducking audio gain keyframes during live playback
      if (!audioMuted) {
        audioEngineRef.current.setGain(evalState.audioVolume);
      }

      if (layers.length === 0 && evalState.textLayers.length === 0 && evalState.stickerLayers.length === 0) return;
      if (scopesOnRef.current && scopeAnalyzerRef.current && layers.length > 0) {
        const primary = layers[0];
        try {
          const cloned = primary.frame.clone();
          scopeAnalyzerRef.current.render(
            {
              frame: cloned,
              colorGrade: primary.colorGrade,
              hsl: primary.hsl,
              lutIntensity: primary.lutIntensity,
            },
            scopeModeRef.current,
          );
        } catch {
          // Scope render skipped if frame clone unsupported
        }
      }
      const gpuMs = comp.renderLayers(
        layers,
        evalState.textLayers,
        evalState.stickerLayers,
        targetPtsUs / 1_000_000,
      );

      const avSyncOffsetMs =
        masterClockPtsUs !== undefined
          ? Number((Math.abs(masterClockPtsUs - presentedPtsUs) / 1000).toFixed(2))
          : 0;

      const perfMem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      const heapMb = perfMem ? Math.round(perfMem.usedJSHeapSize / (1024 * 1024)) : null;

      setTelemetry((prev) => ({
        ...prev,
        backend: comp.backend.toUpperCase(),
        gpuFrameMs: Number(gpuMs.toFixed(2)),
        seekLatencyMs,
        avSyncOffsetMs,
        heapMb,
      }));
    },
    [audioMuted],
  );

  const scheduleScrub = useCallback(
    (ptsUs: number) => {
      const clamped = Math.max(0, Math.round(ptsUs));
      playheadRef.current = clamped;
      setPlayheadUs(clamped);
      audioEngineRef.current.seek(clamped);
      pendingScrubUsRef.current = clamped;
      if (scrubBusyRef.current) return;

      (async () => {
        scrubBusyRef.current = true;
        while (pendingScrubUsRef.current !== null) {
          const next = pendingScrubUsRef.current;
          pendingScrubUsRef.current = null;
          await renderFrameAt(next);
        }
        scrubBusyRef.current = false;
      })();
    },
    [renderFrameAt],
  );

  // Playback loop (supports Audio Master Clock at 1x and J/K/L shuttle rates)
  useEffect(() => {
    isPlayingRef.current = isPlaying;
    shuttleRateRef.current = shuttleRate;
    const audioEng = audioEngineRef.current;
    const durationUs = getTimelineDurationUs(sessionRef.current.snapshot());

    if (!isPlaying || durationUs <= 0) {
      void audioEng.setPlaying(false, playheadRef.current);
      return;
    }

    if (shuttleRate === 1) {
      void audioEng.init().then(() => audioEng.setPlaying(true, playheadRef.current));
    } else {
      void audioEng.setPlaying(false, playheadRef.current);
    }

    let rafId = 0;
    let lastTime = performance.now();
    let frameCount = 0;
    let fpsWindowStart = lastTime;

    const tick = async (now: number) => {
      if (!isPlayingRef.current) return;
      const dtMs = now - lastTime;
      lastTime = now;

      let nextUs: number;
      if (shuttleRateRef.current === 1) {
        const masterPts = audioEng.getMasterPtsUs();
        nextUs = masterPts > 0 ? masterPts % durationUs : playheadRef.current + Math.round(dtMs * 1000);
      } else {
        nextUs = playheadRef.current + Math.round(dtMs * 1000 * shuttleRateRef.current);
      }

      if (nextUs >= durationUs) nextUs = 0;
      if (nextUs < 0) nextUs = Math.max(0, durationUs - 16667);

      playheadRef.current = nextUs;
      setPlayheadUs(nextUs);

      if (!scrubBusyRef.current) {
        scrubBusyRef.current = true;
        await renderFrameAt(nextUs, shuttleRateRef.current === 1 ? nextUs : undefined);
        scrubBusyRef.current = false;
      }

      frameCount++;
      if (now - fpsWindowStart >= 500) {
        const fps = Math.round((frameCount * 1000) / (now - fpsWindowStart));
        setTelemetry((t) => ({ ...t, fps }));
        frameCount = 0;
        fpsWindowStart = now;
      }

      if (isPlayingRef.current) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      void audioEng.setPlaying(false, playheadRef.current);
    };
  }, [isPlaying, shuttleRate, renderFrameAt]);

  useEffect(() => {
    audioEngineRef.current.setGain(audioMuted ? 0 : 1);
  }, [audioMuted]);

  useEffect(() => {
    scopesOnRef.current = scopesOn;
    scopeModeRef.current = scopeMode;
    if (!scopesOn) {
      scopeAnalyzerRef.current?.destroy();
      scopeAnalyzerRef.current = null;
      return;
    }
    if (scopeCanvasRef.current && !scopeAnalyzerRef.current) {
      try {
        scopeAnalyzerRef.current = new GpuScopeAnalyzer(scopeCanvasRef.current);
      } catch (err) {
        setStatusNote(err instanceof Error ? err.message : String(err));
      }
    }
    scheduleScrub(playheadRef.current);
  }, [scopesOn, scopeMode, scheduleScrub]);

  useEffect(() => {
    const revId = new URLSearchParams(window.location.search).get('review');
    if (!revId) return;
    setIsGuestReview(true);
    setReviewOpen(true);
    void (async () => {
      const res = await cloudClientRef.current.getReviewLink(revId);
      if (res.status === 401) {
        setReviewPasscodeRequired(true);
        setActiveReviewLink({
          reviewId: revId,
          sharePath: `?review=${revId}`,
          expiresAt: new Date().toISOString(),
          hasPasscode: true,
        });
      } else if (res.ok && res.data) {
        setActiveReviewLink({
          reviewId: res.data.reviewId,
          sharePath: `?review=${res.data.reviewId}`,
          expiresAt: res.data.expiresAt,
          hasPasscode: res.data.hasPasscode,
        });
        sessionRef.current.applyEdit((draft) => {
          draft.reviewMarkers = res.data.markers;
        });
        syncUiFromSession(false);
      }
    })();
  }, [syncUiFromSession]);

  const handleStepFrame = useCallback(
    (deltaFrames: number) => {
      setIsPlaying(false);
      const fps = sessionRef.current.snapshot().canvas.fps || 60;
      const stepUs = Math.round(1_000_000 / fps);
      const dur = getTimelineDurationUs(sessionRef.current.snapshot());
      const target = Math.max(0, Math.min(dur, playheadRef.current + deltaFrames * stepUs));
      scheduleScrub(target);
    },
    [scheduleScrub],
  );

  const handleShuttle = useCallback((dir: -1 | 0 | 1) => {
    if (dir === 0) {
      setIsPlaying(false);
      setShuttleRate(1);
      return;
    }
    setShuttleRate((prev) => {
      if (dir === -1) return prev < 0 ? Math.max(-4, prev * 2) : -1;
      return prev > 1 ? Math.min(4, prev * 2) : isPlayingRef.current ? 2 : 1;
    });
    setIsPlaying(true);
  }, []);

  const handleSplitAtPlayhead = useCallback(() => {
    const snap = sessionRef.current.snapshot();
    const evalState = evaluateTimelineAt(snap, playheadRef.current);
    const targetId =
      selectedClipId ?? evalState.visualLayers[0]?.clip.id ?? snap.tracks[0]?.clips[0]?.id;
    if (!targetId) return;

    const res = sessionRef.current.splitClipAt(targetId, playheadRef.current);
    if (res.ok) {
      if (res.newClipId) setSelectedClipId(res.newClipId);
      syncUiFromSession(true);
      scheduleScrub(playheadRef.current);
      setStatusNote(`Split ${targetId} at ${(playheadRef.current / 1_000_000).toFixed(2)}s`);
    } else if (res.error) {
      setStatusNote(res.error);
    }
  }, [selectedClipId, scheduleScrub, syncUiFromSession]);

  const handleDuplicateSelected = useCallback(() => {
    if (!selectedClipId) return;
    const res = sessionRef.current.duplicateClip(selectedClipId);
    if (res.ok) {
      if (res.newClipId) setSelectedClipId(res.newClipId);
      syncUiFromSession(true);
      setStatusNote(`Duplicated clip ${selectedClipId}`);
    }
  }, [selectedClipId, syncUiFromSession]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedClipId) return;
    const deletedId = selectedClipId;
    if (sessionRef.current.deleteClip(deletedId, true)) {
      const firstClip = sessionRef.current.snapshot().tracks[0]?.clips[0]?.id ?? null;
      setSelectedClipId(firstClip);
      syncUiFromSession(true);
      scheduleScrub(Math.min(playheadRef.current, getTimelineDurationUs(sessionRef.current.snapshot())));
      setStatusNote(`Ripple deleted ${deletedId}`);
    }
  }, [selectedClipId, scheduleScrub, syncUiFromSession]);

  // NLE Keyboard Shortcuts: Space, J/K/L, Arrows, B/Ctrl+B, Delete, Ctrl+Z/Ctrl+Shift+Z
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setShuttleRate(1);
        setIsPlaying((p) => !p);
      } else if (e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        handleShuttle(-1);
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        handleShuttle(0);
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        handleShuttle(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleStepFrame(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleStepFrame(1);
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteSelected();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        const ok = e.shiftKey ? sessionRef.current.redo() : sessionRef.current.undo();
        if (ok) {
          syncUiFromSession(true);
          scheduleScrub(playheadRef.current);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDeleteSelected, handleShuttle, handleSplitAtPlayhead, handleStepFrame, scheduleScrub, syncUiFromSession]);

  const startBackgroundProxy = useCallback(
    (assetId: string, sha256: string, demuxed: DemuxedMp4Track) => {
      if (typeof Worker === 'undefined') return;
      proxyWorkersRef.current.get(assetId)?.terminate();

      const targetHeight = caps?.tier === 'LOW' ? 540 : 720;
      const worker = new Worker(new URL('../workers/proxy.worker.ts', import.meta.url), {
        type: 'module',
      });
      proxyWorkersRef.current.set(assetId, worker);

      worker.onmessage = async (ev) => {
        const msg = ev.data;
        if (msg.type === 'progress') {
          setMediaBin((prev) =>
            prev.map((m) => (m.id === assetId ? { ...m, proxyProgress: msg.progress } : m)),
          );
        } else if (msg.type === 'done') {
          try {
            const { proxyUri } = await saveProxyToOpfs(sha256, targetHeight, msg.buffer);
            const demuxedProxy = await demuxMp4(msg.buffer);
            proxyTracksRef.current.set(assetId, demuxedProxy);

            sessionRef.current.applyEdit((draft) => {
              if (draft.assets[assetId]) {
                draft.assets[assetId].proxyUri = proxyUri;
              }
            });
            setMediaBin((prev) =>
              prev.map((m) =>
                m.id === assetId
                  ? {
                      ...m,
                      proxyProgress: 1,
                      spec: { ...m.spec, proxyUri },
                    }
                  : m,
              ),
            );
            syncUiFromSession(true);
            setStatusNote(`Background ${targetHeight}p short-GOP proxy ready for ${assetId}.`);
          } catch {
            // Keep original playback if proxy save fails
          } finally {
            worker.terminate();
            proxyWorkersRef.current.delete(assetId);
          }
        } else if (msg.type === 'error') {
          worker.terminate();
          proxyWorkersRef.current.delete(assetId);
        }
      };

      worker.postMessage({
        type: 'transcode',
        assetId,
        targetHeight,
        playheadUs: playheadRef.current,
        videoConfig: demuxed.videoConfig,
        sourceWidth: demuxed.width,
        sourceHeight: demuxed.height,
        samples: demuxed.samples,
      });
    },
    [caps?.tier, syncUiFromSession],
  );

  const importMp4AsAsset = useCallback(
    async (
      blob: Blob,
      name: string,
      opts?: { appendKind?: 'video' | 'overlay'; customAssetId?: string },
    ): Promise<string> => {
      const stored = await importMediaToOpfs(blob, name);
      const buf = await stored.readArrayBuffer();
      const demuxed = await demuxMp4(buf);
      const assetId = opts?.customAssetId ?? `asset_${Date.now() % 100000}`;
      assetTracksRef.current.set(assetId, demuxed);

      const spec = {
        type: 'video' as const,
        sourceUri: stored.uri,
        sha256: stored.sha256,
        durationUs: demuxed.durationUs,
        width: demuxed.width,
        height: demuxed.height,
        rotationDeg: 0,
        isVfr: demuxed.isVfr,
        colorTransfer: 'rec709',
      };

      setMediaBin((prev) => [
        ...prev.filter((item) => item.id !== assetId),
        {
          id: assetId,
          name,
          spec,
          storedInOpfs: stored.storedInOpfs,
          proxyProgress: 0,
          missingSource: false,
        },
      ]);

      const pcm = (await decodeAudioTo48kStereo(buf)) ?? generateSynthetic48kAudio(demuxed.durationUs);
      assetAudioPcmsRef.current.set(assetId, pcm);
      if (!audioPcmRef.current) {
        audioPcmRef.current = pcm;
        await audioEngineRef.current.init();
        audioEngineRef.current.loadPcm(pcm);
        setWaveformPeaks(computeWaveformPeaks(pcm));
      }

      if (opts?.appendKind) {
        let createdClipId = '';
        sessionRef.current.applyEdit((draft) => {
          draft.assets[assetId] = spec;
          const targetTrack = draft.tracks.find((t) => t.kind === opts.appendKind)!;
          const startUs = targetTrack.clips.reduce(
            (mx, c) => Math.max(mx, c.startUs + c.durationUs),
            0,
          );
          createdClipId = `${opts.appendKind === 'overlay' ? 'pip' : 'clip'}_${targetTrack.clips.length + 1}`;
          targetTrack.clips.push({
            id: createdClipId,
            assetId,
            startUs,
            durationUs: demuxed.durationUs,
            sourceInUs: 0,
            sourceOutUs: demuxed.durationUs,
            speed: 1,
            effects:
              opts.appendKind === 'video'
                ? [{ type: 'lut', id: 'warm_cinema_01', intensity: 0.35 }]
                : [],
            keyframes:
              opts.appendKind === 'overlay'
                ? {
                    scale: [{ timeUs: 0, value: 0.34 }],
                    posX: [{ timeUs: 0, value: 0.56 }],
                    posY: [{ timeUs: 0, value: -0.52 }],
                  }
                : {},
          });
        });
        if (createdClipId) setSelectedClipId(createdClipId);
      }

      // Kick off background short-GOP proxy generation without blocking timeline entry
      startBackgroundProxy(assetId, stored.sha256, demuxed);
      return assetId;
    },
    [startBackgroundProxy],
  );

  const handleGenerateMultiTrackBundle = async () => {
    const t0 = performance.now();
    setIsPlaying(false);
    setBusyMessage('Encoding Multi-Track Demo Bundle (Base + PIP + 48kHz Audio)...');
    try {
      const [mainBlob, pipBlob] = await Promise.all([
        generateSyntheticTestMp4(),
        generateSyntheticPipMp4(),
      ]);
      const pcm = generateSynthetic48kAudio(3_000_000);
      audioPcmRef.current = pcm;
      await audioEngineRef.current.init();
      audioEngineRef.current.loadPcm(pcm);
      setWaveformPeaks(computeWaveformPeaks(pcm));

      // Reset to clean demo timeline
      sessionRef.current.replaceTimeline({
        ...sessionRef.current.snapshot(),
        tracks: [
          { id: 'trk_main', kind: 'video', isMagnetic: true, clips: [] },
          { id: 'trk_pip1', kind: 'overlay', isMagnetic: false, clips: [] },
          { id: 'trk_adj1', kind: 'adjustment', isMagnetic: false, clips: [] },
          { id: 'trk_txt1', kind: 'text', isMagnetic: false, clips: [] },
          { id: 'trk_stk1', kind: 'sticker', isMagnetic: false, clips: [] },
          { id: 'trk_aud1', kind: 'audio', isMagnetic: false, clips: [] },
        ],
        beatMarkersUs: [],
      });

      await importMp4AsAsset(mainBlob, 'editgo_base_720p60.mp4', {
        appendKind: 'video',
        customAssetId: 'asset_01',
      });
      await importMp4AsAsset(pipBlob, 'editgo_pip_360p60.mp4', {
        appendKind: 'overlay',
        customAssetId: 'asset_pip1',
      });

      // Attach realistic multi-cam audio angles with 180ms offset for Multi-Cam Audio Sync
      const angleAPcm = generateMulticamAnglePcm(3_000_000, 'a', 0);
      const angleBPcm = generateMulticamAnglePcm(3_000_000, 'b', 180_000);
      assetAudioPcmsRef.current.set('asset_01', angleAPcm);
      assetAudioPcmsRef.current.set('asset_pip1', angleBPcm);
      audioPcmRef.current = angleAPcm;
      audioEngineRef.current.loadPcm(angleAPcm);
      setWaveformPeaks(computeWaveformPeaks(angleAPcm));

      sessionRef.current.applyEdit((draft) => {
        draft.assets['asset_aud1'] = {
          type: 'audio',
          sourceUri: 'audio/master_48k.pcm',
          sha256: draft.assets['asset_01']?.sha256 ?? 'demo',
          durationUs: pcm.durationUs,
          width: 0,
          height: 0,
          rotationDeg: 0,
          isVfr: false,
          colorTransfer: 'none',
        };
        const audTrack = draft.tracks.find((t) => t.kind === 'audio')!;
        audTrack.clips = [
          {
            id: 'aud_01',
            assetId: 'asset_aud1',
            startUs: 0,
            durationUs: pcm.durationUs,
            sourceInUs: 0,
            sourceOutUs: pcm.durationUs,
            speed: 1,
            effects: [],
            keyframes: {},
          },
        ];
      });

      setSelectedClipId('clip_1');
      syncUiFromSession(true);
      const entryMs = Number((performance.now() - t0).toFixed(1));
      setTelemetry((prev) => ({ ...prev, entryMs }));
      setStatusNote('Loaded Multi-Track Demo (Base + PIP + 48kHz Audio) into OPFS.');
      scheduleScrub(0);
    } catch (err) {
      setStatusNote(`Demo failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyMessage(null);
    }
  };

  const handleImportFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const t0 = performance.now();
    setBusyMessage(`Importing ${files.length} MP4 file(s)...`);
    try {
      for (let i = 0; i < files.length; i++) {
        await importMp4AsAsset(files[i], files[i].name, { appendKind: 'video' });
      }
      syncUiFromSession(true);
      const entryMs = Number((performance.now() - t0).toFixed(1));
      setTelemetry((prev) => ({ ...prev, entryMs }));
      setStatusNote(`Imported ${files.length} clip(s) into Media Bin & Timeline.`);
      scheduleScrub(playheadRef.current);
    } catch (err) {
      setStatusNote(`Import error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyMessage(null);
    }
  };

  const handleRelinkFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    let relinkedCount = 0;
    const currentAssets = sessionRef.current.snapshot().assets;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const buf = await file.arrayBuffer();
      const hash = await computeSha256Hex(buf);
      const matchedEntry = Object.entries(currentAssets).find(
        ([, spec]) => spec.type === 'video' && spec.sha256 === hash,
      );
      if (matchedEntry) {
        const [assetId] = matchedEntry;
        const stored = await importMediaToOpfs(file, file.name);
        const demuxed = await demuxMp4(buf);
        assetTracksRef.current.set(assetId, demuxed);
        sessionRef.current.applyEdit((draft) => {
          if (draft.assets[assetId]) {
            draft.assets[assetId].sourceUri = stored.uri;
          }
        });
        setMediaBin((prev) =>
          prev.map((m) =>
            m.id === assetId
              ? { ...m, name: file.name, storedInOpfs: stored.storedInOpfs, missingSource: false }
              : m,
          ),
        );
        relinkedCount++;
      }
    }

    if (relinkedCount > 0) {
      syncUiFromSession(true);
      scheduleScrub(playheadRef.current);
      setStatusNote(`Relinked ${relinkedCount} original source file(s) by SHA-256.`);
    } else {
      setStatusNote('No timeline asset matched the dropped file SHA-256.');
    }
  };

  const handleAppendFromBin = (assetId: string, kind: 'video' | 'overlay') => {
    const assetItem = mediaBin.find((a) => a.id === assetId);
    if (!assetItem) return;
    let newId = '';
    sessionRef.current.applyEdit((draft) => {
      draft.assets[assetId] = assetItem.spec;
      const tr = draft.tracks.find((t) => t.kind === kind)!;
      const startUs = tr.clips.reduce((mx, c) => Math.max(mx, c.startUs + c.durationUs), 0);
      newId = `${kind === 'overlay' ? 'pip' : 'clip'}_${Date.now() % 10000}`;
      tr.clips.push({
        id: newId,
        assetId,
        startUs,
        durationUs: assetItem.spec.durationUs,
        sourceInUs: 0,
        sourceOutUs: assetItem.spec.durationUs,
        speed: 1,
        effects: [],
        keyframes:
          kind === 'overlay'
            ? {
                scale: [{ timeUs: 0, value: 0.34 }],
                posX: [{ timeUs: 0, value: 0.56 }],
                posY: [{ timeUs: 0, value: -0.52 }],
              }
            : {},
      });
    });
    if (newId) setSelectedClipId(newId);
    syncUiFromSession(true);
    scheduleScrub(playheadRef.current);
  };

  const handleTrimStart = (clipId: string, edge: 'left' | 'right', startX: number) => {
    sessionRef.current.beginGesture();
    const initialFound = findClipInTimeline(sessionRef.current.snapshot(), clipId);
    if (!initialFound) return;
    const orig = structuredClone(initialFound.clip);
    const assetDur =
      sessionRef.current.snapshot().assets[orig.assetId]?.durationUs ?? orig.sourceOutUs;
    const usPerPx = 1_000_000 / 140;

    const onMove = (ev: MouseEvent) => {
      const deltaUs = Math.round((ev.clientX - startX) * usPerPx);
      sessionRef.current.updateGesturePreview((draft) => {
        const found = findClipInTimeline(draft, clipId);
        if (!found) return;
        const c = found.clip;
        const minDurUs = 200_000;
        if (edge === 'right') {
          const maxExtend = assetDur - orig.sourceInUs;
          const nextDur = Math.max(minDurUs, Math.min(maxExtend, orig.durationUs + deltaUs));
          c.durationUs = nextDur;
          c.sourceOutUs = orig.sourceInUs + Math.round(nextDur * (c.speed || 1));
        } else {
          const maxShiftRight = orig.durationUs - minDurUs;
          const clampedDelta = Math.max(-orig.sourceInUs, Math.min(maxShiftRight, deltaUs));
          c.sourceInUs = orig.sourceInUs + clampedDelta;
          c.durationUs = orig.durationUs - clampedDelta;
          if (!found.track.isMagnetic) {
            c.startUs = Math.max(0, orig.startUs + clampedDelta);
          }
        }
        repackMagneticTrack(found.track);
      });
      setTimeline(sessionRef.current.snapshot());
      scheduleScrub(playheadRef.current);
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      sessionRef.current.commitGesture();
      syncUiFromSession(true);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleAspectChange = (preset: AspectPreset) => {
    setAspectPreset(preset);
    const dims = ASPECT_DIMENSIONS[preset];
    sessionRef.current.applyEdit((draft) => {
      draft.canvas.width = dims.width;
      draft.canvas.height = dims.height;
    });
    syncUiFromSession(true);
    scheduleScrub(playheadRef.current);
  };

  const handleAddAdjustmentLut = () => {
    const res = sessionRef.current.executeDslBatch({
      transactionId: `tx_${Date.now()}`,
      summary: 'Add Warm Cinema Adjustment Layer (0.85)',
      commands: [
        {
          op: 'add_adjustment_layer',
          startUs: 0,
          durationUs: 'timeline_end',
          lutId: 'warm_cinema_01',
          intensity: 0.85,
        },
      ],
    });
    if (res.ok) {
      let wasmTag = '';
      if (wasmRef.current) {
        const w = wasmRef.current.applyDslJson(
          JSON.stringify({
            transactionId: `tx_${Date.now()}`,
            summary: 'Add Warm Cinema Adjustment Layer',
            commands: [
              {
                op: 'add_adjustment_layer',
                startUs: 0,
                durationUs: 'timeline_end',
                lutId: 'warm_cinema_01',
                intensity: 0.85,
              },
            ],
          }),
        );
        if (w.ok) wasmTag = ` [C++ WASM rev=${wasmRef.current.getRevision()}]`;
      }
      syncUiFromSession(false);
      scheduleScrub(playheadRef.current);
      setStatusNote(`Added Warm Cinema LUT adjustment layer.${wasmTag}`);
    }
  };

  const handleAddTextClip = () => {
    let createdId = '';
    const dur = Math.max(2_000_000, Math.min(2_500_000, getTimelineDurationUs(sessionRef.current.snapshot()) || 2_000_000));
    sessionRef.current.applyEdit((draft) => {
      let txtTrack = draft.tracks.find((t) => t.kind === 'text');
      if (!txtTrack) {
        txtTrack = { id: 'trk_txt1', kind: 'text', isMagnetic: false, clips: [] };
        draft.tracks.push(txtTrack);
      }
      createdId = `txt_${txtTrack.clips.length + 1}`;
      txtTrack.clips.push({
        id: createdId,
        assetId: '',
        startUs: playheadRef.current,
        durationUs: dur,
        sourceInUs: 0,
        sourceOutUs: dur,
        speed: 1,
        effects: [],
        textStyle: {
          text: 'EditGo Pro Studio ✨',
          fontSize: 54,
          color: '#fbbf24',
          strokeColor: '#000000',
          pillBg: 'rgba(15, 23, 42, 0.85)',
        },
        keyframes: {
          posY: [{ timeUs: 0, value: -0.68 }],
        },
      });
    });
    if (createdId) setSelectedClipId(createdId);
    syncUiFromSession(true);
    scheduleScrub(playheadRef.current);
    setStatusNote(`Added text caption ${createdId} at ${(playheadRef.current / 1_000_000).toFixed(2)}s.`);
  };

  const handleUploadCubeLut = async (file: File | undefined) => {
    if (!file) return;
    try {
      const txt = await file.text();
      const parsed = parseCubeLut(txt, file.name);
      const atlas = lutTo2DAtlasRgba8(parsed);
      customLutRef.current = atlas;
      compositorRef.current?.setCustomLut(atlas);
      setCustomLutName(parsed.title);
      scheduleScrub(playheadRef.current);
      setStatusNote(`Loaded .cube 3D LUT (${parsed.size}³): ${parsed.title}`);
    } catch (err) {
      setStatusNote(`LUT error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDetectBeats = () => {
    const pcm = audioPcmRef.current;
    if (!pcm) {
      setStatusNote('Load a clip with audio first to detect beat markers.');
      return;
    }
    const beats = detectAudioBeatsUs(pcm, 350);
    sessionRef.current.applyEdit((draft) => {
      draft.beatMarkersUs = beats;
    });
    syncUiFromSession(false);
    setStatusNote(`Edge Audio AI detected ${beats.length} beat snap markers.`);
  };

  const handleTrimSilenceVad = () => {
    const pcm = audioPcmRef.current;
    const mainTrack = sessionRef.current.snapshot().tracks.find((t) => t.kind === 'video');
    if (!pcm || !mainTrack || mainTrack.clips.length === 0) {
      setStatusNote('Load video + audio first to run VAD silence removal.');
      return;
    }
    const analysis = detectSilenceSegments(pcm, -38, 350);
    if (analysis.removedPauseCount === 0) {
      setStatusNote('VAD scan complete: no silent pauses > 350ms below -38 dB found.');
      return;
    }
    const firstClip = mainTrack.clips[0];
    sessionRef.current.applyEdit((draft) => {
      const tr = draft.tracks.find((t) => t.kind === 'video');
      if (!tr) return;
      let cursorUs = 0;
      tr.clips = analysis.keptSegmentsUs.map((seg, i) => {
        const segDur = seg.endUs - seg.startUs;
        const c = {
          ...structuredClone(firstClip),
          id: `${firstClip.id}_vad${i + 1}`,
          startUs: cursorUs,
          durationUs: segDur,
          sourceInUs: seg.startUs,
          sourceOutUs: seg.endUs,
        };
        cursorUs += segDur;
        return c;
      });
    });
    syncUiFromSession(true);
    scheduleScrub(0);
    setStatusNote(
      `VAD trimmed ${analysis.removedPauseCount} pause(s) (${(analysis.removedTotalUs / 1_000_000).toFixed(2)}s removed) in 1 Undo transaction.`,
    );
  };

  const handleAutoDuckAudio = () => {
    const pcm = audioPcmRef.current;
    if (!pcm) {
      setStatusNote('Load audio first to run Auto Audio Ducking.');
      return;
    }
    const kfs = generateAudioDuckingKeyframes(pcm, 0.28, 180_000);
    sessionRef.current.applyEdit((draft) => {
      const aud = draft.tracks.find((t) => t.kind === 'audio');
      if (aud && aud.clips[0]) {
        aud.clips[0].keyframes.volume = kfs.map((k) => ({
          timeUs: k.timeUs,
          value: k.value,
          easing: { type: 'ease_in_out' },
        }));
      }
    });
    syncUiFromSession(false);
    setStatusNote(`Auto Audio Ducking applied (${kfs.length} volume keyframes @ 48kHz).`);
  };

  const handleAutoCaptions = () => {
    const pcm = audioPcmRef.current;
    if (!pcm) {
      setStatusNote('Load audio first to generate Auto-Captions.');
      return;
    }
    const segs = generateTimedCaptionsFromAudio(pcm);
    sessionRef.current.applyEdit((draft) => {
      let txtTrack = draft.tracks.find((t) => t.kind === 'text');
      if (!txtTrack) {
        txtTrack = { id: 'trk_txt1', kind: 'text', isMagnetic: false, clips: [] };
        draft.tracks.push(txtTrack);
      }
      txtTrack.clips = segs.map((s, i) => ({
        id: `cap_${i + 1}`,
        assetId: '',
        startUs: s.startUs,
        durationUs: s.durationUs,
        sourceInUs: 0,
        sourceOutUs: s.durationUs,
        speed: 1,
        effects: [],
        textStyle: {
          text: s.text,
          fontSize: 52,
          color: '#fde047',
          strokeColor: '#000000',
          pillBg: 'rgba(15, 23, 42, 0.85)',
        },
        keyframes: { posY: [{ timeUs: 0, value: -0.68 }] },
      }));
    });
    if (segs.length > 0) setSelectedClipId('cap_1');
    syncUiFromSession(true);
    scheduleScrub(playheadRef.current);
    setStatusNote(`Generated ${segs.length} timed karaoke captions on trk_txt1.`);
  };

  const handleAddTransition = (type: TransitionKind) => {
    const snap = sessionRef.current.snapshot();
    const mainTrack = snap.tracks.find((t) => t.kind === 'video');
    if (!mainTrack || mainTrack.clips.length < 2) {
      setStatusNote('Split or add at least 2 clips on trk_main to insert a transition.');
      return;
    }
    const cA = mainTrack.clips[0];
    const cB = mainTrack.clips[1];
    sessionRef.current.applyEdit((draft) => {
      const tr = draft.tracks.find((t) => t.kind === 'video');
      if (!tr) return;
      tr.transitions = [
        {
          id: `trn_${Date.now() % 10000}`,
          betweenClipIds: [cA.id, cB.id],
          type,
          durationUs: 450_000,
        },
      ];
    });
    syncUiFromSession(true);
    scheduleScrub(cA.startUs + cA.durationUs);
    setStatusNote(`Added ${type} transition (450ms) between ${cA.id} & ${cB.id}.`);
  };

  const handleCopilotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = copilotPrompt.trim();
    if (!prompt) return;

    const targetId = selectedClipId ?? timeline.tracks[0]?.clips[0]?.id;

    // Prefer Cloud LLM->DSL endpoint when signed in; fall back to local Phase 1 parser offline
    let batch: { transactionId: string; summary: string; commands: Array<Record<string, unknown>> } | null = null;
    if (cloudUser) {
      const apiRes = await cloudClientRef.current.requestCopilotDsl(prompt, {
        mainTrackId: 'trk_main',
        selectedClipId: targetId,
        playheadUs: playheadRef.current,
      });
      if (apiRes.ok && apiRes.data?.batch) {
        batch = apiRes.data.batch;
      }
    }

    if (!batch) {
      const lower = prompt.toLowerCase();
      const commands: Array<Record<string, unknown>> = [];
      if (lower.includes('warm') || lower.includes('lut') || lower.includes('cinema')) {
        commands.push({
          op: 'add_adjustment_layer',
          startUs: 0,
          durationUs: 'timeline_end',
          lutId: 'warm_cinema_01',
          intensity: 0.85,
        });
      }
      if (lower.includes('speed') && targetId) {
        const m = lower.match(/([0-9]+(?:\.[0-9]+)?)x?/);
        const speed = m ? Math.max(0.25, Math.min(4, parseFloat(m[1]))) : 1.5;
        commands.push({ op: 'set_clip_speed', clipId: targetId, speed });
      }
      if (lower.includes('split') && targetId) {
        commands.push({ op: 'split_clip', clipId: targetId, splitAtUs: playheadRef.current });
      }
      if (commands.length === 0) {
        setStatusNote('Try prompts like: "warm cinema", "speed 1.5x", or "split".');
        return;
      }
      batch = {
        transactionId: `tx_${Date.now()}`,
        summary: `AI Copilot: ${prompt}`,
        commands,
      };
    }

    const res = sessionRef.current.executeDslBatch(batch);
    if (res.ok) {
      if (wasmRef.current) {
        wasmRef.current.applyDslJson(JSON.stringify(batch));
      }
      syncUiFromSession(false);
      scheduleScrub(playheadRef.current);
      setCopilotPrompt('');
      setStatusNote(
        `${batch.summary} (${batch.commands.length} DSL command(s) atomically${cloudUser ? ' via Cloud AI' : ''}).`,
      );
    } else {
      setStatusNote(`AI Copilot error: ${res.error}`);
    }
  };

  const handleCloudSignIn = async () => {
    const res = await cloudClientRef.current.signIn('creator@editgo.app', 'google', 'pro');
    if (res.ok && res.data?.user) {
      setCloudUser(res.data.user);
      setStatusNote(`Signed in as ${res.data.user.email} (Pro • ${res.data.user.credits} credits).`);
    } else {
      setStatusNote('Cloud API unreachable (start services/api on :8787).');
    }
  };

  const handleCloudSync = async () => {
    if (!cloudUser) {
      await handleCloudSignIn();
      return;
    }
    const snap = sessionRef.current.snapshot();
    const res = await cloudClientRef.current.syncProject(snap.projectId, snap, cloudSyncedRev);
    if (res.status === 409 && res.data?.serverTimeline) {
      setSyncConflict({
        serverRevision: res.data.serverRevision ?? 1,
        serverTimeline: res.data.serverTimeline as TimelineDoc,
      });
      setStatusNote(`Sync conflict detected (server rev #${res.data.serverRevision}). Choose resolution.`);
      return;
    }
    if (res.ok && typeof res.data?.revision === 'number') {
      setCloudSyncedRev(res.data.revision);
      setStatusNote(`Cloud Sync OK (server rev #${res.data.revision}).`);
    } else {
      setStatusNote(`Cloud Sync error: ${res.data?.error || res.status}`);
    }
  };

  const handleCloudWhisperCaptions = async (lang: 'en' | 'bn') => {
    const pcm = audioPcmRef.current;
    if (!pcm || !cloudUser) return;
    setStatusNote(`Uploading audio-only stream for Cloud Whisper (${lang.toUpperCase()})...`);
    const res = await cloudClientRef.current.submitAudioAiJob({
      taskType: 'whisper_captions',
      language: lang,
      left48k: pcm.left,
      right48k: pcm.right,
    });
    if (!res.ok) {
      setStatusNote(`Cloud Whisper error: ${res.status}`);
      return;
    }
    const result = res.data.job.result as {
      captions?: Array<{ startUs: number; durationUs: number; text: string }>;
    };
    const captions = result?.captions ?? [];
    sessionRef.current.applyEdit((draft) => {
      let txtTrack = draft.tracks.find((t) => t.kind === 'text');
      if (!txtTrack) {
        txtTrack = { id: 'trk_txt1', kind: 'text', isMagnetic: false, clips: [] };
        draft.tracks.push(txtTrack);
      }
      txtTrack.clips = captions.map((c, idx) => ({
        id: `wcap_${idx + 1}`,
        assetId: '',
        startUs: c.startUs,
        durationUs: c.durationUs,
        sourceInUs: 0,
        sourceOutUs: c.durationUs,
        speed: 1,
        effects: [],
        textStyle: {
          text: c.text,
          fontSize: 52,
          color: '#fde047',
          strokeColor: '#000000',
          pillBg: 'rgba(15, 23, 42, 0.85)',
        },
        keyframes: { posY: [{ timeUs: 0, value: -0.68 }] },
      }));
    });
    setCloudUser((u) => (u ? { ...u, credits: res.data.creditsRemaining } : u));
    syncUiFromSession(true);
    scheduleScrub(playheadRef.current);
    setStatusNote(
      `Cloud Whisper (${lang.toUpperCase()}) generated ${captions.length} captions (${res.data.job.cacheHit ? 'SHA-256 cache hit: 0 credits' : `${res.data.job.creditsCharged} credits`}).`,
    );
  };

  const handleExportEditgoBundle = () => {
    const snap = sessionRef.current.snapshot();
    const manifest = {
      format: 'editgo-bundle-v1',
      exportedAt: new Date().toISOString(),
      timeline: snap,
    };
    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${snap.projectId}.editgo`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusNote(`Exported sanitized .editgo project manifest (${snap.projectId}.editgo).`);
  };

  const handleImportEditgoBundle = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as { timeline?: TimelineDoc };
      const tl = parsed.timeline ?? (parsed as unknown as TimelineDoc);
      const check = validateTimeline(tl, { strictBundleUris: true });
      if (!check.ok) {
        setStatusNote(`Rejected unsafe .editgo bundle: ${check.errors.join('; ')}`);
        return;
      }
      sessionRef.current.replaceTimeline(tl);
      syncUiFromSession(true);
      setStatusNote(`Imported sanitized .editgo bundle (${tl.projectId}).`);
    } catch (err) {
      setStatusNote(`Invalid .editgo file: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const decodeFrameForClip = async (clipId: string): Promise<VideoFrame | null> => {
    const snap = sessionRef.current.snapshot();
    const found = findClipInTimeline(snap, clipId);
    if (!found) return null;
    const trackData =
      proxyTracksRef.current.get(found.clip.assetId) ??
      assetTracksRef.current.get(found.clip.assetId);
    if (!trackData) return null;
    const localUs = Math.max(0, Math.min(found.clip.durationUs, playheadRef.current - found.clip.startUs));
    const srcUs = found.clip.sourceInUs + Math.round(localUs * (found.clip.speed || 1));
    return decoderPoolRef.current
      .get(`analysis:${found.clip.assetId}`)
      .decodeAt(trackData, srcUs);
  };

  const handleSetColorReference = async () => {
    const snap = sessionRef.current.snapshot();
    const targetId = selectedClipId ?? snap.tracks[0]?.clips[0]?.id;
    if (!targetId) return;
    const frame = await decodeFrameForClip(targetId);
    if (!frame) {
      setStatusNote('Unable to decode frame for Color Reference.');
      return;
    }
    try {
      const stats = await analyzeVideoFrameColorStats(frame);
      setColorRefStats({ label: `${targetId} @ ${(playheadRef.current / 1_000_000).toFixed(2)}s`, stats });
      setStatusNote(
        `Captured Color Reference from ${targetId} (Luma ${(stats.meanLuma * 100).toFixed(0)}%, Warmth ${stats.warmth.toFixed(2)}).`,
      );
    } finally {
      frame.close();
    }
  };

  const handleAutoMatchShotColor = async () => {
    if (!colorRefStats) return;
    const snap = sessionRef.current.snapshot();
    const targetId = selectedClipId ?? snap.tracks[0]?.clips[0]?.id;
    if (!targetId) return;
    const frame = await decodeFrameForClip(targetId);
    if (!frame) {
      setStatusNote('Unable to decode target clip frame for Color Match.');
      return;
    }
    try {
      const targetStats = await analyzeVideoFrameColorStats(frame);
      const grade = computeColorMatchGrade(targetStats, colorRefStats.stats);
      const batch = {
        transactionId: `tx_cmatch_${Date.now()}`,
        summary: `AI Shot Color Match (${targetId} -> ${colorRefStats.label})`,
        commands: [{ op: 'apply_color_grade', clipId: targetId, ...grade }],
      };
      sessionRef.current.applyEdit((draft) => {
        const found = findClipInTimeline(draft, targetId);
        if (found) found.clip.colorGrade = grade;
      });
      if (wasmRef.current) {
        wasmRef.current.applyDslJson(JSON.stringify(batch));
      }
      syncUiFromSession(false);
      scheduleScrub(playheadRef.current);
      setStatusNote(
        `Matched ${targetId} to ${colorRefStats.label} (Exp ${grade.exposure}, Con ${grade.contrast}, Temp ${grade.temperature}).`,
      );
    } finally {
      frame.close();
    }
  };

  const handleMulticamSync = (mode: 'split' | 'active_speaker') => {
    const videoAssets = mediaBin.filter((a) => a.spec.type === 'video').slice(0, 3);
    if (videoAssets.length < 2) {
      setStatusNote('Import or load at least 2 video clips to run Multi-Cam Audio Sync.');
      return;
    }
    const angles = videoAssets.map((item) => ({
      assetId: item.id,
      label: item.name,
      durationUs: item.spec.durationUs,
      pcm: assetAudioPcmsRef.current.get(item.id) ?? generateSynthetic48kAudio(item.spec.durationUs),
    }));
    const matches = alignMulticamAngles(angles);

    sessionRef.current.applyEdit((draft) => {
      const mainTrk = draft.tracks.find((t) => t.kind === 'video');
      const pipTrk = draft.tracks.find((t) => t.kind === 'overlay');
      if (!mainTrk) return;

      if (mode === 'split') {
        const layout = buildMulticamSplitScreenLayout(angles, matches);
        mainTrk.clips = layout.mainClips;
        if (pipTrk) pipTrk.clips = layout.overlayClips;
        mainTrk.transitions = [];
      } else {
        mainTrk.clips = buildMulticamActiveSpeakerClips(angles, matches);
        if (pipTrk) pipTrk.clips = [];
        mainTrk.transitions = [];
      }
    });

    const firstId = sessionRef.current.snapshot().tracks[0]?.clips[0]?.id ?? null;
    if (firstId) setSelectedClipId(firstId);
    syncUiFromSession(true);
    scheduleScrub(0);
    const offsetSummary = matches
      .slice(1)
      .map((m) => `${m.assetId}: ${m.offsetUs >= 0 ? '+' : ''}${(m.offsetUs / 1000).toFixed(1)}ms (${Math.round(m.confidence * 100)}%)`)
      .join(', ');
    setStatusNote(
      `Multi-Cam ${mode === 'split' ? 'Split-Screen' : 'Active-Speaker'} synced (${offsetSummary}).`,
    );
  };

  const handleCreateReviewLink = async (passcode: string, expiresInHours: number) => {
    const snap = sessionRef.current.snapshot();
    const res = await cloudClientRef.current.createReviewLink({
      projectId: snap.projectId,
      title: snap.title,
      durationUs: getTimelineDurationUs(snap),
      canvas: snap.canvas,
      passcode: passcode || undefined,
      expiresInHours,
      markers: snap.reviewMarkers ?? [],
    });
    if (res.ok && res.data) {
      setActiveReviewLink({
        reviewId: res.data.reviewId,
        sharePath: res.data.sharePath,
        expiresAt: res.data.expiresAt,
        hasPasscode: res.data.hasPasscode,
      });
      setReviewPasscode(passcode);
      setStatusNote(`Created Client Review link (${res.data.reviewId}).`);
    } else {
      setStatusNote(`Review link error: ${res.status}`);
    }
  };

  const handleUnlockReview = async (passcode: string) => {
    if (!activeReviewLink) return;
    const res = await cloudClientRef.current.getReviewLink(activeReviewLink.reviewId, passcode);
    if (res.ok && res.data) {
      setReviewPasscode(passcode);
      setReviewPasscodeRequired(false);
      sessionRef.current.applyEdit((draft) => {
        draft.reviewMarkers = res.data.markers;
      });
      syncUiFromSession(false);
      setStatusNote('Unlocked Client Review cut.');
    } else {
      setStatusNote('Invalid review passcode.');
    }
  };

  const handleAddReviewMarker = async (author: string, comment: string) => {
    const timeUs = playheadRef.current;
    if (activeReviewLink) {
      const res = await cloudClientRef.current.addReviewMarker(
        activeReviewLink.reviewId,
        { timeUs, author, comment },
        reviewPasscode,
      );
      if (res.ok && res.data?.markers) {
        sessionRef.current.applyEdit((draft) => {
          draft.reviewMarkers = res.data.markers;
        });
        syncUiFromSession(true);
        setStatusNote(`Pinned review marker @ ${(timeUs / 1_000_000).toFixed(2)}s.`);
        return;
      }
    }

    const marker = {
      id: `rev_${Date.now() % 100000}`,
      timeUs,
      author,
      comment,
      resolved: false,
      createdAt: new Date().toISOString(),
    };
    sessionRef.current.applyEdit((draft) => {
      draft.reviewMarkers = [...(draft.reviewMarkers ?? []), marker];
    });
    syncUiFromSession(true);
    setStatusNote(`Pinned local review marker @ ${(timeUs / 1_000_000).toFixed(2)}s.`);
  };

  const handleResolveReviewMarker = async (markerId: string, resolved: boolean) => {
    if (activeReviewLink && cloudUser) {
      await cloudClientRef.current.resolveReviewMarker(activeReviewLink.reviewId, markerId, resolved);
    }
    sessionRef.current.applyEdit((draft) => {
      draft.reviewMarkers = (draft.reviewMarkers ?? []).map((m) =>
        m.id === markerId ? { ...m, resolved } : m,
      );
    });
    syncUiFromSession(true);
  };

  const handleSyncReviewMarkers = async () => {
    if (!activeReviewLink) return;
    const res = await cloudClientRef.current.getReviewLink(activeReviewLink.reviewId, reviewPasscode);
    if (res.ok && res.data) {
      sessionRef.current.applyEdit((draft) => {
        draft.reviewMarkers = res.data.markers;
      });
      syncUiFromSession(true);
      setStatusNote(`Synced ${res.data.markers.length} review marker(s) from cloud.`);
    }
  };

  // --- CapCut Studio Features: Templates, AI Quick Edit, VFX, Stickers, SFX, Freeze, Auto-Reframe, Text-Based Edit ---

  const handleApplyTemplate = (templateId: string) => {
    const tpl = CREATOR_TEMPLATE_CARDS.find((t) => t.id === templateId);
    if (!tpl) return;
    const dims = ASPECT_DIMENSIONS[tpl.aspect];
    setAspectPreset(tpl.aspect);
    const pcm = audioPcmRef.current;

    sessionRef.current.applyEdit((draft) => {
      draft.canvas.width = dims.width;
      draft.canvas.height = dims.height;
      const mainTrack = draft.tracks.find((t) => t.kind === 'video');
      if (mainTrack) {
        for (const c of mainTrack.clips) {
          c.speedCurvePreset = tpl.speedCurvePreset;
          c.speedCurve = SPEED_CURVE_PRESETS[tpl.speedCurvePreset];
          c.videoEffect = { type: tpl.videoEffect, intensity: 0.55 };
          const lutFx = c.effects.find((f) => f.type === 'lut');
          if (lutFx) lutFx.intensity = tpl.lutIntensity;
          else c.effects.push({ type: 'lut', id: 'warm_cinema_01', intensity: tpl.lutIntensity });
          if (tpl.aspect === '9:16') {
            setClipScalarProp(c, 'scale', 1.45);
          }
        }
      }
      if (pcm) {
        draft.beatMarkersUs = detectAudioBeatsUs(pcm, 350);
        const segs = generateTimedCaptionsFromAudio(pcm);
        let txtTrack = draft.tracks.find((t) => t.kind === 'text');
        if (!txtTrack) {
          txtTrack = { id: 'trk_txt1', kind: 'text', isMagnetic: false, clips: [] };
          draft.tracks.push(txtTrack);
        }
        txtTrack.clips = segs.map((s, i) => ({
          id: `cap_${i + 1}`,
          assetId: '',
          startUs: s.startUs,
          durationUs: s.durationUs,
          sourceInUs: 0,
          sourceOutUs: s.durationUs,
          speed: 1,
          effects: [],
          textStyle: {
            text: s.text,
            fontSize: 52,
            color: '#fde047',
            strokeColor: '#000000',
            pillBg: 'rgba(15, 23, 42, 0.85)',
          },
          keyframes: { posY: [{ timeUs: 0, value: -0.68 }] },
        }));
      }
    });
    syncUiFromSession(true);
    scheduleScrub(playheadRef.current);
    setStatusNote(`Applied template "${tpl.title}" (${tpl.aspect}, ${tpl.speedCurvePreset} ramp).`);
  };

  const handleAiQuickEdit = () => {
    handleApplyTemplate('tpl_viral_reels');
    if (audioPcmRef.current) {
      const kfs = generateAudioDuckingKeyframes(audioPcmRef.current, 0.3, 180_000);
      sessionRef.current.applyEdit((draft) => {
        const aud = draft.tracks.find((t) => t.kind === 'audio');
        if (aud?.clips[0]) {
          aud.clips[0].keyframes.volume = kfs.map((k) => ({
            timeUs: k.timeUs,
            value: k.value,
            easing: { type: 'ease_in_out' },
          }));
        }
      });
      syncUiFromSession(false);
    }
    setStatusNote('⚡ AI Quick Edit complete: 9:16 Reels + Warm Cinema + Light Leak + Beat Sync + Captions + Ducking.');
  };

  const handleApplyVideoEffect = (effect: VideoEffectKind, intensity: number) => {
    const snap = sessionRef.current.snapshot();
    const targetId = selectedClipId ?? snap.tracks[0]?.clips[0]?.id;
    if (!targetId) return;
    sessionRef.current.applyEdit((draft) => {
      const found = findClipInTimeline(draft, targetId);
      if (found) {
        found.clip.videoEffect = { type: effect, intensity };
      }
    });
    syncUiFromSession(false);
    scheduleScrub(playheadRef.current);
    setStatusNote(`Applied GPU Effect "${effect}" (${Math.round(intensity * 100)}%) to ${targetId}.`);
  };

  const handleAddSticker = (emoji: string, label: string) => {
    const atUs = playheadRef.current;
    const durUs = 1_800_000;
    let createdId = '';
    sessionRef.current.applyEdit((draft) => {
      let stkTrack = draft.tracks.find((t) => t.kind === 'sticker');
      if (!stkTrack) {
        stkTrack = { id: 'trk_stk1', kind: 'sticker', isMagnetic: false, clips: [] };
        const audIdx = draft.tracks.findIndex((t) => t.kind === 'audio');
        if (audIdx >= 0) draft.tracks.splice(audIdx, 0, stkTrack);
        else draft.tracks.push(stkTrack);
      }
      createdId = `stk_${stkTrack.clips.length + 1}`;
      stkTrack.clips.push({
        id: createdId,
        assetId: '',
        startUs: atUs,
        durationUs: durUs,
        sourceInUs: 0,
        sourceOutUs: durUs,
        speed: 1,
        effects: [],
        stickerStyle: { emoji, label, size: 120 },
        keyframes: {
          scale: [{ timeUs: 0, value: 0.45 }],
          posX: [{ timeUs: 0, value: 0.0 }],
          posY: [{ timeUs: 0, value: 0.35 }],
        },
      });
    });
    if (createdId) setSelectedClipId(createdId);
    syncUiFromSession(true);
    scheduleScrub(atUs);
    setStatusNote(`Added animated sticker ${emoji} ${label} at ${(atUs / 1_000_000).toFixed(2)}s.`);
  };

  const handleAddSfx = async (sfxId: SfxPresetItem['id'], title: string) => {
    const atUs = playheadRef.current;
    const sfxPcm = synthesizeSfx48k(sfxId);
    const mixed = mixSfxIntoMasterPcm(audioPcmRef.current, sfxPcm, atUs, 0.85);
    audioPcmRef.current = mixed;
    await audioEngineRef.current.init();
    audioEngineRef.current.loadPcm(mixed);
    setWaveformPeaks(computeWaveformPeaks(mixed));

    sessionRef.current.applyEdit((draft) => {
      draft.assets[`asset_${sfxId}`] = {
        type: 'audio',
        sourceUri: `audio/${sfxId}_48k.pcm`,
        sha256: sfxId,
        durationUs: sfxPcm.durationUs,
        width: 0,
        height: 0,
        rotationDeg: 0,
        isVfr: false,
        colorTransfer: 'none',
      };
      const aud = draft.tracks.find((t) => t.kind === 'audio');
      if (aud) {
        aud.clips.push({
          id: `sfx_${Date.now() % 10000}`,
          assetId: `asset_${sfxId}`,
          startUs: atUs,
          durationUs: sfxPcm.durationUs,
          sourceInUs: 0,
          sourceOutUs: sfxPcm.durationUs,
          speed: 1,
          effects: [],
          keyframes: {},
        });
      }
    });
    syncUiFromSession(true);
    setStatusNote(`Mixed copyright-safe "${title}" onto 48kHz audio bus at ${(atUs / 1_000_000).toFixed(2)}s.`);
  };

  const handleSpeedCurveChange = (preset: SpeedCurvePreset) => {
    const snap = sessionRef.current.snapshot();
    const targetId = selectedClipId ?? snap.tracks[0]?.clips[0]?.id;
    if (!targetId) return;
    sessionRef.current.applyEdit((draft) => {
      const found = findClipInTimeline(draft, targetId);
      if (found) {
        found.clip.speedCurvePreset = preset;
        found.clip.speedCurve = SPEED_CURVE_PRESETS[preset];
      }
    });
    syncUiFromSession(false);
    scheduleScrub(playheadRef.current);
    setStatusNote(`Applied "${preset}" 6-point Speed Ramp Curve to ${targetId}.`);
  };

  const handleFreezeFrame = () => {
    const atUs = playheadRef.current;
    const snap = sessionRef.current.snapshot();
    const mainTrack = snap.tracks.find((t) => t.kind === 'video');
    if (!mainTrack) return;
    const target =
      mainTrack.clips.find((c) => atUs >= c.startUs && atUs < c.startUs + c.durationUs) ??
      mainTrack.clips[0];
    if (!target) return;

    const freezeDurUs = 1_500_000;
    const localUs = Math.max(0, Math.min(target.durationUs, atUs - target.startUs));
    const evalState = evaluateTimelineAt(snap, atUs);
    const matchedEval = evalState.visualLayers.find((l) => l.clip.id === target.id);
    const freezeSrcUs = matchedEval?.sourcePtsUs ?? target.sourceInUs + localUs;

    sessionRef.current.applyEdit((draft) => {
      const tr = draft.tracks.find((t) => t.kind === 'video');
      if (!tr) return;
      const idx = tr.clips.findIndex((c) => c.id === target.id);
      if (idx === -1) return;
      const clip = tr.clips[idx];
      const leftDur = Math.max(200_000, localUs);
      const rightDur = Math.max(200_000, clip.durationUs - localUs);
      const splitSrc = clip.sourceInUs + Math.round(leftDur * (clip.speed || 1));

      const leftPart = {
        ...structuredClone(clip),
        durationUs: leftDur,
        sourceOutUs: splitSrc,
      };
      const freezeClip = {
        ...structuredClone(clip),
        id: `${clip.id}_freeze`,
        startUs: clip.startUs + leftDur,
        durationUs: freezeDurUs,
        sourceInUs: freezeSrcUs,
        sourceOutUs: freezeSrcUs + freezeDurUs,
        freezePtsUs: freezeSrcUs,
      };
      const rightPart = {
        ...structuredClone(clip),
        id: `${clip.id}_after`,
        startUs: clip.startUs + leftDur + freezeDurUs,
        durationUs: rightDur,
        sourceInUs: splitSrc,
      };

      tr.clips.splice(idx, 1, leftPart, freezeClip, rightPart);
      repackMagneticTrack(tr);
    });
    syncUiFromSession(true);
    scheduleScrub(atUs);
    setStatusNote(`Inserted 1.50s Freeze Frame at ${(atUs / 1_000_000).toFixed(2)}s.`);
  };

  const handleAutoReframe = async () => {
    const dims = ASPECT_DIMENSIONS['9:16'];
    setAspectPreset('9:16');
    const snap = sessionRef.current.snapshot();
    const targetId = selectedClipId ?? snap.tracks[0]?.clips[0]?.id;

    // Gentle framing zoom so 16:9 fills 9:16 canvas cleanly
    sessionRef.current.applyEdit((draft) => {
      draft.canvas.width = dims.width;
      draft.canvas.height = dims.height;
      if (targetId) {
        const found = findClipInTimeline(draft, targetId);
        if (found) {
          setClipScalarProp(found.clip, 'scale', 1.78);
          setClipScalarProp(found.clip, 'posX', 0.0);
          setClipScalarProp(found.clip, 'posY', 0.0);
        }
      }
    });
    syncUiFromSession(true);
    scheduleScrub(playheadRef.current);
    setStatusNote('🎯 AI Auto-Reframe converted canvas to 9:16 Vertical (1.78x subject fill).');
  };

  const handleTextBasedCut = (captionClipId: string) => {
    const snap = sessionRef.current.snapshot();
    const txtTrack = snap.tracks.find((t) => t.kind === 'text');
    const cap = txtTrack?.clips.find((c) => c.id === captionClipId);
    if (!cap) return;
    const cutStart = cap.startUs;
    const cutEnd = cap.startUs + cap.durationUs;
    const cutDur = cap.durationUs;

    sessionRef.current.applyEdit((draft) => {
      // Remove caption and shift later captions earlier
      const tt = draft.tracks.find((t) => t.kind === 'text');
      if (tt) {
        tt.clips = tt.clips
          .filter((c) => c.id !== captionClipId)
          .map((c) => (c.startUs >= cutEnd ? { ...c, startUs: c.startUs - cutDur } : c));
      }
      // Trim matching spoken time window out of main video track
      const vt = draft.tracks.find((t) => t.kind === 'video');
      if (vt) {
        const nextClips = [];
        for (const c of vt.clips) {
          const cEnd = c.startUs + c.durationUs;
          if (cEnd <= cutStart || c.startUs >= cutEnd) {
            nextClips.push(c);
          } else {
            if (cutStart - c.startUs >= 150_000) {
              const dL = cutStart - c.startUs;
              nextClips.push({
                ...structuredClone(c),
                id: `${c.id}_tl`,
                durationUs: dL,
                sourceOutUs: c.sourceInUs + Math.round(dL * (c.speed || 1)),
              });
            }
            if (cEnd - cutEnd >= 150_000) {
              const dR = cEnd - cutEnd;
              const skipSrc = Math.round((cutEnd - c.startUs) * (c.speed || 1));
              nextClips.push({
                ...structuredClone(c),
                id: `${c.id}_tr`,
                durationUs: dR,
                sourceInUs: c.sourceInUs + skipSrc,
              });
            }
          }
        }
        vt.clips = nextClips;
        repackMagneticTrack(vt);
      }
    });
    syncUiFromSession(true);
    scheduleScrub(Math.min(cutStart, getTimelineDurationUs(sessionRef.current.snapshot())));
    setStatusNote(`📝 Text-Based Edit cut "${cap.textStyle?.text || captionClipId}" and rippled timeline.`);
  };

  const handleRunBenchmark = async () => {
    const firstClip = timeline.tracks[0]?.clips[0];
    const mainTrack = firstClip ? assetTracksRef.current.get(firstClip.assetId) : null;
    const comp = compositorRef.current;
    if (!firstClip || !mainTrack || !comp) return;
    setIsPlaying(false);
    setBusyMessage('Running 20-point Phase 0/1 Scrub & GPU Benchmark...');
    try {
      const durationUs = getTimelineDurationUs(sessionRef.current.snapshot());
      const keySeekTimes: number[] = [];
      const exactSeekTimes: number[] = [];
      const gpuTimes: number[] = [];

      for (let i = 0; i < 20; i++) {
        const ptsUs = Math.round(((i * 0.6180339887) % 1) * Math.max(1, firstClip.durationUs - 50_000));
        const t0 = performance.now();
        const f = await decoderPoolRef.current.get('bench:main').decodeAt(mainTrack, ptsUs, true);
        keySeekTimes.push(performance.now() - t0);
        f?.close();
      }

      for (let i = 0; i < 20; i++) {
        const ptsUs = Math.round(((i * 0.6180339887) % 1) * Math.max(1, durationUs - 50_000));
        const t0 = performance.now();
        const evalState = evaluateTimelineAt(sessionRef.current.snapshot(), ptsUs);
        const decoded = await Promise.all(
          evalState.visualLayers.map(async (layerEval) => {
            const trData = assetTracksRef.current.get(layerEval.clip.assetId);
            if (!trData) return null;
            const frame = await decoderPoolRef.current
              .get(`${layerEval.trackId}:${layerEval.clip.assetId}`)
              .decodeAt(trData, layerEval.sourcePtsUs);
            return frame ? { frame, layerEval } : null;
          }),
        );
        exactSeekTimes.push(performance.now() - t0);
        const layers: LayerRenderInput[] = decoded
          .filter((x): x is NonNullable<typeof x> => Boolean(x))
          .map(({ frame, layerEval }) => ({
            frame,
            lutIntensity: layerEval.lutIntensity,
            scale: layerEval.scale,
            posX: layerEval.posX,
            posY: layerEval.posY,
            opacity: layerEval.opacity,
          }));
        if (layers.length > 0) gpuTimes.push(comp.renderLayers(layers));
      }

      const keyframeSeekMs = Number((keySeekTimes.reduce((a, b) => a + b, 0) / keySeekTimes.length).toFixed(2));
      const avgSeekMs = Number((exactSeekTimes.reduce((a, b) => a + b, 0) / exactSeekTimes.length).toFixed(2));
      const maxSeekMs = Number(Math.max(...exactSeekTimes).toFixed(2));
      const avgGpuMs = Number((gpuTimes.reduce((a, b) => a + b, 0) / Math.max(1, gpuTimes.length)).toFixed(2));
      const passed = keyframeSeekMs < 16.0 && avgGpuMs < 8.0;

      setBenchmark({ keyframeSeekMs, avgSeekMs, maxSeekMs, avgGpuMs, passed });
      setStatusNote(
        `Benchmark ${passed ? 'PASS' : 'MEASURED'}: Keyframe ${keyframeSeekMs}ms, Exact ${avgSeekMs}ms, GPU ${avgGpuMs}ms`,
      );
    } finally {
      setBusyMessage(null);
    }
  };

  const handleExportWorker = () => {
    const snap = sessionRef.current.snapshot();
    if (getTimelineDurationUs(snap) <= 0) return;
    if (exportUrl) {
      URL.revokeObjectURL(exportUrl);
      setExportUrl(null);
    }
    setExportProgress(0);
    setStatusNote(
      `Exporting ${snap.canvas.width}x${snap.canvas.height} @ ${snap.canvas.fps}fps MP4 in Worker...`,
    );

    const assetsPayload: Record<
      string,
      { videoConfig: VideoDecoderConfig; samples: DemuxedMp4Track['samples'] }
    > = {};
    for (const [id, track] of assetTracksRef.current.entries()) {
      assetsPayload[id] = { videoConfig: track.videoConfig, samples: track.samples };
    }

    const worker = new Worker(new URL('../workers/export.worker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (ev) => {
      const msg = ev.data;
      if (msg.type === 'progress') {
        setExportProgress(msg.progress);
      } else if (msg.type === 'done') {
        const blob = new Blob([msg.buffer], { type: 'video/mp4' });
        setExportUrl(URL.createObjectURL(blob));
        setExportProgress(null);
        setStatusNote(
          `Export complete (${(blob.size / (1024 * 1024)).toFixed(2)} MB, ${String(msg.backend).toUpperCase()}, audio: ${msg.audioCodec})`,
        );
        worker.terminate();
      } else if (msg.type === 'error') {
        setExportProgress(null);
        setStatusNote(`Worker export error: ${msg.message}`);
        worker.terminate();
      }
    };

    const pcm = audioPcmRef.current;
    worker.postMessage({
      type: 'export',
      timeline: snap,
      assets: assetsPayload,
      audioPcm: pcm ? { left: pcm.left, right: pcm.right, sampleRate: 48000 } : null,
      customLut: customLutRef.current,
      exportWidth: snap.canvas.width,
      exportHeight: snap.canvas.height,
      exportFps: snap.canvas.fps,
    });
  };

  const selectedFound = selectedClipId ? findClipInTimeline(timeline, selectedClipId) : null;
  const durationUs = getTimelineDurationUs(timeline);
  const hasDecodeReadyClips =
    durationUs > 0 &&
    timeline.tracks.some((t) =>
      t.clips.some(
        (c) => assetTracksRef.current.has(c.assetId) || proxyTracksRef.current.has(c.assetId),
      ),
    );

  return (
    <div
      className="studio-shell"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void handleImportFiles(e.dataTransfer.files);
      }}
    >
      <header className="topbar">
        <div className="brand">
          <span className="brand-logo" aria-hidden="true">E</span>
          <span className="brand-title">EditGo</span>
          <span className="brand-sub">Studio</span>
        </div>

        <form className="copilot-form" onSubmit={handleCopilotSubmit}>
          <span aria-hidden="true" style={{ fontSize: 13 }}>✨</span>
          <input
            className="copilot-input"
            placeholder='Ask AI: "warm cinema", "speed 1.5x", "split"...'
            value={copilotPrompt}
            onChange={(e) => setCopilotPrompt(e.target.value)}
          />
          <button type="submit" className="warm mini-btn pill-cta" disabled={!hasDecodeReadyClips}>
            Apply AI
          </button>
        </form>

        <div className="actions">
          <button
            onClick={() => void handleCloudSignIn()}
            title="Cloud Account & AI Credits"
          >
            {cloudUser ? `☁ ${cloudUser.credits} cr` : 'Sign In'}
          </button>

          <button
            onClick={() => void handleCloudSync()}
            title="Sync Project to Cloud"
          >
            {cloudSyncedRev > 0 ? `Synced #${cloudSyncedRev}` : 'Sync'}
          </button>

          <button
            className={reviewOpen ? 'warm' : ''}
            onClick={() => {
              setIsGuestReview(false);
              setReviewOpen(true);
            }}
            title="Client Review & Feedback Markers"
          >
            Review {(timeline.reviewMarkers?.length ?? 0) > 0 ? `(${timeline.reviewMarkers!.length})` : ''}
          </button>

          <span className="topbar-divider" aria-hidden="true" />

          <select
            aria-label="Canvas Aspect Ratio"
            value={aspectPreset}
            onChange={(e) => handleAspectChange(e.target.value as AspectPreset)}
          >
            <option value="16:9">16:9 Wide</option>
            <option value="9:16">9:16 Reels</option>
            <option value="1:1">1:1 Square</option>
            <option value="4:3">4:3 Classic</option>
          </select>

          <button
            onClick={() => {
              if (sessionRef.current.undo()) {
                syncUiFromSession(true);
                scheduleScrub(playheadRef.current);
              }
            }}
            disabled={sessionRef.current.undoCount() === 0}
            title="Undo (Ctrl+Z)"
          >
            ↶ {sessionRef.current.undoCount() > 0 ? sessionRef.current.undoCount() : ''}
          </button>

          <button
            onClick={() => {
              if (sessionRef.current.redo()) {
                syncUiFromSession(true);
                scheduleScrub(playheadRef.current);
              }
            }}
            disabled={sessionRef.current.redoCount() === 0}
            title="Redo (Ctrl+Shift+Z)"
          >
            ↷ {sessionRef.current.redoCount() > 0 ? sessionRef.current.redoCount() : ''}
          </button>

          <button
            className="primary pill-cta"
            onClick={handleExportWorker}
            disabled={!hasDecodeReadyClips || exportProgress !== null}
          >
            {exportProgress !== null
              ? `Exporting ${Math.round(exportProgress * 100)}%`
              : 'Export MP4'}
          </button>
        </div>
      </header>

      <div className="nle-workspace">
        <MediaBin
          assets={mediaBin}
          busyMessage={busyMessage}
          webcodecsOk={Boolean(caps?.webcodecs)}
          hasClips={hasDecodeReadyClips}
          activeEffect={selectedFound?.clip.videoEffect?.type ?? DEFAULT_VIDEO_EFFECT.type}
          activeEffectIntensity={
            selectedFound?.clip.videoEffect?.intensity ?? DEFAULT_VIDEO_EFFECT.intensity
          }
          onGenerateBundle={handleGenerateMultiTrackBundle}
          onImportFiles={(files) => void handleImportFiles(files)}
          onRelinkFiles={(files) => void handleRelinkFiles(files)}
          onAppendToTrack={handleAppendFromBin}
          onAiQuickEdit={handleAiQuickEdit}
          onApplyTemplate={handleApplyTemplate}
          onApplyVideoEffect={handleApplyVideoEffect}
          onAddSticker={handleAddSticker}
          onAddSfx={(sfxId, title) => void handleAddSfx(sfxId, title)}
        />

        <PreviewMonitor
          canvasRef={canvasRef}
          scopeCanvasRef={scopeCanvasRef}
          canvasWidth={timeline.canvas.width}
          canvasHeight={timeline.canvas.height}
          hasClips={hasDecodeReadyClips}
          busyMessage={busyMessage}
          safeZoneOn={safeZoneOn}
          scopesOn={scopesOn}
          scopeMode={scopeMode}
          isPlaying={isPlaying}
          shuttleRate={shuttleRate}
          playheadUs={playheadUs}
          durationUs={durationUs}
          telemetry={telemetry}
          caps={caps}
          onTogglePlay={() => {
            setShuttleRate(1);
            setIsPlaying((p) => !p);
          }}
          onStepFrame={handleStepFrame}
          onShuttle={handleShuttle}
          onToggleSafeZone={() => setSafeZoneOn((s) => !s)}
          onToggleScopes={() => setScopesOn((s) => !s)}
          onChangeScopeMode={setScopeMode}
        />

        <InspectorPanel
          selectedClip={selectedFound?.clip ?? null}
          selectedTrackKind={selectedFound?.track.kind ?? null}
          playheadUs={playheadUs}
          timeline={timeline}
          busyMessage={busyMessage}
          exportUrl={exportUrl}
          benchmark={benchmark}
          audioMuted={audioMuted}
          customLutName={customLutName}
          easingKind={easingKind}
          onChangeEasingKind={setEasingKind}
          onToggleAudioMute={() => setAudioMuted((m) => !m)}
          onTransformChange={(prop, val) => {
            if (!selectedFound) return;
            sessionRef.current.beginGesture();
            sessionRef.current.updateGesturePreview((draft) => {
              const found = findClipInTimeline(draft, selectedFound.clip.id);
              if (found) {
                const localUs = Math.max(0, playheadRef.current - found.clip.startUs);
                setClipScalarProp(found.clip, prop, val, localUs, easingKind);
              }
            });
            setTimeline(sessionRef.current.snapshot());
            scheduleScrub(playheadRef.current);
          }}
          onTransformCommit={() => {
            sessionRef.current.commitGesture();
            syncUiFromSession(true);
          }}
          onToggleKeyframe={(prop, currentVal) => {
            if (!selectedFound) return;
            sessionRef.current.applyEdit((draft) => {
              const found = findClipInTimeline(draft, selectedFound.clip.id);
              if (found) {
                const localUs = Math.max(0, playheadRef.current - found.clip.startUs);
                toggleClipKeyframeAt(found.clip, prop, localUs, currentVal, easingKind);
              }
            });
            syncUiFromSession(true);
            scheduleScrub(playheadRef.current);
          }}
          onResetTransform={() => {
            if (!selectedFound) return;
            const isPip = selectedFound.track.kind === 'overlay';
            sessionRef.current.applyEdit((draft) => {
              const found = findClipInTimeline(draft, selectedFound.clip.id);
              if (!found) return;
              found.clip.keyframes = {};
              setClipScalarProp(found.clip, 'scale', isPip ? 0.34 : 1.0);
              setClipScalarProp(found.clip, 'posX', isPip ? 0.56 : 0.0);
              setClipScalarProp(found.clip, 'posY', isPip ? -0.52 : 0.0);
              setClipScalarProp(found.clip, 'rotation', 0.0);
              setClipScalarProp(found.clip, 'opacity', 1.0);
            });
            syncUiFromSession(true);
            scheduleScrub(playheadRef.current);
          }}
          onColorChange={(patch) => {
            if (!selectedFound) return;
            sessionRef.current.beginGesture();
            sessionRef.current.updateGesturePreview((draft) => {
              const found = findClipInTimeline(draft, selectedFound.clip.id);
              if (found) {
                found.clip.colorGrade = {
                  ...(found.clip.colorGrade ?? DEFAULT_COLOR_GRADE),
                  ...patch,
                };
              }
            });
            setTimeline(sessionRef.current.snapshot());
            scheduleScrub(playheadRef.current);
          }}
          onColorCommit={() => {
            sessionRef.current.commitGesture();
            syncUiFromSession(true);
          }}
          onHslChange={(channel, patch) => {
            if (!selectedFound) return;
            sessionRef.current.beginGesture();
            sessionRef.current.updateGesturePreview((draft) => {
              const found = findClipInTimeline(draft, selectedFound.clip.id);
              if (!found) return;
              const hsl = found.clip.hsl ?? createEmptyHsl();
              hsl[channel] = { ...(hsl[channel] ?? { hue: 0, sat: 0, lum: 0 }), ...patch };
              found.clip.hsl = hsl;
            });
            setTimeline(sessionRef.current.snapshot());
            scheduleScrub(playheadRef.current);
          }}
          onHslCommit={() => {
            sessionRef.current.commitGesture();
            syncUiFromSession(true);
          }}
          onLutChange={(val) => {
            if (!selectedFound) return;
            sessionRef.current.beginGesture();
            sessionRef.current.updateGesturePreview((draft) => {
              const found = findClipInTimeline(draft, selectedFound.clip.id);
              if (!found) return;
              const fx = found.clip.effects.find((e) => e.type === 'lut');
              if (fx) fx.intensity = val;
              else found.clip.effects.push({ type: 'lut', id: 'warm_cinema_01', intensity: val });
            });
            setTimeline(sessionRef.current.snapshot());
            scheduleScrub(playheadRef.current);
          }}
          onLutCommit={() => {
            sessionRef.current.commitGesture();
            syncUiFromSession(true);
          }}
          onUploadCubeLut={(f) => void handleUploadCubeLut(f)}
          onMaskChange={(patch) => {
            if (!selectedFound) return;
            sessionRef.current.applyEdit((draft) => {
              const found = findClipInTimeline(draft, selectedFound.clip.id);
              if (found) {
                found.clip.mask = { ...(found.clip.mask ?? DEFAULT_MASK), ...patch };
              }
            });
            syncUiFromSession(true);
            scheduleScrub(playheadRef.current);
          }}
          onChromaKeyChange={(patch) => {
            if (!selectedFound) return;
            sessionRef.current.applyEdit((draft) => {
              const found = findClipInTimeline(draft, selectedFound.clip.id);
              if (found) {
                found.clip.chromaKey = {
                  ...(found.clip.chromaKey ?? DEFAULT_CHROMA_KEY),
                  ...patch,
                };
              }
            });
            syncUiFromSession(true);
            scheduleScrub(playheadRef.current);
          }}
          onBlendModeChange={(mode) => {
            if (!selectedFound) return;
            sessionRef.current.applyEdit((draft) => {
              const found = findClipInTimeline(draft, selectedFound.clip.id);
              if (found) found.clip.blendMode = mode;
            });
            syncUiFromSession(true);
            scheduleScrub(playheadRef.current);
          }}
          onAutoCutoutChange={(patch) => {
            if (!selectedFound) return;
            sessionRef.current.applyEdit((draft) => {
              const found = findClipInTimeline(draft, selectedFound.clip.id);
              if (found) {
                found.clip.autoCutout = {
                  ...(found.clip.autoCutout ?? DEFAULT_AUTO_CUTOUT),
                  ...patch,
                };
              }
            });
            syncUiFromSession(false);
            scheduleScrub(playheadRef.current);
          }}
          onFaceRetouchChange={(val) => {
            if (!selectedFound) return;
            sessionRef.current.applyEdit((draft) => {
              const found = findClipInTimeline(draft, selectedFound.clip.id);
              if (found) found.clip.faceRetouch = val;
            });
            syncUiFromSession(false);
            scheduleScrub(playheadRef.current);
          }}
          onSpeedChange={(speed) => {
            if (!selectedFound) return;
            sessionRef.current.applyEdit((draft) => {
              const found = findClipInTimeline(draft, selectedFound.clip.id);
              if (found) found.clip.speed = speed;
            });
            syncUiFromSession(true);
            scheduleScrub(playheadRef.current);
          }}
          onSpeedCurveChange={handleSpeedCurveChange}
          onFreezeFrame={handleFreezeFrame}
          onAutoReframe={() => void handleAutoReframe()}
          onReverseToggle={() => {
            if (!selectedFound) return;
            sessionRef.current.applyEdit((draft) => {
              const found = findClipInTimeline(draft, selectedFound.clip.id);
              if (found) found.clip.reverse = !found.clip.reverse;
            });
            syncUiFromSession(true);
            scheduleScrub(playheadRef.current);
          }}
          onAddTextClip={handleAddTextClip}
          onUpdateTextStyle={(patch) => {
            if (!selectedFound) return;
            sessionRef.current.applyEdit((draft) => {
              const found = findClipInTimeline(draft, selectedFound.clip.id);
              if (found && found.clip.textStyle) {
                found.clip.textStyle = { ...found.clip.textStyle, ...patch };
              }
            });
            syncUiFromSession(true);
            scheduleScrub(playheadRef.current);
          }}
          onJumpToTimeUs={(tUs) => {
            setIsPlaying(false);
            scheduleScrub(tUs);
          }}
          onTextBasedCut={handleTextBasedCut}
          onDetectBeats={handleDetectBeats}
          onTrimSilenceVad={handleTrimSilenceVad}
          onAutoDuckAudio={handleAutoDuckAudio}
          onAutoCaptions={handleAutoCaptions}
          cloudSignedIn={Boolean(cloudUser)}
          onCloudWhisperCaptions={(lang) => void handleCloudWhisperCaptions(lang)}
          onExportEditgoBundle={handleExportEditgoBundle}
          onImportEditgoBundle={(f) => void handleImportEditgoBundle(f)}
          hasColorReference={Boolean(colorRefStats)}
          colorReferenceLabel={colorRefStats?.label ?? null}
          onSetColorReference={() => void handleSetColorReference()}
          onAutoMatchShotColor={() => void handleAutoMatchShotColor()}
          canMulticamSync={mediaBin.filter((a) => a.spec.type === 'video').length >= 2}
          onMulticamSync={handleMulticamSync}
          hasClips={hasDecodeReadyClips}
          onRunBenchmark={() => void handleRunBenchmark()}
        />
      </div>

      <TimelinePane
        timeline={timeline}
        playheadUs={playheadUs}
        durationUs={durationUs}
        selectedClipId={selectedClipId}
        waveformPeaks={waveformPeaks}
        onSelectClip={(id) => setSelectedClipId(id)}
        onScrub={(ptsUs) => {
          setIsPlaying(false);
          scheduleScrub(ptsUs);
        }}
        onSplit={handleSplitAtPlayhead}
        onFreezeFrame={handleFreezeFrame}
        onDuplicate={handleDuplicateSelected}
        onDelete={handleDeleteSelected}
        onAddAdjustmentLut={handleAddAdjustmentLut}
        onAddTextClip={handleAddTextClip}
        onAddTransition={handleAddTransition}
        onTrimStart={handleTrimStart}
      />

      <footer className="status-footer">
        <span>
          <strong>{busyMessage ? 'Working:' : 'Status:'}</strong> {busyMessage || statusNote}
        </span>
        <span>Space Play • B Split • J/K/L Shuttle • Ctrl+Z Undo</span>
      </footer>

      <ClientReviewModal
        isOpen={reviewOpen}
        isGuestView={isGuestReview}
        cloudSignedIn={Boolean(cloudUser)}
        playheadUs={playheadUs}
        markers={timeline.reviewMarkers ?? []}
        activeReviewLink={activeReviewLink}
        passcodeRequired={reviewPasscodeRequired}
        onClose={() => setReviewOpen(false)}
        onCreateLink={handleCreateReviewLink}
        onUnlockReview={handleUnlockReview}
        onAddMarker={handleAddReviewMarker}
        onResolveMarker={handleResolveReviewMarker}
        onSeekToMarker={(tUs) => {
          setIsPlaying(false);
          scheduleScrub(tUs);
        }}
        onSyncFromCloud={handleSyncReviewMarkers}
      />

      {syncConflict && (
        <div className="modal-backdrop" role="dialog" aria-label="Cloud Sync Conflict">
          <div className="modal-card">
            <h3 style={{ marginTop: 0 }}>Sync Conflict Detected</h3>
            <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.5 }}>
              Cloud project is at <strong>revision #{syncConflict.serverRevision}</strong>, while
              your last synced baseline was <strong>#{cloudSyncedRev}</strong>. Choose how to
              resolve without losing work:
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                className="primary"
                onClick={async () => {
                  const copyId = `${sessionRef.current.snapshot().projectId}_copy_${Date.now() % 10000}`;
                  const copyDoc = { ...sessionRef.current.snapshot(), projectId: copyId };
                  const r = await cloudClientRef.current.syncProject(copyId, copyDoc, 0);
                  setSyncConflict(null);
                  if (r.ok) {
                    setStatusNote(`Saved local edits as new cloud copy (${copyId}).`);
                  }
                }}
              >
                Keep Both as Copy
              </button>
              <button
                onClick={() => {
                  sessionRef.current.replaceTimeline(syncConflict.serverTimeline);
                  setCloudSyncedRev(syncConflict.serverRevision);
                  syncUiFromSession(true);
                  setSyncConflict(null);
                  setStatusNote(`Loaded Cloud revision #${syncConflict.serverRevision}.`);
                }}
              >
                Use Cloud Version (#{syncConflict.serverRevision})
              </button>
              <button
                onClick={async () => {
                  const snap = sessionRef.current.snapshot();
                  const r = await cloudClientRef.current.syncProject(
                    snap.projectId,
                    snap,
                    syncConflict.serverRevision,
                  );
                  setSyncConflict(null);
                  if (r.ok && typeof r.data?.revision === 'number') {
                    setCloudSyncedRev(r.data.revision);
                    setStatusNote(`Overwrote cloud at rev #${r.data.revision}.`);
                  }
                }}
              >
                Push Local Over Cloud
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
