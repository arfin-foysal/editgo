import { useState } from 'react';
import {
  CREATOR_TEMPLATE_CARDS,
  previewSfxInBrowser,
  SFX_CATALOG,
  STICKER_PRESETS,
  type SfxPresetItem,
} from '../sfxLibrary';
import type { AssetSpec, VideoEffectKind } from '../timelineEngine';

export interface MediaAssetItem {
  id: string;
  name: string;
  spec: AssetSpec;
  storedInOpfs: boolean;
  proxyProgress?: number; // 0..1 while transcoding, 1 when ready
  missingSource?: boolean;
}

type BinTab = 'media' | 'templates' | 'effects' | 'stickers' | 'sfx';

const VIDEO_EFFECTS: Array<{ id: VideoEffectKind; title: string; desc: string }> = [
  { id: 'none', title: 'None (Original)', desc: 'Clear unstyled output' },
  { id: 'light_leak', title: 'Light Leak', desc: 'Warm cinematic film flare' },
  { id: 'vhs', title: 'Retro VHS', desc: 'Scanlines & analog tape wobble' },
  { id: 'chromatic', title: 'Chromatic Aberration', desc: 'RGB prism edge split' },
  { id: 'shake', title: 'Camera Shake', desc: 'Energetic handheld micro-shake' },
  { id: 'bokeh_blur', title: 'Soft Bokeh Blur', desc: 'Dreamy radial glow blur' },
];

interface MediaBinProps {
  assets: MediaAssetItem[];
  busyMessage: string | null;
  webcodecsOk: boolean;
  hasClips: boolean;
  activeEffect: VideoEffectKind;
  activeEffectIntensity: number;
  onGenerateBundle: () => void;
  onImportFiles: (files: FileList | null) => void;
  onRelinkFiles: (files: FileList | null) => void;
  onAppendToTrack: (assetId: string, kind: 'video' | 'overlay') => void;
  onAiQuickEdit: () => void;
  onApplyTemplate: (templateId: string) => void;
  onApplyVideoEffect: (effect: VideoEffectKind, intensity: number) => void;
  onAddSticker: (emoji: string, label: string) => void;
  onAddSfx: (sfxId: SfxPresetItem['id'], title: string) => void;
}

export function MediaBin({
  assets,
  busyMessage,
  webcodecsOk,
  hasClips,
  activeEffect,
  activeEffectIntensity,
  onGenerateBundle,
  onImportFiles,
  onRelinkFiles,
  onAppendToTrack,
  onAiQuickEdit,
  onApplyTemplate,
  onApplyVideoEffect,
  onAddSticker,
  onAddSfx,
}: MediaBinProps) {
  const [tab, setTab] = useState<BinTab>('media');

  return (
    <aside className="nle-pane media-bin">
      <div className="pane-header">
        <span>Library</span>
        <span className="pane-count">{assets.length}</span>
      </div>

      <div className="bin-tabs" role="tablist">
        {(
          [
            { id: 'media', label: 'Media' },
            { id: 'templates', label: 'Templates' },
            { id: 'effects', label: 'Effects' },
            { id: 'stickers', label: 'Stickers' },
            { id: 'sfx', label: 'SFX' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            className={`tab-btn ${tab === t.id ? 'active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'media' && (
        <>
          <div className="bin-actions">
            <button
              className="primary full-btn"
              onClick={onGenerateBundle}
              disabled={Boolean(busyMessage) || !webcodecsOk}
            >
              + Load Sample Project
            </button>

            <div className="bin-row-btns">
              <label className="file-btn">
                + Import Video
                <input
                  type="file"
                  accept="video/mp4,video/*"
                  multiple
                  hidden
                  onChange={(e) => onImportFiles(e.target.files)}
                />
              </label>

              {assets.some((a) => a.spec.type === 'video') && (
                <label className="file-btn" title="Match original 4K/HD source file by SHA-256">
                  Relink Source
                  <input
                    type="file"
                    accept="video/mp4,video/*"
                    multiple
                    hidden
                    onChange={(e) => onRelinkFiles(e.target.files)}
                  />
                </label>
              )}
            </div>
          </div>

          <div className="asset-list">
            {assets.length === 0 ? (
              <div className="empty-hint">
                Drop MP4 videos anywhere or click <strong>Load Sample Project</strong> to start editing in seconds.
              </div>
            ) : (
              assets.map((item) => {
                const proxyReady = Boolean(item.spec.proxyUri);
                const pct = item.proxyProgress !== undefined ? Math.round(item.proxyProgress * 100) : null;
                return (
                  <div key={item.id} className="asset-card">
                    <div className="asset-title" title={item.name}>
                      {item.name}
                    </div>
                    <div className="asset-meta">
                      <span>
                        {item.spec.width > 0 ? `${item.spec.width}x${item.spec.height}` : '48kHz Audio'}
                      </span>
                      <span>{(item.spec.durationUs / 1_000_000).toFixed(2)}s</span>
                      {item.spec.isVfr && <span className="badge-vfr">VFR</span>}
                      <span className="badge-opfs">{item.storedInOpfs ? 'OPFS' : 'MEM'}</span>
                      {proxyReady && <span className="badge-proxy">PROXY 720p</span>}
                      {!proxyReady && pct !== null && pct < 100 && (
                        <span className="badge-vfr">PROXY {pct}%</span>
                      )}
                      {item.missingSource && <span className="badge-warn">NEEDS RELINK</span>}
                    </div>
                    {item.spec.sha256 && item.spec.sha256 !== 'unavailable' && (
                      <div className="asset-hash">sha256:{item.spec.sha256.slice(0, 10)}</div>
                    )}
                    {item.spec.type === 'video' && (
                      <div className="asset-btns">
                        <button onClick={() => onAppendToTrack(item.id, 'video')}>+ Main Track</button>
                        <button onClick={() => onAppendToTrack(item.id, 'overlay')}>+ Overlay</button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {tab === 'templates' && (
        <div className="asset-list">
          <button
            className="warm full-btn"
            disabled={!hasClips}
            onClick={onAiQuickEdit}
            title="One-tap Viral Reels assembly: 9:16 + Warm Cinema + Beats + Captions + Ducking"
          >
            ⚡ AI Quick Edit (1-Tap Viral)
          </button>
          {CREATOR_TEMPLATE_CARDS.map((tpl) => (
            <div key={tpl.id} className="asset-card">
              <div className="asset-title">{tpl.title}</div>
              <div className="asset-meta">
                <span className="badge-vfr">{tpl.aspect}</span>
                <span className="badge-proxy">{tpl.speedCurvePreset}</span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 6, lineHeight: 1.35 }}>
                {tpl.subtitle}
              </div>
              <button
                className="primary full-btn"
                disabled={!hasClips}
                onClick={() => onApplyTemplate(tpl.id)}
              >
                Apply Template
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'effects' && (
        <div className="asset-list">
          <div className="slider-row">
            <label>
              <span>Effect Intensity</span>
              <strong>{Math.round(activeEffectIntensity * 100)}%</strong>
            </label>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={activeEffectIntensity}
              disabled={!hasClips}
              onChange={(e) => onApplyVideoEffect(activeEffect, parseFloat(e.target.value))}
            />
          </div>
          {VIDEO_EFFECTS.map((fx) => (
            <button
              key={fx.id}
              className={`asset-card effect-card ${activeEffect === fx.id ? 'selected-fx' : ''}`}
              disabled={!hasClips}
              onClick={() => onApplyVideoEffect(fx.id, activeEffectIntensity)}
            >
              <strong style={{ fontSize: 12.5 }}>{fx.title}</strong>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>{fx.desc}</span>
            </button>
          ))}
        </div>
      )}

      {tab === 'stickers' && (
        <div className="sticker-grid">
          {STICKER_PRESETS.map((st) => (
            <button
              key={st.id}
              className="sticker-btn"
              disabled={!hasClips}
              onClick={() => onAddSticker(st.emoji, st.label)}
              title={`Add ${st.label} sticker at playhead`}
            >
              <span style={{ fontSize: 22 }}>{st.emoji}</span>
              <span style={{ fontSize: 10 }}>{st.label}</span>
            </button>
          ))}
        </div>
      )}

      {tab === 'sfx' && (
        <div className="asset-list">
          {SFX_CATALOG.map((sfx) => (
            <div key={sfx.id} className="asset-card">
              <div className="asset-title">{sfx.title}</div>
              <div className="asset-meta">
                <span className="badge-proxy">✓ Copyright-Safe ({sfx.platforms})</span>
                <span>{sfx.durationLabel}</span>
              </div>
              <div className="asset-btns">
                <button onClick={() => previewSfxInBrowser(sfx.id)}>▶ Preview</button>
                <button
                  className="primary"
                  disabled={!hasClips}
                  onClick={() => onAddSfx(sfx.id, sfx.title)}
                >
                  + At Playhead
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
