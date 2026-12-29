import { useEffect } from 'react';

export default function DestinationRequiredModal({
  warningType, // 'source' | 'destination' | null
  onAction,
  onClose,
}) {
  const isOpen = warningType === 'source' || warningType === 'destination';

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  function handleBackdropClick(event) {
    if (event.target === event.currentTarget) {
      onClose();
    }
  }

  const isSourceMissing = warningType === 'source';
  const title = isSourceMissing
    ? 'STARTING LOCATION REQUIRED'
    : 'DESTINATION REQUIRED';
  const message = isSourceMissing
    ? 'Please select a starting location first.'
    : 'Please select a destination first.';
  const actionLabel = isSourceMissing
    ? 'SELECT STARTING LOCATION'
    : 'SELECT DESTINATION';

  return (
    <div
      className="rr-sos-backdrop rr-warning-backdrop"
      role="presentation"
      onClick={handleBackdropClick}
    >
      <div
        className="rr-warning-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="rr-dest-warning-title"
        aria-describedby="rr-dest-warning-desc"
      >
        <div className="rr-warning-header">
          <span className="rr-warning-icon" aria-hidden="true">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </span>
          <h2 id="rr-dest-warning-title" className="rr-warning-title">
            {title}
          </h2>
        </div>

        <p id="rr-dest-warning-desc" className="rr-warning-message">
          {message}
        </p>

        <div className="rr-warning-actions">
          <button
            type="button"
            className="rr-warning-primary-btn"
            onClick={onAction}
          >
            {actionLabel}
          </button>
          <button
            type="button"
            className="rr-sos-cancel-btn"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
