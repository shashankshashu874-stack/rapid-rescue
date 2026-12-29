import { useEffect, useRef } from 'react';
import { Marker, Popup } from 'react-leaflet';

export default function HospitalMarker({
  hospital,
  isSelected,
  icon,
  onSelect,
}) {
  const markerRef = useRef(null);

  useEffect(() => {
    const marker = markerRef.current;
    if (!marker) {
      return;
    }
    if (isSelected) {
      marker.openPopup();
    } else {
      marker.closePopup();
    }
  }, [isSelected]);

  return (
    <Marker
      ref={markerRef}
      position={[hospital.lat, hospital.lon]}
      icon={icon}
      zIndexOffset={isSelected ? 500 : 0}
      eventHandlers={{
        click: () => onSelect(hospital),
      }}
    >
      <Popup>
        <p className="rr-popup-title">{hospital.name}</p>
        {hospital.address && (
          <p className="rr-popup-address">{hospital.address}</p>
        )}
        <p className="rr-popup-coords">
          {hospital.lat.toFixed(5)}, {hospital.lon.toFixed(5)}
        </p>
        <p
          className={
            hospital.source === 'demo'
              ? 'rr-popup-verify-note'
              : 'rr-popup-live-note'
          }
        >
          {hospital.source === 'demo'
            ? 'Demo Mode Hospital'
            : 'Live OpenStreetMap'}
        </p>
      </Popup>
    </Marker>
  );
}
