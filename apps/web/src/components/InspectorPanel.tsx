import { useState } from 'react';
import {
  DEFAULT_AUTO_CUTOUT,
  DEFAULT_CHROMA_KEY,
  DEFAULT_COLOR_GRADE,
  DEFAULT_MASK,
  evaluateEasing,
  getClipPropAt,
  HSL_CHANNELS,
  SPEED_CURVE_PRESETS,
  type AutoCutoutSpec,
  type BlendMode,
  type ChromaKeySpec,
  type ClipSpec,
  type ColorGradeSpec,
  type EasingKind,
  type HslChannel,
  type HslChannelShift,
  type MaskShape,
  type MaskSpec,
  type SpeedCurvePreset,
  type TextOverlaySpec,
  type TimelineDoc,
} from '../timelineEngine';

export interface BenchmarkSummary {
  keyframeSeekMs: number;
  avgSeekMs: number;
  maxSeekMs: number;
  avgGpuMs: number;
  passed: boolean;
}

type InspectorTab = 'transform' | 'color' | 'mask' | 'text_ai';

interface InspectorPanelProps {
  selectedClip: ClipSpec | null;
  selectedTrackKind: string | null;
  playheadUs: number;
  timeline: TimelineDoc;
  busyMessage: string | null;
  exportUrl: string | null;
  benchmark: BenchmarkSummary | null;
  audioMuted: boolean;
  customLutName: string | null;
  easingKind: EasingKind;
  onChangeEasingKind: (kind: EasingKind) => void;
  onToggleAudioMute: () => void;
  onTransformChange: (prop: 'scale' | 'posX' | 'posY' | 'rotation' | 'opacity', val: number) => void;
  onTransformCommit: () => void;
  onToggleKeyframe: (prop: 'scale' | 'posX' | 'posY' | 'rotation' | 'opacity', currentVal: number) => void;
  onResetTransform: () => void;
  onColorChange: (patch: Partial<ColorGradeSpec>) => void;
  onColorCommit: () => void;
  onHslChange: (channel: HslChannel, patch: Partial<HslChannelShift>) => void;
  onHslCommit: () => void;
  onLutChange: (val: number) => void;
  onLutCommit: () => void;
  onUploadCubeLut: (file: File | undefined) => void;
  onMaskChange: (patch: Partial<MaskSpec>) => void;
  onChromaKeyChange: (patch: Partial<ChromaKeySpec>) => void;
  onBlendModeChange: (mode: BlendMode) => void;
  onAutoCutoutChange: (patch: Partial<AutoCutoutSpec>) => void;
  onFaceRetouchChange: (val: number) => void;
  onSpeedChange: (speed: number) => void;
  onSpeedCurveChange: (preset: SpeedCurvePreset) => void;
  onFreezeFrame: () => void;
  onAutoReframe: () => void;
  onReverseToggle: () => void;
  onAddTextClip: () => void;
  onUpdateTextStyle: (patch: Partial<TextOverlaySpec>) => void;
  onJumpToTimeUs: (timeUs: number) => void;
  onTextBasedCut: (captionClipId: string) => void;
  onDetectBeats: () => void;
  onTrimSilenceVad: () => void;
  onAutoDuckAudio: () => void;
  onAutoCaptions: () => void;
  cloudSignedIn: boolean;
  onCloudWhisperCaptions: (lang: 'en' | 'bn') => void;
  onExportEditgoBundle: () => void;
  onImportEditgoBundle: (file: File | undefined) => void;
  hasColorReference: boolean;
  colorReferenceLabel: string | null;
  onSetColorReference: () => void;
  onAutoMatchShotColor: () => void;
  canMulticamSync: boolean;
  onMulticamSync: (mode: 'split' | 'active_speaker') => void;
  hasClips?: boolean;
  onRunBenchmark?: () => void;
}

function SpeedCurvePreview({ preset }: { preset: SpeedCurvePreset }) {
  const nodes = SPEED_CURVE_PRESETS[preset] ?? SPEED_CURVE_PRESETS.normal;
  const pts = nodes
    .map((n, i) => {
      const x = (n.u * 56 + 4).toFixed(1);
      const normY = Math.min(1, Math.max(0, (n.speed - 0.2) / 3.2));
      const y = (34 - normY * 28).toFixed(1);
      return `${i === 0 ? 'M' : 'L'}${x},${y}`;
    })
    .join(' ');
  return (
    <svg width="64" height="38" viewBox="0 0 64 38" className="bezier-svg" aria-hidden="true">
      <rect x="2" y="2" width="60" height="34" rx="4" fill="#0a0d14" stroke="#222b3c" />
      <path d={pts} fill="none" stroke="#f59e0b" strokeWidth="2" />
    </svg>
  );
}

function BezierCurvePreview({ easing }: { easing: EasingKind }) {
  const pts: string[] = [];
  for (let i = 0; i <= 20; i++) {
    const u = i / 20;
    const y = evaluateEasing({ type: easing }, u);
    const sx = (u * 56 + 4).toFixed(1);
    const sy = (34 - y * 28).toFixed(1);
    pts.push(`${i === 0 ? 'M' : 'L'}${sx},${sy}`);
  }
  return (
    <svg width="64" height="38" viewBox="0 0 64 38" className="bezier-svg" aria-hidden="true">
      <rect x="2" y="2" width="60" height="34" rx="4" fill="#0a0d14" stroke="#222b3c" />
      <path d={pts.join(' ')} fill="none" stroke="#4f8cff" strokeWidth="2" />
    </svg>
  );
}

export function InspectorPanel({
  selectedClip,
  selectedTrackKind,
  playheadUs,
  timeline,
  busyMessage,
  exportUrl,
  benchmark,
  audioMuted,
  customLutName,
  easingKind,
  onChangeEasingKind,
  onToggleAudioMute,
  onTransformChange,
  onTransformCommit,
  onToggleKeyframe,
  onResetTransform,
  onColorChange,
  onColorCommit,
  onHslChange,
  onHslCommit,
  onLutChange,
  onLutCommit,
  onUploadCubeLut,
  onMaskChange,
  onChromaKeyChange,
  onBlendModeChange,
  onAutoCutoutChange,
  onFaceRetouchChange,
  onSpeedChange,
  onSpeedCurveChange,
  onFreezeFrame,
  onAutoReframe,
  onReverseToggle,
  onAddTextClip,
  onUpdateTextStyle,
  onJumpToTimeUs,
  onTextBasedCut,
  onDetectBeats,
  onTrimSilenceVad,
  onAutoDuckAudio,
  onAutoCaptions,
  cloudSignedIn,
  onCloudWhisperCaptions,
  onExportEditgoBundle,
  onImportEditgoBundle,
  hasColorReference,
  colorReferenceLabel,
  onSetColorReference,
  onAutoMatchShotColor,
  canMulticamSync,
  onMulticamSync,
  hasClips,
  onRunBenchmark,
}: InspectorPanelProps) {
  const [tab, setTab] = useState<InspectorTab>('transform');
  const [hslChannel, setHslChannel] = useState<HslChannel>('red');

  const isVisual = selectedTrackKind === 'video' || selectedTrackKind === 'overlay';
  const isText = selectedTrackKind === 'text';
  const isSticker = selectedTrackKind === 'sticker';
  const isPip = selectedTrackKind === 'overlay';

  const localUs = selectedClip ? Math.max(0, playheadUs - selectedClip.startUs) : 0;
  const scale = selectedClip ? getClipPropAt(selectedClip, 'scale', localUs, isPip ? 0.34 : 1.0) : 1.0;
  const posX = selectedClip ? getClipPropAt(selectedClip, 'posX', localUs, isPip ? 0.56 : 0.0) : 0.0;
  const posY = selectedClip ? getClipPropAt(selectedClip, 'posY', localUs, isPip ? -0.52 : (isText ? -0.68 : (isSticker ? 0.35 : 0.0))) : 0.0;
  const rotation = selectedClip ? getClipPropAt(selectedClip, 'rotation', localUs, 0.0) : 0.0;
  const opacity = selectedClip ? getClipPropAt(selectedClip, 'opacity', localUs, 1.0) : 1.0;

  const hasKfAtPlayhead = (prop: string) =>
    Boolean(selectedClip?.keyframes[prop]?.some((k) => Math.abs(k.timeUs - localUs) < 25_000));

  const cg = selectedClip?.colorGrade ?? DEFAULT_COLOR_GRADE;
  const mask = selectedClip?.mask ?? DEFAULT_MASK;
  const ck = selectedClip?.chromaKey ?? DEFAULT_CHROMA_KEY;
  const co = selectedClip?.autoCutout ?? DEFAULT_AUTO_CUTOUT;
  const speedPreset = selectedClip?.speedCurvePreset ?? 'normal';
  const transcriptClips = timeline.tracks.find((t) => t.kind === 'text')?.clips ?? [];
  const activeHsl = selectedClip?.hsl?.[hslChannel] ?? { hue: 0, sat: 0, lum: 0 };
  const lutIntensity =
    selectedClip?.effects.find((fx) => fx.type === 'lut')?.intensity ?? 0;

  return (
    <aside className="nle-pane inspector-pane">
      <div className="pane-header">
        <span>
          Properties{' '}
          {selectedClip && <span className="pane-sub">• {selectedClip.id}</span>}
        </span>
        <button className="mini-btn" onClick={onToggleAudioMute}>
          {audioMuted ? '🔇 Muted' : '🔊 Audio On'}
        </button>
      </div>

      <div className="inspector-tabs" role="tablist">
        <button className={`tab-btn ${tab === 'transform' ? 'active' : ''}`} onClick={() => setTab('transform')}>
          Transform
        </button>
        <button className={`tab-btn ${tab === 'color' ? 'active' : ''}`} onClick={() => setTab('color')}>
          Color
        </button>
        <button className={`tab-btn ${tab === 'mask' ? 'active' : ''}`} onClick={() => setTab('mask')}>
          Cutout
        </button>
        <button className={`tab-btn ${tab === 'text_ai' ? 'active' : ''}`} onClick={() => setTab('text_ai')}>
          Audio &amp; AI
        </button>
      </div>

      {tab === 'transform' && (selectedClip && (isVisual || isText || isSticker) ? (
        <div className="inspector-section">
          <div className="section-title-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <BezierCurvePreview easing={easingKind} />
              <select
                aria-label="Keyframe Easing Curve"
                value={easingKind}
                onChange={(e) => onChangeEasingKind(e.target.value as EasingKind)}
              >
                <option value="linear">Linear</option>
                <option value="ease_in">Ease In</option>
                <option value="ease_out">Ease Out</option>
                <option value="ease_in_out">Ease In-Out</option>
                <option value="cubic_bezier">Cubic Bezier</option>
              </select>
            </div>
            <button className="mini-btn" onClick={onResetTransform}>
              Reset
            </button>
          </div>

          {(
            [
              { key: 'scale', label: 'Scale', min: 0.1, max: 2.5, step: 0.01, val: scale, fmt: `${Math.round(scale * 100)}%` },
              { key: 'posX', label: 'Position X', min: -1, max: 1, step: 0.01, val: posX, fmt: posX.toFixed(2) },
              { key: 'posY', label: 'Position Y', min: -1, max: 1, step: 0.01, val: posY, fmt: posY.toFixed(2) },
              { key: 'rotation', label: 'Rotation', min: -180, max: 180, step: 1, val: rotation, fmt: `${Math.round(rotation)}°` },
              { key: 'opacity', label: 'Opacity', min: 0, max: 1, step: 0.01, val: opacity, fmt: `${Math.round(opacity * 100)}%` },
            ] as const
          ).map((row) => (
            <div key={row.key} className="slider-row">
              <label>
                <span>{row.label}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="value-chip">{row.fmt}</span>
                  <button
                    className={`kf-btn ${hasKfAtPlayhead(row.key) ? 'active' : ''}`}
                    title={`Toggle ${row.label} keyframe at playhead`}
                    onClick={() => onToggleKeyframe(row.key, row.val)}
                  >
                    ◆
                  </button>
                </span>
              </label>
              <input
                type="range"
                min={row.min}
                max={row.max}
                step={row.step}
                value={row.val}
                onChange={(e) => onTransformChange(row.key, parseFloat(e.target.value))}
                onPointerUp={onTransformCommit}
                onKeyUp={onTransformCommit}
              />
            </div>
          ))}

          {isVisual && (
            <>
              <div className="slider-row">
                <label>
                  <span>Speed</span>
                  <span className="value-chip">{selectedClip.speed.toFixed(2)}x</span>
                </label>
                <input
                  type="range"
                  min={0.25}
                  max={4}
                  step={0.05}
                  value={selectedClip.speed}
                  onChange={(e) => onSpeedChange(parseFloat(e.target.value))}
                />
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                <button
                  className={`mini-btn ${selectedClip.reverse ? 'active' : ''}`}
                  onClick={onReverseToggle}
                >
                  Reverse: {selectedClip.reverse ? 'ON' : 'OFF'}
                </button>
                <button className="mini-btn" onClick={onFreezeFrame}>
                  ❄ Freeze Frame
                </button>
                <button className="warm mini-btn" onClick={onAutoReframe}>
                  🎯 AI Auto-Reframe 9:16
                </button>
              </div>
              <div style={{ borderTop: '1px solid var(--panel-border)', paddingTop: 8 }}>
                <div className="section-title-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <SpeedCurvePreview preset={speedPreset} />
                    <div>
                      <div style={{ fontSize: 11, color: 'var(--muted)' }}>Speed Ramp Curve</div>
                      <select
                        aria-label="Speed Curve Preset"
                        value={speedPreset}
                        onChange={(e) => onSpeedCurveChange(e.target.value as SpeedCurvePreset)}
                      >
                        <option value="normal">Normal (1x)</option>
                        <option value="montage">Montage</option>
                        <option value="hero">Hero</option>
                        <option value="bullet">Bullet</option>
                        <option value="jump_cut">Jump Cut</option>
                        <option value="flash_in">Flash In</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="inspector-section">
          <div className="empty-hint">Select a video, PIP, or text clip to animate Transform keyframes.</div>
        </div>
      ))}

      {tab === 'color' && (selectedClip && isVisual ? (
        <div className="inspector-section">
          <div className="section-title-row">
            <h3>Color Grading &amp; LUT</h3>
            <label className="file-btn mini-btn">
              Load .cube LUT
              <input
                type="file"
                accept=".cube"
                hidden
                onChange={(e) => onUploadCubeLut(e.target.files?.[0])}
              />
            </label>
          </div>
          <div className="color-match-box">
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 6 }}>
              Shot Color Match {colorReferenceLabel ? `• Ref: ${colorReferenceLabel}` : ''}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                className="mini-btn"
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={onSetColorReference}
                title="Capture current frame as color reference"
              >
                Set Reference
              </button>
              <button
                className="warm mini-btn"
                style={{ flex: 1, justifyContent: 'center' }}
                disabled={!hasColorReference}
                onClick={onAutoMatchShotColor}
                title="Match selected clip to reference shot"
              >
                Match Shot Color
              </button>
            </div>
          </div>
          {customLutName && (
            <div className="pill ok" style={{ marginBottom: 8 }}>
              3D LUT: {customLutName}
            </div>
          )}

          {(
            [
              { key: 'exposure', label: 'Exposure', min: -1, max: 1, step: 0.02, val: cg.exposure, fmt: cg.exposure.toFixed(2) },
              { key: 'contrast', label: 'Contrast', min: 0.5, max: 1.5, step: 0.02, val: cg.contrast, fmt: cg.contrast.toFixed(2) },
              { key: 'temperature', label: 'Temp (Warm/Cool)', min: -1, max: 1, step: 0.02, val: cg.temperature, fmt: cg.temperature.toFixed(2) },
              { key: 'saturation', label: 'Saturation', min: 0, max: 2, step: 0.02, val: cg.saturation, fmt: cg.saturation.toFixed(2) },
              { key: 'vignette', label: 'Vignette', min: 0, max: 1, step: 0.02, val: cg.vignette, fmt: `${Math.round(cg.vignette * 100)}%` },
            ] as const
          ).map((cRow) => (
            <div key={cRow.key} className="slider-row">
              <label>
                <span>{cRow.label}</span>
                <strong>{cRow.fmt}</strong>
              </label>
              <input
                type="range"
                min={cRow.min}
                max={cRow.max}
                step={cRow.step}
                value={cRow.val}
                onChange={(e) => onColorChange({ [cRow.key]: parseFloat(e.target.value) })}
                onPointerUp={onColorCommit}
                onKeyUp={onColorCommit}
              />
            </div>
          ))}

          <div className="slider-row">
            <label>
              <span>LUT Intensity ({customLutName ? 'Custom .cube' : 'Warm Cinema'})</span>
              <strong>{Math.round(lutIntensity * 100)}%</strong>
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={lutIntensity}
              onChange={(e) => onLutChange(parseFloat(e.target.value))}
              onPointerUp={onLutCommit}
              onKeyUp={onLutCommit}
            />
          </div>

          <div className="slider-row">
            <label>
              <span>✨ AI Face Retouch (Smooth)</span>
              <strong>{Math.round((selectedClip.faceRetouch ?? 0) * 100)}%</strong>
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={selectedClip.faceRetouch ?? 0}
              onChange={(e) => onFaceRetouchChange(parseFloat(e.target.value))}
            />
          </div>

          <div style={{ borderTop: '1px solid var(--panel-border)', paddingTop: 8, marginTop: 8 }}>
            <h3 style={{ marginBottom: 6 }}>HSL Selective Color (8-Channel)</h3>
            <div className="hsl-pills">
              {HSL_CHANNELS.map((ch) => (
                <button
                  key={ch}
                  className={`hsl-pill ch-${ch} ${hslChannel === ch ? 'active' : ''}`}
                  onClick={() => setHslChannel(ch)}
                  title={`Edit ${ch} channel`}
                >
                  {ch.slice(0, 3)}
                </button>
              ))}
            </div>
            {(
              [
                { key: 'hue', label: 'Hue Shift', val: activeHsl.hue, min: -0.5, max: 0.5 },
                { key: 'sat', label: 'Saturation', val: activeHsl.sat, min: -1, max: 1 },
                { key: 'lum', label: 'Luminance', val: activeHsl.lum, min: -1, max: 1 },
              ] as const
            ).map((hRow) => (
              <div key={hRow.key} className="slider-row">
                <label>
                  <span>{hslChannel} {hRow.label}</span>
                  <strong>{hRow.val.toFixed(2)}</strong>
                </label>
                <input
                  type="range"
                  min={hRow.min}
                  max={hRow.max}
                  step={0.02}
                  value={hRow.val}
                  onChange={(e) => onHslChange(hslChannel, { [hRow.key]: parseFloat(e.target.value) })}
                  onPointerUp={onHslCommit}
                  onKeyUp={onHslCommit}
                />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="inspector-section">
          <div className="empty-hint">Select a video or PIP clip to grade Color &amp; 3D LUTs.</div>
        </div>
      ))}

      {tab === 'mask' && (selectedClip && isVisual ? (
        <div className="inspector-section">
          <h3>Shape Mask &amp; Blend Mode</h3>
          <div className="slider-row">
            <label><span>Mask Shape</span></label>
            <select
              aria-label="Mask Shape"
              value={mask.shape}
              onChange={(e) => onMaskChange({ shape: e.target.value as MaskShape })}
            >
              <option value="none">None</option>
              <option value="circle">Circle</option>
              <option value="rect">Rectangle</option>
              <option value="linear">Linear Split</option>
            </select>
          </div>

          <div className="slider-row">
            <label>
              <span>Mask Feather</span>
              <strong>{Math.round(mask.feather * 100)}%</strong>
            </label>
            <input
              type="range"
              min={0.01}
              max={0.4}
              step={0.01}
              value={mask.feather}
              onChange={(e) => onMaskChange({ feather: parseFloat(e.target.value) })}
            />
          </div>

          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <button
              className={`mini-btn ${mask.invert ? 'active' : ''}`}
              onClick={() => onMaskChange({ invert: !mask.invert })}
            >
              Invert Mask: {mask.invert ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="slider-row">
            <label><span>Layer Blend Mode</span></label>
            <select
              aria-label="Blend Mode"
              value={selectedClip.blendMode ?? 'normal'}
              onChange={(e) => onBlendModeChange(e.target.value as BlendMode)}
            >
              <option value="normal">Normal</option>
              <option value="screen">Screen</option>
              <option value="multiply">Multiply</option>
              <option value="overlay">Overlay / Glow</option>
            </select>
          </div>

          <div style={{ borderTop: '1px solid var(--panel-border)', paddingTop: 8, marginTop: 8 }}>
            <div className="section-title-row">
              <h3>Chroma Key (Green Screen)</h3>
              <button
                className={`mini-btn ${ck.enabled ? 'active' : ''}`}
                onClick={() => onChromaKeyChange({ enabled: !ck.enabled })}
              >
                {ck.enabled ? 'ON' : 'OFF'}
              </button>
            </div>
            <div className="slider-row">
              <label>
                <span>Tolerance</span>
                <strong>{Math.round(ck.tolerance * 100)}%</strong>
              </label>
              <input
                type="range"
                min={0.05}
                max={0.65}
                step={0.01}
                value={ck.tolerance}
                disabled={!ck.enabled}
                onChange={(e) => onChromaKeyChange({ tolerance: parseFloat(e.target.value) })}
              />
            </div>
            <div className="slider-row">
              <label>
                <span>Spill Suppression</span>
                <strong>{Math.round(ck.spill * 100)}%</strong>
              </label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={ck.spill}
                disabled={!ck.enabled}
                onChange={(e) => onChromaKeyChange({ spill: parseFloat(e.target.value) })}
              />
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--panel-border)', paddingTop: 8, marginTop: 8 }}>
            <div className="section-title-row">
              <h3>✂ Auto Background Cutout (No Green Screen)</h3>
              <button
                className={`mini-btn ${co.enabled ? 'active' : ''}`}
                onClick={() => onAutoCutoutChange({ enabled: !co.enabled })}
              >
                {co.enabled ? 'ON' : 'OFF'}
              </button>
            </div>
            <div className="slider-row">
              <label>
                <span>Edge Softness</span>
                <strong>{Math.round(co.softness * 100)}%</strong>
              </label>
              <input
                type="range"
                min={0.03}
                max={0.35}
                step={0.01}
                value={co.softness}
                disabled={!co.enabled}
                onChange={(e) => onAutoCutoutChange({ softness: parseFloat(e.target.value) })}
              />
            </div>
            <div className="slider-row">
              <label>
                <span>Outline Stroke</span>
                <strong>{Math.round(co.outlineWidth * 1000)}px</strong>
              </label>
              <input
                type="range"
                min={0}
                max={0.035}
                step={0.002}
                value={co.outlineWidth}
                disabled={!co.enabled}
                onChange={(e) => onAutoCutoutChange({ outlineWidth: parseFloat(e.target.value) })}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="inspector-section">
          <div className="empty-hint">Select a video or PIP clip to configure Masks &amp; Blend Modes.</div>
        </div>
      ))}

      {tab === 'text_ai' && (
        <div className="inspector-section">
          <h3>Captions &amp; Audio AI</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
            <button className="primary full-btn" onClick={onAddTextClip}>
              + Add Text Caption
            </button>
            <button className="warm full-btn" onClick={onAutoCaptions}>
              💬 Auto-Captions
            </button>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="mini-btn" style={{ flex: 1, justifyContent: 'center' }} onClick={onDetectBeats}>
                ♪ Beat Markers
              </button>
              <button className="mini-btn" style={{ flex: 1, justifyContent: 'center' }} onClick={onAutoDuckAudio}>
                🔉 Auto Duck
              </button>
            </div>
            <button className="mini-btn full-btn" onClick={onTrimSilenceVad}>
              ✂ Remove Silent Pauses
            </button>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                className="mini-btn"
                style={{ flex: 1, justifyContent: 'center' }}
                disabled={!cloudSignedIn}
                onClick={() => onCloudWhisperCaptions('en')}
              >
                ☁ Captions (EN)
              </button>
              <button
                className="mini-btn"
                style={{ flex: 1, justifyContent: 'center' }}
                disabled={!cloudSignedIn}
                onClick={() => onCloudWhisperCaptions('bn')}
              >
                ☁ Captions (BN)
              </button>
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--panel-border)', paddingTop: 9, marginBottom: 10 }}>
            <h3 style={{ marginBottom: 6 }}>Multi-Cam Audio Sync</h3>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                className="mini-btn"
                style={{ flex: 1, justifyContent: 'center' }}
                disabled={!canMulticamSync}
                onClick={() => onMulticamSync('split')}
                title="Align camera angles via 48kHz cross-correlation into Split-Screen"
              >
                2-Up Split
              </button>
              <button
                className="warm mini-btn"
                style={{ flex: 1, justifyContent: 'center' }}
                disabled={!canMulticamSync}
                onClick={() => onMulticamSync('active_speaker')}
                title="Align camera angles & auto-cut by active speaker"
              >
                Auto-Switch
              </button>
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--panel-border)', paddingTop: 9, marginBottom: 10 }}>
            <h3 style={{ marginBottom: 6 }}>Project Bundle (.editgo)</h3>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                className="mini-btn"
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={onExportEditgoBundle}
              >
                Save .editgo
              </button>
              <label className="file-btn mini-btn" style={{ flex: 1, justifyContent: 'center' }}>
                Open .editgo
                <input
                  type="file"
                  accept=".editgo,.json"
                  hidden
                  onChange={(e) => onImportEditgoBundle(e.target.files?.[0])}
                />
              </label>
            </div>
          </div>

          {selectedClip?.textStyle && (
            <div style={{ borderTop: '1px solid var(--panel-border)', paddingTop: 8 }}>
              <div className="slider-row">
                <label><span>Caption Text</span></label>
                <input
                  className="copilot-input"
                  value={selectedClip.textStyle.text}
                  onChange={(e) => onUpdateTextStyle({ text: e.target.value })}
                />
              </div>
              <div className="slider-row">
                <label>
                  <span>Font Size</span>
                  <strong>{selectedClip.textStyle.fontSize}px</strong>
                </label>
                <input
                  type="range"
                  min={24}
                  max={110}
                  step={2}
                  value={selectedClip.textStyle.fontSize}
                  onChange={(e) => onUpdateTextStyle({ fontSize: parseInt(e.target.value, 10) })}
                />
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
                <label>
                  Text{' '}
                  <input
                    type="color"
                    value={selectedClip.textStyle.color}
                    onChange={(e) => onUpdateTextStyle({ color: e.target.value })}
                  />
                </label>
                <button
                  className={`mini-btn ${selectedClip.textStyle.pillBg !== 'transparent' ? 'active' : ''}`}
                  onClick={() =>
                    onUpdateTextStyle({
                      pillBg:
                        selectedClip.textStyle?.pillBg === 'transparent'
                          ? 'rgba(15, 23, 42, 0.85)'
                          : 'transparent',
                    })
                  }
                >
                  Pill Box
                </button>
              </div>
            </div>
          )}

          {transcriptClips.length > 0 && (
            <div style={{ borderTop: '1px solid var(--panel-border)', paddingTop: 8, marginTop: 8 }}>
              <h3 style={{ marginBottom: 6 }}>📝 Text-Based Video Editing</h3>
              <div className="transcript-list">
                {transcriptClips.map((tc) => (
                  <div key={tc.id} className="transcript-row">
                    <button
                      className="mini-btn"
                      onClick={() => onJumpToTimeUs(tc.startUs)}
                      title="Jump to spoken segment"
                    >
                      {(tc.startUs / 1_000_000).toFixed(2)}s
                    </button>
                    <span className="transcript-text" title={tc.textStyle?.text}>
                      {tc.textStyle?.text || tc.id}
                    </span>
                    <button
                      className="mini-btn"
                      onClick={() => onTextBasedCut(tc.id)}
                      title="Delete phrase & ripple-cut video segment"
                    >
                      ✕ Cut
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {exportUrl && (
        <div className="inspector-section">
          <h3>Export Ready</h3>
          <a
            href={exportUrl}
            download="editgo_studio_1080p60.mp4"
            className="file-btn full-btn"
            style={{ textDecoration: 'none', borderColor: 'var(--ok)', color: '#86efac', justifyContent: 'center' }}
          >
            ⬇ Download Exported MP4
          </a>
        </div>
      )}

      <details style={{ marginTop: 4 }}>
        <summary style={{ cursor: 'pointer', fontSize: 11.5, color: 'var(--muted)' }}>
          Diagnostics &amp; Project Data (Rev #{timeline.revision})
        </summary>
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {onRunBenchmark && (
            <button className="mini-btn" onClick={onRunBenchmark} disabled={!hasClips || Boolean(busyMessage)}>
              Run Performance Benchmark
            </button>
          )}
          {benchmark && (
            <div style={{ fontSize: 11.5, lineHeight: 1.55, color: 'var(--text-secondary)' }}>
              <div>Key Seek: <strong>{benchmark.keyframeSeekMs} ms</strong> • Exact: <strong>{benchmark.avgSeekMs} ms</strong></div>
              <div>
                GPU Pass: <strong>{benchmark.avgGpuMs} ms</strong> •{' '}
                <strong style={{ color: benchmark.passed ? 'var(--ok)' : 'var(--warn)' }}>
                  {benchmark.passed ? 'PASS' : 'MEASURED'}
                </strong>
              </div>
            </div>
          )}
          <div className="json-box">
            {JSON.stringify(timeline, null, 2)}
          </div>
        </div>
      </details>
    </aside>
  );
}
