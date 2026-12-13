import type { RefObject } from 'react';
import type { WebCapabilities } from '../capabilities';
import type { ScopeMode } from '../colorScopes';

export interface PreviewTelemetry {
  backend: string;
  wasmStatus: string;
  wasmLoadMs: number;
  gpuFrameMs: number;
  seekLatencyMs: number;
  avSyncOffsetMs: number;
  fps: number;
  entryMs: number;
  heapMb: number | null;
}

interface PreviewMonitorProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  scopeCanvasRef: RefObject<HTMLCanvasElement | null>;
  canvasWidth: number;
  canvasHeight: number;
  hasClips: boolean;
  busyMessage: string | null;
  safeZoneOn: boolean;
  scopesOn: boolean;
  scopeMode: ScopeMode;
  isPlaying: boolean;
  shuttleRate: number;
  playheadUs: number;
  durationUs: number;
  telemetry: PreviewTelemetry;
  caps: WebCapabilities | null;
  onTogglePlay: () => void;
  onStepFrame: (deltaFrames: number) => void;
  onShuttle: (dir: -1 | 0 | 1) => void;
  onToggleSafeZone: () => void;
  onToggleScopes: () => void;
  onChangeScopeMode: (mode: ScopeMode) => void;
}

export function PreviewMonitor({
  canvasRef,
  scopeCanvasRef,
  canvasWidth,
  canvasHeight,
  hasClips,
  busyMessage,
  safeZoneOn,
  scopesOn,
  scopeMode,
  isPlaying,
  shuttleRate,
  playheadUs,
  durationUs,
  telemetry,
  caps,
  onTogglePlay,
  onStepFrame,
  onShuttle,
  onToggleSafeZone,
  onToggleScopes,
  onChangeScopeMode,
}: PreviewMonitorProps) {
  return (
    <section className="nle-pane preview-pane">
      <div className="pane-header">
        <span>
          Preview Monitor ({canvasWidth}×{canvasHeight})
        </span>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            className={`mini-btn ${scopesOn ? 'active' : ''}`}
            onClick={onToggleScopes}
            title="Toggle Pro Color Scopes (Waveform / Parade / Vectorscope / Histogram)"
          >
            Scopes {scopesOn ? 'ON' : 'OFF'}
          </button>
          <button
            className={`mini-btn ${safeZoneOn ? 'active' : ''}`}
            onClick={onToggleSafeZone}
            title="Toggle TikTok / Reels / Shorts Safe-Zone Overlay"
          >
            Safe-Zone {safeZoneOn ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      <div className="preview-stage">
        <div
          className="canvas-frame"
          style={{ aspectRatio: `${canvasWidth} / ${canvasHeight}` }}
        >
          <canvas ref={canvasRef} width={canvasWidth} height={canvasHeight} />
          {safeZoneOn && (
            <div className="safe-zone-overlay" aria-label="Social Safe-Zone Guide">
              <div className="safe-inner" />
              <div className="safe-right-ui">UI</div>
              <div className="safe-bottom-ui">Captions / Caption Safe</div>
            </div>
          )}
        </div>

        {!hasClips && (
          <div className="empty-overlay">
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text)' }}>
              {busyMessage || 'Zero-Copy Multi-Track WebGPU / WebGL2 Stage Ready'}
            </div>
            <div style={{ fontSize: 13 }}>
              Click <strong>+ Multi-Track Demo Clips</strong> in Media Bin or drop local MP4s.
            </div>
          </div>
        )}
      </div>

      <div className="transport-bar">
        <div className="transport-btns">
          <button onClick={() => onShuttle(-1)} disabled={!hasClips} title="Reverse Shuttle (J)">
            ◀◀ J
          </button>
          <button onClick={() => onStepFrame(-1)} disabled={!hasClips} title="Step Back 1 Frame (←)">
            |◀
          </button>
          <button
            className="primary"
            onClick={onTogglePlay}
            disabled={!hasClips}
            title="Play / Pause (Space)"
          >
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button onClick={() => onStepFrame(1)} disabled={!hasClips} title="Step Forward 1 Frame (→)">
            ▶|
          </button>
          <button onClick={() => onShuttle(1)} disabled={!hasClips} title="Forward Shuttle (L)">
            L ▶▶
          </button>
          {shuttleRate !== 1 && shuttleRate !== 0 && (
            <span className="pill ok">{shuttleRate}x</span>
          )}
        </div>

        <span className="timecode-readout">
          {(playheadUs / 1_000_000).toFixed(2)}s / {(durationUs / 1_000_000).toFixed(2)}s
        </span>
      </div>

      <div className="hud-pills">
        <span className={`pill ${telemetry.backend === 'WEBGPU' ? 'ok' : 'warn'}`}>
          GPU: {telemetry.backend}
        </span>
        <span className={`pill ${telemetry.wasmStatus === 'C++20 READY' ? 'ok' : 'warn'}`}>
          WASM: {telemetry.wasmStatus}
          {telemetry.wasmLoadMs > 0 ? ` (${telemetry.wasmLoadMs}ms)` : ''}
        </span>
        <span className={`pill ${caps?.crossOriginIsolated ? 'ok' : 'warn'}`}>
          COOP/COEP: {caps?.crossOriginIsolated ? 'ISOLATED' : 'OFF'}
        </span>
        <span className={`pill ${telemetry.gpuFrameMs < 8 ? 'ok' : 'warn'}`}>
          GPU: {telemetry.gpuFrameMs}ms
        </span>
        <span className={`pill ${telemetry.seekLatencyMs < 16 ? 'ok' : 'warn'}`}>
          Seek: {telemetry.seekLatencyMs}ms
        </span>
        <span className={`pill ${telemetry.avSyncOffsetMs < 15 ? 'ok' : 'warn'}`}>
          Drift: {telemetry.avSyncOffsetMs}ms
        </span>
        <span className="pill">FPS: {telemetry.fps}</span>
        {telemetry.heapMb !== null && <span className="pill">Heap: {telemetry.heapMb}MB</span>}
      </div>

      {scopesOn && (
        <div className="scopes-dock" aria-label="Pro Color Scopes">
          <div className="scopes-toolbar">
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)' }}>
              PRO COLOR SCOPES (ZERO-COPY GPU)
            </span>
            <div style={{ display: 'flex', gap: 4 }}>
              {(
                [
                  { id: 'waveform', label: 'Waveform' },
                  { id: 'parade', label: 'RGB Parade' },
                  { id: 'vectorscope', label: 'Vectorscope' },
                  { id: 'histogram', label: 'Histogram' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  className={`mini-btn ${scopeMode === m.id ? 'active' : ''}`}
                  onClick={() => onChangeScopeMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          <canvas ref={scopeCanvasRef} width={360} height={132} className="scope-canvas" />
        </div>
      )}
    </section>
  );
}
