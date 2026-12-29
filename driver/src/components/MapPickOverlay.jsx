export default function MapPickOverlay({
  pickTarget, // 'source' | 'destination' | null
  draftPoint,
  isResolvingAddress,
  onConfirm,
  onCancel,
}) {
  if (!pickTarget) {
    return null;
  }

  const isSource = pickTarget === 'source';

  return (
    <>
      <div className="rr-pick-banner" role="status" aria-live="polite">
        <span className="rr-pick-banner-text">
          {isSource
            ? 'Tap anywhere on the map to set starting location'
            : 'Tap anywhere on the map to set destination'}
        </span>
        <button
          type="button"
          className="rr-pick-banner-cancel"
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>

      {draftPoint && (
        <div className="rr-pick-confirm-dock">
          <div className="rr-pick-confirm-card">
            <p className="rr-pick-confirm-kicker">
              {isSource ? 'Selected Starting Point' : 'Selected Destination'}
            </p>

            {isResolvingAddress ? (
              <div className="rr-route-status">
                <span className="rr-spinner" aria-hidden="true" />
                <span>Looking up location name...</span>
              </div>
            ) : (
              <>
                <h3 className="rr-pick-confirm-name">{draftPoint.name}</h3>
                {draftPoint.address && (
                  <p className="rr-pick-confirm-address">{draftPoint.address}</p>
                )}
              </>
            )}

            <p className="rr-panel-coords">
              <span>Lat {draftPoint.lat.toFixed(5)}</span>
              <span className="rr-panel-sep" aria-hidden="true">
                ·
              </span>
              <span>Lon {draftPoint.lon.toFixed(5)}</span>
            </p>

            <div className="rr-pick-confirm-actions">
              <button
                type="button"
                className="rr-panel-btn rr-panel-btn-nav rr-pick-confirm-primary"
                onClick={onConfirm}
                disabled={isResolvingAddress}
              >
                {isSource
                  ? 'Confirm Starting Location'
                  : 'Confirm Destination'}
              </button>
              <button
                type="button"
                className="rr-panel-btn"
                onClick={onCancel}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
