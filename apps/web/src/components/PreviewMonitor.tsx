import { useState, type RefObject } from 'react';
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

function formatTimecode(us: number): string {
  const totalSec = Math.max(0, us / 1_000_000);
  const mins = Math.floor(totalSec / 60);
  const secs = (totalSec % 60).toFixed(2).padStart(5, '0');
  return `${String(mins).padStart(2, '0')}:${secs}`;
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
  const [showStats, setShowStats] = useState(false);

  return (
    <section className="nle-pane preview-pane">
      <div className="pane-header">
        <span>
          Preview <span className="pane-sub">({canvasWidth} × {canvasHeight})</span>
        </span>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            className={`mini-btn ${scopesOn ? 'active' : ''}`}
            onClick={onToggleScopes}
            title="Toggle Color Scopes (Waveform / Parade / Vectorscope / Histogram)"
          >
            Scopes
          </button>
          <button
            className={`mini-btn ${safeZoneOn ? 'active' : ''}`}
            onClick={onToggleSafeZone}
            title="Toggle TikTok / Reels / Shorts Safe-Zone Guide"
          >
            Safe Zone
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
            <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text)' }}>
              {busyMessage || 'EditGo Studio Ready'}
            </div>
            <div style={{ fontSize: 13, maxWidth: 320, lineHeight: 1.5 }}>
              Click <strong>Load Sample Project</strong> on the left or drop MP4 files anywhere to begin editing.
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
            {isPlaying ? '⏸ Pause' : '▶ Play'}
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
          {formatTimecode(playheadUs)} / {formatTimecode(durationUs)}
        </span>
      </div>

      <div className="hud-pills">
        <span className={`pill ${telemetry.backend === 'WEBGPU' ? 'ok' : 'warn'}`}>
          {telemetry.backend} • {telemetry.fps} fps
        </span>
        <span className={`pill ${telemetry.gpuFrameMs < 8 ? 'ok' : 'warn'}`}>
          Frame {telemetry.gpuFrameMs}ms
        </span>
        <button
          className={`mini-btn ${showStats ? 'active' : ''}`}
          style={{ marginLeft: 'auto', padding: '2px 8px', fontSize: 10.5 }}
          onClick={() => setShowStats((s) => !s)}
        >
          {showStats ? 'Hide Stats' : 'Engine Stats'}
        </button>
        {showStats && (
          <>
            <span className={`pill ${telemetry.wasmStatus === 'C++20 READY' ? 'ok' : 'warn'}`}>
              WASM: {telemetry.wasmStatus}
              {telemetry.wasmLoadMs > 0 ? ` (${telemetry.wasmLoadMs}ms)` : ''}
            </span>
            <span className={`pill ${caps?.crossOriginIsolated ? 'ok' : 'warn'}`}>
              COOP/COEP: {caps?.crossOriginIsolated ? 'ON' : 'OFF'}
            </span>
            <span className={`pill ${telemetry.seekLatencyMs < 16 ? 'ok' : 'warn'}`}>
              Seek: {telemetry.seekLatencyMs}ms
            </span>
            <span className={`pill ${telemetry.avSyncOffsetMs < 15 ? 'ok' : 'warn'}`}>
              Sync Drift: {telemetry.avSyncOffsetMs}ms
            </span>
            {telemetry.heapMb !== null && <span className="pill">Heap: {telemetry.heapMb}MB</span>}
          </>
        )}
      </div>

      {scopesOn && (
        <div className="scopes-dock" aria-label="Pro Color Scopes">
          <div className="scopes-toolbar">
            <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
              Color Scopes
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
