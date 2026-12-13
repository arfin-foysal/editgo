import type { AssetSpec } from '../timelineEngine';

export interface MediaAssetItem {
  id: string;
  name: string;
  spec: AssetSpec;
  storedInOpfs: boolean;
  proxyProgress?: number; // 0..1 while transcoding, 1 when ready
  missingSource?: boolean;
}

interface MediaBinProps {
  assets: MediaAssetItem[];
  busyMessage: string | null;
  webcodecsOk: boolean;
  onGenerateBundle: () => void;
  onImportFiles: (files: FileList | null) => void;
  onRelinkFiles: (files: FileList | null) => void;
  onAppendToTrack: (assetId: string, kind: 'video' | 'overlay') => void;
}

export function MediaBin({
  assets,
  busyMessage,
  webcodecsOk,
  onGenerateBundle,
  onImportFiles,
  onRelinkFiles,
  onAppendToTrack,
}: MediaBinProps) {
  return (
    <aside className="nle-pane media-bin">
      <div className="pane-header">
        <span>Media &amp; Asset Bin</span>
        <span className="pane-count">{assets.length}</span>
      </div>

      <div className="bin-actions">
        <button
          className="primary full-btn"
          onClick={onGenerateBundle}
          disabled={Boolean(busyMessage) || !webcodecsOk}
        >
          + Multi-Track Demo Clips
        </button>

        <label className="file-btn full-btn">
          Import Local MP4(s)
          <input
            type="file"
            accept="video/mp4,video/*"
            multiple
            hidden
            onChange={(e) => onImportFiles(e.target.files)}
          />
        </label>

        {assets.some((a) => a.spec.type === 'video') && (
          <label className="file-btn full-btn" title="Match original 4K/HD source file by SHA-256">
            Relink Original (SHA-256)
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

      <div className="asset-list">
        {assets.length === 0 ? (
          <div className="empty-hint">
            Drop MP4 files anywhere or click <strong>+ Multi-Track Demo Clips</strong>.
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
                    <button onClick={() => onAppendToTrack(item.id, 'video')}>+ Main</button>
                    <button onClick={() => onAppendToTrack(item.id, 'overlay')}>+ PIP</button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
