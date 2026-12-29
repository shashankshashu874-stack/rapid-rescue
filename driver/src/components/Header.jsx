export default function Header({ isOnline }) {
  return (
    <header className="rr-header">
      <div className="rr-header-inner">
        <div className="rr-brand">
          <div className="rr-logo-mark" aria-hidden="true">
            <svg viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg">
              <rect width="36" height="36" rx="9" fill="#DC2626" />
              <path
                d="M15 8.5H21V15H27.5V21H21V27.5H15V21H8.5V15H15V8.5Z"
                fill="#FFFFFF"
              />
            </svg>
          </div>
          <div className="rr-brand-text">
            <h1 className="rr-title">RAPID RESCUE</h1>
            <p className="rr-subtitle">Emergency Ambulance Driver Portal</p>
          </div>
        </div>

        <div
          className={`rr-network-status ${isOnline ? 'rr-network-online' : 'rr-network-offline'}`}
          role="status"
          aria-live="polite"
        >
          <svg
            className="rr-network-icon"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            {isOnline ? (
              <>
                <path
                  d="M2.5 7.5C6.8 3.8 13.2 3.8 17.5 7.5"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
                <path
                  d="M5.5 11C8.1 8.8 11.9 8.8 14.5 11"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
                <circle cx="10" cy="14.5" r="1.6" fill="currentColor" />
              </>
            ) : (
              <>
                <path
                  d="M3 3L17 17"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
                <path
                  d="M5.5 11C7.4 9.4 9.7 9 11.8 9.6"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
                <circle cx="10" cy="14.5" r="1.6" fill="currentColor" />
              </>
            )}
          </svg>
          <span>{isOnline ? 'Online' : 'Offline'}</span>
        </div>
      </div>
    </header>
  );
}
