import { useRef, useState } from 'react';
import type { ClipSpec, TimelineDoc, TransitionKind } from '../timelineEngine';

interface TimelinePaneProps {
  timeline: TimelineDoc;
  playheadUs: number;
  durationUs: number;
  selectedClipId: string | null;
  waveformPeaks: number[];
  onSelectClip: (clipId: string) => void;
  onScrub: (ptsUs: number) => void;
  onSplit: () => void;
  onFreezeFrame: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onAddAdjustmentLut: () => void;
  onAddTextClip: () => void;
  onAddTransition: (type: TransitionKind) => void;
  onTrimStart: (clipId: string, edge: 'left' | 'right', clientX: number) => void;
}

function friendlyTrackName(kind: string, id: string): string {
  switch (kind) {
    case 'video':
      return 'Main Video';
    case 'overlay':
      return 'Overlay / PIP';
    case 'adjustment':
      return 'Filter / LUT';
    case 'text':
      return 'Text & Captions';
    case 'sticker':
      return 'Stickers';
    case 'audio':
      return 'Audio & SFX';
    default:
      return id;
  }
}

export function TimelinePane({
  timeline,
  playheadUs,
  durationUs,
  selectedClipId,
  waveformPeaks,
  onSelectClip,
  onScrub,
  onSplit,
  onFreezeFrame,
  onDuplicate,
  onDelete,
  onAddAdjustmentLut,
  onAddTextClip,
  onAddTransition,
  onTrimStart,
}: TimelinePaneProps) {
  const [pxPerSec, setPxPerSec] = useState(140);
  const lanesRef = useRef<HTMLDivElement | null>(null);

  const safeDurationUs = Math.max(durationUs, 3_000_000);
  const trackWidthPx = Math.max(680, Math.round((safeDurationUs / 1_000_000) * pxPerSec));
  const playheadPx = Math.round((playheadUs / 1_000_000) * pxPerSec);

  const handleRulerPointer = (clientX: number) => {
    const el = lanesRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, clientX - rect.left + el.scrollLeft);
    const ptsUs = Math.min(safeDurationUs, Math.round((x / pxPerSec) * 1_000_000));
    onScrub(ptsUs);
  };

  const renderTicks = () => {
    const totalSec = Math.ceil(safeDurationUs / 1_000_000);
    const ticks = [];
    for (let s = 0; s <= totalSec; s++) {
      ticks.push(
        <div key={s} className="ruler-tick" style={{ left: `${s * pxPerSec}px` }}>
          <span>{s}s</span>
        </div>,
      );
    }
    return ticks;
  };

  const clipStyle = (clip: ClipSpec) => ({
    left: `${(clip.startUs / 1_000_000) * pxPerSec}px`,
    width: `${Math.max(24, (clip.durationUs / 1_000_000) * pxPerSec)}px`,
  });

  // Unique keyframe time markers across all animated properties of a clip
  const getClipKeyframeDotsUs = (clip: ClipSpec): number[] => {
    const set = new Set<number>();
    for (const frames of Object.values(clip.keyframes)) {
      if (frames.length > 1) {
        for (const k of frames) set.add(k.timeUs);
      }
    }
    return Array.from(set);
  };

  const beatMarkers = timeline.beatMarkersUs ?? [];
  const reviewMarkers = timeline.reviewMarkers ?? [];
  const mainClips = timeline.tracks.find((t) => t.kind === 'video')?.clips ?? [];
  const mainTransitions = timeline.tracks.find((t) => t.kind === 'video')?.transitions ?? [];

  return (
    <section className="nle-pane timeline-pane">
      <div className="timeline-toolbar">
        <div className="toolbar-group">
          <button onClick={onSplit} disabled={!selectedClipId && durationUs === 0} title="Split at Playhead (B)">
            ✂ Split
          </button>
          <button onClick={onFreezeFrame} disabled={durationUs === 0} title="Insert 1.5s Freeze Frame at Playhead">
            ❄ Freeze
          </button>
          <button onClick={onDuplicate} disabled={!selectedClipId} title="Duplicate Selected Clip">
            ⧉ Duplicate
          </button>
          <button onClick={onDelete} disabled={!selectedClipId} title="Ripple Delete (Del)">
            🗑 Delete
          </button>
          <button className="warm" onClick={onAddAdjustmentLut} disabled={durationUs === 0}>
            + Filter LUT
          </button>
          <button onClick={onAddTextClip}>+ Text</button>
          {mainClips.length >= 2 && (
            <select
              aria-label="Add Transition"
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  onAddTransition(e.target.value as TransitionKind);
                  e.target.value = '';
                }
              }}
            >
              <option value="" disabled>
                + Transition
              </option>
              <option value="dissolve">Dissolve</option>
              <option value="whip_pan">Whip Pan</option>
              <option value="zoom">Zoom</option>
              <option value="glitch">Glitch</option>
            </select>
          )}
        </div>

        <div className="toolbar-group">
          {mainTransitions.length > 0 && (
            <span className="pill ok">⇄ {mainTransitions[0].type}</span>
          )}
          {beatMarkers.length > 0 && (
            <span className="pill ok">♪ {beatMarkers.length} beats</span>
          )}
          <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>Zoom</span>
          <button className="mini-btn" onClick={() => setPxPerSec((z) => Math.max(60, z - 30))}>
            −
          </button>
          <button className="mini-btn" onClick={() => setPxPerSec((z) => Math.min(360, z + 30))}>
            +
          </button>
        </div>
      </div>

      <div className="timeline-grid">
        <div className="track-headers">
          <div className="ruler-spacer">Tracks</div>
          {timeline.tracks.map((tr) => (
            <div key={tr.id} className="track-label" title={tr.id}>
              <span className={`track-dot ${tr.kind}`} />
              <span>{friendlyTrackName(tr.kind, tr.id)}</span>
            </div>
          ))}
        </div>

        <div className="timeline-scroll" ref={lanesRef}>
          <div className="timeline-canvas" style={{ width: `${trackWidthPx}px` }}>
            <div
              className="time-ruler"
              onMouseDown={(e) => {
                handleRulerPointer(e.clientX);
                const onMove = (ev: MouseEvent) => handleRulerPointer(ev.clientX);
                const onUp = () => {
                  window.removeEventListener('mousemove', onMove);
                  window.removeEventListener('mouseup', onUp);
                };
                window.addEventListener('mousemove', onMove);
                window.addEventListener('mouseup', onUp);
              }}
            >
              {renderTicks()}
              {beatMarkers.map((bUs, idx) => (
                <div
                  key={idx}
                  className="beat-marker"
                  style={{ left: `${(bUs / 1_000_000) * pxPerSec}px` }}
                  title={`Beat ${(bUs / 1_000_000).toFixed(2)}s`}
                />
              ))}
              {reviewMarkers.map((rm) => (
                <button
                  key={rm.id}
                  type="button"
                  className={`review-pin ${rm.resolved ? 'resolved' : ''}`}
                  style={{ left: `${(rm.timeUs / 1_000_000) * pxPerSec}px` }}
                  title={`${rm.author || 'Client'} @ ${(rm.timeUs / 1_000_000).toFixed(2)}s: ${rm.comment}`}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    onScrub(rm.timeUs);
                  }}
                >
                  ⚑
                </button>
              ))}
            </div>

            {timeline.tracks.map((tr) => (
              <div key={tr.id} className={`track-lane kind-${tr.kind}`}>
                {tr.clips.map((clip) => {
                  const selected = clip.id === selectedClipId;
                  const kfDots = getClipKeyframeDotsUs(clip);
                  return (
                    <div
                      key={clip.id}
                      className={`clip-block kind-${tr.kind} ${selected ? 'selected' : ''}`}
                      style={clipStyle(clip)}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectClip(clip.id);
                      }}
                    >
                      {(tr.kind === 'video' || tr.kind === 'overlay' || tr.kind === 'text') && (
                        <div
                          className="trim-handle left"
                          title="Drag to trim in-point"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            onSelectClip(clip.id);
                            onTrimStart(clip.id, 'left', e.clientX);
                          }}
                        />
                      )}
                      {tr.kind === 'audio' && waveformPeaks.length > 0 && (
                        <div className="waveform-strip" aria-hidden="true">
                          {waveformPeaks.map((amp, idx) => (
                            <span
                              key={idx}
                              className="waveform-bar"
                              style={{ height: `${Math.max(15, Math.round(amp * 100))}%` }}
                            />
                          ))}
                        </div>
                      )}
                      <span className="clip-label">
                        {tr.kind === 'text' && clip.textStyle
                          ? `T: ${clip.textStyle.text}`
                          : tr.kind === 'sticker' && clip.stickerStyle
                            ? `${clip.stickerStyle.emoji} ${clip.stickerStyle.label}`
                            : `${clip.freezePtsUs !== undefined ? '❄ ' : ''}${clip.id} (${(clip.durationUs / 1_000_000).toFixed(2)}s)`}
                      </span>
                      {kfDots.map((tUs) => (
                        <span
                          key={tUs}
                          className="kf-diamond"
                          style={{ left: `${(tUs / 1_000_000) * pxPerSec}px` }}
                          title={`Keyframe @ ${(tUs / 1_000_000).toFixed(2)}s`}
                        />
                      ))}
                      {(tr.kind === 'video' || tr.kind === 'overlay' || tr.kind === 'text') && (
                        <div
                          className="trim-handle right"
                          title="Drag to trim out-point"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            onSelectClip(clip.id);
                            onTrimStart(clip.id, 'right', e.clientX);
                          }}
                        />
                      )}
                    </div>
                  );
                })}
                {(tr.transitions ?? []).map((trn) => {
                  const clipA = tr.clips.find((c) => c.id === trn.betweenClipIds[0]);
                  if (!clipA) return null;
                  const xPx = ((clipA.startUs + clipA.durationUs) / 1_000_000) * pxPerSec;
                  return (
                    <div
                      key={trn.id}
                      className="trn-badge"
                      style={{ left: `${xPx}px` }}
                      title={`Transition: ${trn.type} (${(trn.durationUs / 1000).toFixed(0)}ms)`}
                    >
                      ⇄
                    </div>
                  );
                })}
              </div>
            ))}

            <div className="playhead-needle" style={{ left: `${playheadPx}px` }} />
          </div>
        </div>
      </div>
    </section>
  );
}
