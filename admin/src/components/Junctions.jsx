import { Fragment, useState } from "react";
import L from "leaflet";
import { Circle, Marker, useMap, useMapEvents } from "react-leaflet";

const LAMP_ZOOM = 17; // from this zoom a light shows 3 lamps, below it a coloured dot
const NAME_ZOOM = 14;

const SHIELD_SVG =
  '<svg class="signal-shield" width="12" height="14" viewBox="0 0 12 14">' +
  '<path d="M6 1L11 3V6.5C11 9.6 8.9 12.2 6 13C3.1 12.2 1 9.6 1 6.5V3L6 1Z" fill="#6b7280" stroke="#ffffff" stroke-width="1"/>' +
  "</svg>";

// Escape basic HTML characters for safe icon markup.
function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Say in simple words what the signals of this junction do now.
function stageText(junction) {
  const seconds = junction.seconds === null ? "" : ` ${junction.seconds} s`;
  if (junction.manual) {
    return `MANUAL ${junction.manual}`;
  }
  if (!junction.stage) {
    return "works by itself";
  }
  if (junction.decision) {
    if (junction.stage === "yellow") {
      return `other roads: yellow${seconds}`;
    }
    if (junction.stage === "all red") {
      return `all red${seconds}`;
    }
    if (junction.seconds === null) {
      return `green for ${junction.decision.first}`;
    }
  }
  return "normal cycle";
}

// The name and the stage, drawn above the lights so that it covers none of them.
function makeLabelIcon(name, text) {
  const stage = text ? `<span class="junction-stage">${escapeHtml(text)}</span>` : "";
  return L.divIcon({
    className: "junction-label-wrap",
    html: `<div class="junction-label${stage ? "" : " label-near"}"><span class="junction-name">${escapeHtml(name)}</span>${stage}</div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

// One traffic light. The colour always comes from the backend.
function makeLightIcon(light, forAmbulance, large) {
  if (!large) {
    return L.divIcon({
      className: "signal-marker-wrap",
      html: `<div class="signal-dot dot-${light || "off"}"></div>`,
      iconSize: [12, 12],
      iconAnchor: [6, 6],
    });
  }
  const lamp = (colour) =>
    `<span class="signal-lamp ${light === colour ? `lamp-${colour}` : "lamp-off"}"></span>`;
  const ring = forAmbulance && light === "green" ? " signal-accepted" : "";
  return L.divIcon({
    className: "signal-marker-wrap",
    html:
      `<div class="signal-box${ring}">` +
      lamp("red") + lamp("yellow") + lamp("green") +
      (light ? "" : SHIELD_SVG) +
      "</div>",
    iconSize: [14, 36],
    iconAnchor: [7, 18],
  });
}

// Show every junction with one light for each road, at the real signal pole.
export default function Junctions({ junctions, trips, followedTripId, onSelect }) {
  const map = useMap();
  const [zoom, setZoom] = useState(map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });

  // The roads that are used by an ambulance now, such as "J2:north"
  const ambulanceRoads = new Set();
  for (const trip of trips) {
    for (const item of trip.junctions || []) {
      if (item.status === "accepted") {
        ambulanceRoads.add(`${item.junction}:${item.from}`);
      }
    }
  }

  // The command distance is drawn around the next junction of the followed ambulance
  const followed = trips.find((trip) => trip.id === followedTripId);
  const next = followed?.junctions?.find((item) => item.status !== "passed");
  const nextPlace = next && junctions[next.junction];

  return (
    <>
      {nextPlace && next.command_metres && (
        <Circle
          center={[nextPlace.lat, nextPlace.lon]}
          radius={next.command_metres}
          interactive={false}
          pathOptions={{
            color: "#2563eb",
            weight: 2,
            dashArray: "6 6",
            fillColor: "#2563eb",
            fillOpacity: 0.04,
          }}
        />
      )}
      {Object.entries(junctions).map(([name, junction]) => (
        <Fragment key={name}>
          {zoom >= NAME_ZOOM && (
            <Marker
              position={[junction.lat, junction.lon]}
              icon={makeLabelIcon(name, zoom >= LAMP_ZOOM ? stageText(junction) : "")}
              eventHandlers={{ click: () => onSelect(name) }}
              zIndexOffset={600}
            />
          )}
          {Object.entries(junction.roads).map(([side, road]) => (
            <Marker
              key={side}
              position={[road.lat, road.lon]}
              icon={makeLightIcon(
                road.light,
                ambulanceRoads.has(`${name}:${side}`),
                zoom >= LAMP_ZOOM
              )}
              eventHandlers={{ click: () => onSelect(name) }}
              zIndexOffset={500}
            />
          ))}
        </Fragment>
      ))}
    </>
  );
}
