import { useEffect, useRef, useState } from "react";

// Top bar showing title, status dots, and fail-safe or offline banners.
export default function TopBar({ backendOnline, brokerConnected, failSafe }) {
  const [showRecovered, setShowRecovered] = useState(false);
  const prevFailSafeRef = useRef(null);

  useEffect(() => {
    let timerId = null;

    if (!backendOnline || failSafe !== null) {
      setShowRecovered(false);
    } else if (prevFailSafeRef.current !== null && failSafe === null) {
      setShowRecovered(true);
      timerId = setTimeout(() => {
        setShowRecovered(false);
      }, 4000);
    }

    if (backendOnline) {
      prevFailSafeRef.current = failSafe;
    }

    return () => {
      if (timerId !== null) {
        clearTimeout(timerId);
      }
    };
  }, [backendOnline, failSafe]);

  return (
    <header className="topbar-wrap">
      <div className="topbar">
        <h1 className="topbar-title">RAPID RESCUE ADMIN</h1>
        <div className="status-group">
          <span className="status-item">
            <span
              className={`status-dot ${backendOnline ? "dot-green" : "dot-red"}`}
            />
            Backend
          </span>
          <span className="status-item">
            <span
              className={`status-dot ${brokerConnected ? "dot-green" : "dot-red"}`}
            />
            MQTT
          </span>
        </div>
      </div>
      {!backendOnline && (
        <div className="offline-bar">
          BACKEND OFFLINE. The junctions work by themselves. Trips are saved.
        </div>
      )}
      {backendOnline && failSafe !== null && (
        <div className="offline-bar">
          FAIL-SAFE ON: {failSafe}. The junctions work by themselves and keep the
          green for a coming ambulance.
        </div>
      )}
      {backendOnline && failSafe === null && showRecovered && (
        <div className="recovered-bar">Connection is back</div>
      )}
    </header>
  );
}
