export default function MapControls({
  hasDriverOrigin,
  isLocatingDriver,
  onZoomIn,
  onZoomOut,
  onLocateDriver,
}) {
  return (
    <aside className="rr-map-controls" aria-label="Map navigation controls">
      <div className="rr-control-group" role="group" aria-label="Zoom controls">
        <button
          type="button"
          className="rr-control-btn"
          onClick={onZoomIn}
          aria-label="Zoom in"
          title="Zoom in"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>

        <button
          type="button"
          className="rr-control-btn"
          onClick={onZoomOut}
          aria-label="Zoom out"
          title="Zoom out"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>
      </div>

      <button
        type="button"
        className={`rr-control-btn rr-control-btn-single ${
          hasDriverOrigin ? 'rr-control-btn-located' : ''
        }`}
        onClick={onLocateDriver}
        disabled={isLocatingDriver}
        aria-label={
          hasDriverOrigin
            ? 'Update and centre on current GPS location'
            : 'Enable current GPS location'
        }
        title={
          hasDriverOrigin
            ? 'Re-centre on current location'
            : 'Enable current location'
        }
      >
        {isLocatingDriver ? (
          <span className="rr-spinner" aria-hidden="true" />
        ) : (
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="4" />
            <line x1="12" y1="2" x2="12" y2="6" />
            <line x1="12" y1="18" x2="12" y2="22" />
            <line x1="2" y1="12" x2="6" y2="12" />
            <line x1="18" y1="12" x2="22" y2="12" />
          </svg>
        )}
      </button>
    </aside>
  );
}
