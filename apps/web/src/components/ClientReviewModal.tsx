import { useState } from 'react';
import type { ReviewMarkerSpec } from '../timelineEngine';

interface ClientReviewModalProps {
  isOpen: boolean;
  isGuestView: boolean;
  cloudSignedIn: boolean;
  playheadUs: number;
  markers: ReviewMarkerSpec[];
  activeReviewLink: {
    reviewId: string;
    sharePath: string;
    expiresAt: string;
    hasPasscode: boolean;
  } | null;
  passcodeRequired: boolean;
  onClose: () => void;
  onCreateLink: (passcode: string, expiresInHours: number) => Promise<void>;
  onUnlockReview: (passcode: string) => Promise<void>;
  onAddMarker: (author: string, comment: string) => Promise<void>;
  onResolveMarker: (markerId: string, resolved: boolean) => Promise<void>;
  onSeekToMarker: (timeUs: number) => void;
  onSyncFromCloud: () => Promise<void>;
}

export function ClientReviewModal({
  isOpen,
  isGuestView,
  cloudSignedIn,
  playheadUs,
  markers,
  activeReviewLink,
  passcodeRequired,
  onClose,
  onCreateLink,
  onUnlockReview,
  onAddMarker,
  onResolveMarker,
  onSeekToMarker,
  onSyncFromCloud,
}: ClientReviewModalProps) {
  const [passcode, setPasscode] = useState('');
  const [expiresHours, setExpiresHours] = useState(72);
  const [unlockInput, setUnlockInput] = useState('');
  const [author, setAuthor] = useState(isGuestView ? 'Client Reviewer' : 'Director');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  if (!isOpen) return null;

  const shareUrl = activeReviewLink
    ? `${window.location.origin}${window.location.pathname}${activeReviewLink.sharePath}`
    : '';

  return (
    <div className="modal-backdrop" role="dialog" aria-label="Client Review Mode">
      <div className="modal-card review-modal">
        <div className="section-title-row" style={{ marginBottom: 10 }}>
          <h3 style={{ margin: 0, fontSize: 14 }}>
            {isGuestView ? 'Client Review Mode' : 'Client Review & Time-Stamped Markers'}
          </h3>
          <button className="mini-btn" onClick={onClose}>
            Close
          </button>
        </div>

        {passcodeRequired ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)' }}>
              This review cut is passcode-protected. Enter the passcode to view and comment.
            </p>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="copilot-input"
                type="password"
                placeholder="Enter review passcode"
                value={unlockInput}
                onChange={(e) => setUnlockInput(e.target.value)}
              />
              <button
                className="primary"
                disabled={busy || !unlockInput.trim()}
                onClick={async () => {
                  setBusy(true);
                  await onUnlockReview(unlockInput.trim());
                  setBusy(false);
                }}
              >
                Unlock
              </button>
            </div>
          </div>
        ) : (
          <>
            {!isGuestView && (
              <div className="review-share-box">
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    className="copilot-input"
                    placeholder="Optional passcode"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    style={{ maxWidth: 150 }}
                  />
                  <select
                    aria-label="Review Link Expiry"
                    value={expiresHours}
                    onChange={(e) => setExpiresHours(Number(e.target.value))}
                  >
                    <option value={24}>24h expiry</option>
                    <option value={72}>72h expiry</option>
                    <option value={168}>7d expiry</option>
                  </select>
                  <button
                    className="primary"
                    disabled={busy || !cloudSignedIn}
                    title={cloudSignedIn ? 'Generate shareable Client Review link' : 'Sign in to Cloud first'}
                    onClick={async () => {
                      setBusy(true);
                      await onCreateLink(passcode, expiresHours);
                      setBusy(false);
                    }}
                  >
                    Generate Review Link
                  </button>
                  {activeReviewLink && (
                    <button
                      className="mini-btn"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        await onSyncFromCloud();
                        setBusy(false);
                      }}
                    >
                      Sync Markers
                    </button>
                  )}
                </div>

                {!cloudSignedIn && (
                  <div style={{ fontSize: 11, color: 'var(--warn)', marginTop: 6 }}>
                    Sign in to Cloud in the top bar to publish shareable links; local timeline markers still work offline.
                  </div>
                )}

                {activeReviewLink && (
                  <div className="review-link-banner">
                    <div style={{ fontSize: 11, color: '#86efac' }}>
                      Live Review Link ({activeReviewLink.hasPasscode ? 'Passcode Protected' : 'Open'} • Expires{' '}
                      {new Date(activeReviewLink.expiresAt).toLocaleString()})
                    </div>
                    <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                      <input className="copilot-input" readOnly value={shareUrl} />
                      <button
                        className="mini-btn"
                        onClick={() => navigator.clipboard?.writeText(shareUrl)}
                      >
                        Copy
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="review-composer">
              <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>
                Pin feedback at frame <strong>{(playheadUs / 1_000_000).toFixed(2)}s</strong>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <input
                  className="copilot-input"
                  placeholder="Name"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  style={{ maxWidth: 120 }}
                />
                <input
                  className="copilot-input"
                  placeholder="Leave frame-accurate note (e.g. Tighten cut, warm skin tones)"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
                <button
                  className="warm"
                  disabled={busy || !comment.trim()}
                  onClick={async () => {
                    setBusy(true);
                    await onAddMarker(author.trim() || 'Reviewer', comment.trim());
                    setComment('');
                    setBusy(false);
                  }}
                >
                  + Pin Note
                </button>
              </div>
            </div>

            <div className="review-list">
              {markers.length === 0 ? (
                <div className="empty-hint">
                  No review markers yet. Scrub to any frame and pin a comment.
                </div>
              ) : (
                markers.map((m) => (
                  <div key={m.id} className={`review-item ${m.resolved ? 'resolved' : ''}`}>
                    <div className="review-item-head">
                      <button
                        className="mini-btn"
                        onClick={() => onSeekToMarker(m.timeUs)}
                        title="Jump playhead to marker frame"
                      >
                        ▶ {(m.timeUs / 1_000_000).toFixed(2)}s
                      </button>
                      <strong>{m.author || 'Client'}</strong>
                      <button
                        className={`mini-btn ${m.resolved ? 'active' : ''}`}
                        style={{ marginLeft: 'auto' }}
                        onClick={() => void onResolveMarker(m.id, !m.resolved)}
                      >
                        {m.resolved ? 'Resolved ✓' : 'Resolve'}
                      </button>
                    </div>
                    <div className="review-item-body">{m.comment}</div>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

